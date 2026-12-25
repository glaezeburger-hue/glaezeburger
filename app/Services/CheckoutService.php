<?php

namespace App\Services;

use App\Exceptions\IdempotencyConflictException;
use App\Models\Addon;
use App\Models\CashRegister;
use App\Models\Product;
use App\Models\Transaction;
use App\Models\TransactionItem;
use App\Models\TransactionItemAddon;
use App\Models\TransactionItemVariation;
use App\Models\VariationGroup;
use App\Models\VariationOption;
use App\Models\Voucher;
use App\Support\BranchMaterialResolver;
use Carbon\Carbon;
use Illuminate\Support\Facades\DB;
use RuntimeException;

class CheckoutService
{
    public function __construct(
        private readonly InvoiceNumberService $invoices,
        private readonly InventoryService $inventory,
        private readonly HppCalculationService $hpp,
        private readonly ShiftService $shifts,
        private readonly SettingService $settings,
        private readonly AuditLogService $audit
    ) {
    }

    /**
     * Process POS checkout atomically with strict validation, idempotency, HPP snapshot, and stock ledger.
     *
     * @return array{transaction: Transaction, replayed: bool}
     */
    public function checkout(array $payload, int $branchId, int $userId): array
    {
        $idempotencyKey = isset($payload['idempotency_key']) && trim((string) $payload['idempotency_key']) !== ''
            ? trim((string) $payload['idempotency_key'])
            : null;

        // Fast idempotency check before entering heavy stock locks
        if ($idempotencyKey !== null) {
            $existing = Transaction::withoutGlobalScopes()
                ->withTrashed()
                ->with(['items.product', 'items.variations', 'items.addons', 'voucher'])
                ->where('branch_id', $branchId)
                ->where('idempotency_key', $idempotencyKey)
                ->first();

            if ($existing) {
                $this->assertIdempotencyMatches($existing, $payload);
                return ['transaction' => $existing, 'replayed' => true];
            }
        }

        $shiftRequired = (bool) $this->settings->get('shift_required', true, $branchId);
        $activeShift = $this->shifts->getActiveShift($branchId);
        if ($shiftRequired && !$activeShift) {
            throw new RuntimeException('Shift belum dibuka! Silakan buka shift kasir terlebih dahulu.');
        }

        return DB::transaction(function () use ($payload, $branchId, $userId, $idempotencyKey, $activeShift) {
            // Re-check idempotency inside transaction against concurrent duplicate requests
            if ($idempotencyKey !== null) {
                $existing = Transaction::withoutGlobalScopes()
                    ->withTrashed()
                    ->with(['items.product', 'items.variations', 'items.addons', 'voucher'])
                    ->where('branch_id', $branchId)
                    ->where('idempotency_key', $idempotencyKey)
                    ->lockForUpdate()
                    ->first();

                if ($existing) {
                    $this->assertIdempotencyMatches($existing, $payload);
                    return ['transaction' => $existing, 'replayed' => true];
                }
            }

            // Lock server timestamp (prevent cashier backdating fraud)
            $timestamp = now();
            $tempRawMaterialUsage = [];
            $tempProductUsage = [];
            $subtotal = 0.0;
            $preparedItems = [];

            foreach ($payload['cart'] as $cartItem) {
                $productQty = (int) ($cartItem['quantity'] ?? 0);
                if ($productQty < 1) {
                    throw new RuntimeException('Kuantitas item minimal 1.');
                }

                $product = Product::withoutGlobalScopes()
                    ->with([
                        'rawMaterials' => fn ($q) => $q->withoutGlobalScopes(),
                        'variationGroups.options' => fn ($q) => $q->where('is_active', true)->with(['excludedIngredients' => fn ($iq) => $iq->withoutGlobalScopes()]),
                        'addons' => fn ($q) => $q->where('is_active', true)->with(['rawMaterials' => fn ($rq) => $rq->withoutGlobalScopes()]),
                    ])
                    ->where('branch_id', $branchId)
                    ->whereNull('deleted_at')
                    ->where('is_active', true)
                    ->lockForUpdate()
                    ->find($cartItem['id']);

                if (!$product) {
                    throw new RuntimeException("Produk #{$cartItem['id']} tidak ditemukan, tidak aktif, atau bukan milik cabang ini.");
                }

                // Map attached variation groups & options for strict server validation
                $attachedGroups = $product->variationGroups->keyBy('id');
                $submittedVariations = is_array($cartItem['variations'] ?? null) ? $cartItem['variations'] : [];

                // Validate all required variation groups are selected
                foreach ($attachedGroups as $groupId => $group) {
                    $selectedOptionIds = $submittedVariations[$groupId]['selected'] ?? $submittedVariations[(string) $groupId]['selected'] ?? [];
                    $selectedOptionIds = is_array($selectedOptionIds) ? array_values(array_filter($selectedOptionIds)) : [];

                    if ($group->is_required && empty($selectedOptionIds)) {
                        throw new RuntimeException("Variasi wajib '{$group->name}' untuk {$product->name} harus dipilih.");
                    }
                    if ($group->type === 'single' && count($selectedOptionIds) > 1) {
                        throw new RuntimeException("Variasi '{$group->name}' pada {$product->name} hanya boleh memilih 1 opsi.");
                    }
                }

                $variationSubtotal = 0.0;
                $selectedVariations = [];
                $itemExcludedIds = [];

                foreach ($submittedVariations as $groupId => $groupData) {
                    $optionIds = is_array($groupData['selected'] ?? null) ? $groupData['selected'] : [];
                    if (empty($optionIds)) {
                        continue;
                    }

                    $group = $attachedGroups->get((int) $groupId);
                    if (!$group) {
                        throw new RuntimeException("Grup variasi #{$groupId} tidak berlaku untuk {$product->name}.");
                    }

                    $allowedOptions = $group->options->keyBy('id');
                    foreach ($optionIds as $optionId) {
                        /** @var VariationOption|null $option */
                        $option = $allowedOptions->get((int) $optionId);
                        if (!$option) {
                            throw new RuntimeException("Opsi variasi #{$optionId} tidak valid atau tidak aktif untuk {$product->name}.");
                        }

                        $variationSubtotal += (float) $option->price_modifier;

                        $rawExcludedIds = $option->excludedIngredients->pluck('id')->all();
                        $resolvedExcludedIds = BranchMaterialResolver::resolveExcludedIds($rawExcludedIds, $branchId);
                        $itemExcludedIds = array_values(array_unique(array_merge($itemExcludedIds, $resolvedExcludedIds)));

                        // Dynamic negative cost_modifier for excluded ingredients (e.g., No Cheese)
                        $costModifier = $this->hpp->calculateVariationCostModifier($option, $product, $branchId);

                        $selectedVariations[] = [
                            'variation_option_id' => $option->id,
                            'variation_name' => $group->name,
                            'option_name' => $option->short_name ?: $option->name,
                            'price_modifier' => (float) $option->price_modifier,
                            'cost_modifier' => $costModifier,
                            'excluded_ingredient_ids' => json_encode($resolvedExcludedIds),
                            'created_at' => $timestamp,
                            'updated_at' => $timestamp,
                        ];
                    }
                }

                // Validate add-ons belong to this product and are active
                $attachedAddons = $product->addons->keyBy('id');
                $addonsSubtotal = 0.0;
                $selectedAddons = [];
                $submittedAddons = is_array($cartItem['addons'] ?? null) ? $cartItem['addons'] : [];

                foreach ($submittedAddons as $addonData) {
                    $addonId = (int) ($addonData['id'] ?? 0);
                    $addonQty = (int) ($addonData['quantity'] ?? 0);
                    if ($addonQty < 1) {
                        throw new RuntimeException('Kuantitas add-on minimal 1.');
                    }

                    /** @var Addon|null $addon */
                    $addon = $attachedAddons->get($addonId);
                    if (!$addon) {
                        throw new RuntimeException("Add-on #{$addonId} tidak tersedia untuk {$product->name}.");
                    }

                    $addonCost = $this->hpp->calculateAddonHpp($addon, $branchId);
                    $addonsSubtotal += ((float) $addon->selling_price) * $addonQty;

                    $selectedAddons[] = [
                        'addon_id' => $addon->id,
                        'addon_name' => $addon->name,
                        'selling_price' => (float) $addon->selling_price,
                        'cost_price' => $addonCost,
                        'quantity' => $addonQty,
                        'ingredients' => $addon->rawMaterials,
                        'created_at' => $timestamp,
                        'updated_at' => $timestamp,
                    ];

                    foreach ($addon->rawMaterials as $ingredient) {
                        $needed = ((float) $ingredient->pivot->quantity) * $addonQty * $productQty;
                        $resolved = BranchMaterialResolver::resolve($ingredient, $branchId, true);
                        $tempRawMaterialUsage[$resolved->id] = ($tempRawMaterialUsage[$resolved->id] ?? 0) + $needed;
                        if ((float) $resolved->stock < $tempRawMaterialUsage[$resolved->id]) {
                            throw new RuntimeException("Stok '{$resolved->name}' (Add-on) tidak mencukupi (Sisa: " . (float) $resolved->stock . ").");
                        }
                    }
                }

                // Validate base product recipe / direct stock
                if ($product->is_recipe_based && $product->rawMaterials->isNotEmpty()) {
                    foreach ($product->rawMaterials as $ingredient) {
                        $resolved = BranchMaterialResolver::resolve($ingredient, $branchId, true);
                        if (in_array((int) $resolved->id, $itemExcludedIds, true)) {
                            continue;
                        }
                        $needed = ((float) $ingredient->pivot->quantity) * $productQty;
                        $tempRawMaterialUsage[$resolved->id] = ($tempRawMaterialUsage[$resolved->id] ?? 0) + $needed;
                        if ((float) $resolved->stock < $tempRawMaterialUsage[$resolved->id]) {
                            throw new RuntimeException("Stok '{$resolved->name}' tidak mencukupi (Sisa: " . (float) $resolved->stock . ").");
                        }
                    }
                } else {
                    $tempProductUsage[$product->id] = ($tempProductUsage[$product->id] ?? 0) + $productQty;
                    if ((float) $product->stock < $tempProductUsage[$product->id]) {
                        throw new RuntimeException("Stok untuk {$product->name} tidak mencukupi (Sisa: " . (float) $product->stock . ").");
                    }
                }

                $unitSellingPrice = max(0.0, ((float) $product->selling_price) + $variationSubtotal + $addonsSubtotal);
                $itemSubtotal = round($unitSellingPrice * $productQty, 2);
                $subtotal += $itemSubtotal;

                // Always snapshot fresh branch-resolved HPP
                $snapshotCostPrice = $this->hpp->calculateProductHpp($product, $branchId);

                $preparedItems[] = [
                    'product' => $product,
                    'quantity' => $productQty,
                    'price' => round($unitSellingPrice, 2),
                    'cost_price' => $snapshotCostPrice,
                    'subtotal' => $itemSubtotal,
                    'notes' => $cartItem['notes'] ?? null,
                    'variations' => $selectedVariations,
                    'addons' => $selectedAddons,
                    'excluded_ids' => $itemExcludedIds,
                ];
            }

            // Discount validation
            $discountType = $payload['discount_type'] ?? null;
            $discountValue = (float) ($payload['discount_value'] ?? 0);
            if ($discountValue < 0) {
                throw new RuntimeException('Nilai diskon tidak boleh negatif.');
            }
            if ($discountType === 'percentage' && $discountValue > 100) {
                throw new RuntimeException('Diskon persentase tidak boleh melebihi 100%.');
            }

            $discountAmount = 0.0;
            if ($discountType === 'percentage') {
                $discountAmount = round($subtotal * ($discountValue / 100), 2);
            } elseif ($discountType === 'nominal') {
                $discountAmount = round($discountValue, 2);
            }
            $discountAmount = min($discountAmount, $subtotal);

            // Enforce cashier manual discount limit (anti-fraud)
            $maxCashierDiscount = (float) $this->settings->get('max_cashier_discount_percent', 100, $branchId);
            if ($discountAmount > 0 && $maxCashierDiscount < 100 && $subtotal > 0) {
                $actor = \App\Models\User::find($userId);
                if ($actor && $actor->role === 'cashier') {
                    $effectivePct = ($discountAmount / $subtotal) * 100;
                    if ($effectivePct > ($maxCashierDiscount + 0.01)) {
                        $limitStr = rtrim(rtrim(number_format($maxCashierDiscount, 1, '.', ''), '0'), '.');
                        throw new RuntimeException("Diskon melebihi batas maksimal kasir ({$limitStr}%). Silakan minta otorisasi Owner.");
                    }
                }
            }

            // Voucher validation with lockForUpdate against quota race conditions
            $voucherDiscountAmount = 0.0;
            $voucherModel = null;
            $voucherCode = isset($payload['voucher_code']) && trim((string) $payload['voucher_code']) !== ''
                ? strtoupper(trim((string) $payload['voucher_code']))
                : null;

            if ($voucherCode !== null) {
                $voucherModel = Voucher::with('freeProduct')
                    ->where('code', $voucherCode)
                    ->lockForUpdate()
                    ->first();

                if (!$voucherModel) {
                    throw new RuntimeException('Voucher tidak ditemukan.');
                }
                if (!$voucherModel->is_active) {
                    throw new RuntimeException('Voucher tidak aktif.');
                }
                if ($voucherModel->valid_from && $timestamp->lt($voucherModel->valid_from)) {
                    throw new RuntimeException('Voucher belum berlaku.');
                }
                if ($voucherModel->valid_until && $timestamp->gt($voucherModel->valid_until)) {
                    throw new RuntimeException('Voucher sudah kadaluarsa.');
                }
                if ($voucherModel->quota !== null && $voucherModel->used_count >= $voucherModel->quota) {
                    throw new RuntimeException('Kuota voucher sudah habis.');
                }
                if ($subtotal < (float) $voucherModel->min_purchase) {
                    throw new RuntimeException('Minimum pembelian Rp ' . number_format((float) $voucherModel->min_purchase, 0, ',', '.') . ' diperlukan.');
                }

                if ($voucherModel->reward_type === 'percentage') {
                    $pct = min(100.0, max(0.0, (float) $voucherModel->reward_value));
                    $voucherDiscountAmount = round($subtotal * ($pct / 100), 2);
                    if ($voucherModel->max_discount !== null && $voucherDiscountAmount > (float) $voucherModel->max_discount) {
                        $voucherDiscountAmount = (float) $voucherModel->max_discount;
                    }
                } elseif ($voucherModel->reward_type === 'nominal') {
                    $voucherDiscountAmount = (float) $voucherModel->reward_value;
                } elseif ($voucherModel->reward_type === 'free_item') {
                    $freeProduct = $voucherModel->freeProduct;
                    if (!$freeProduct || $freeProduct->trashed() || !$freeProduct->is_active) {
                        throw new RuntimeException('Produk gratis pada voucher ini sudah tidak tersedia.');
                    }
                    $inCart = collect($preparedItems)->first(fn ($pi) => (int) $pi['product']->id === (int) $freeProduct->id);
                    if (!$inCart) {
                        throw new RuntimeException("Tambahkan produk '{$freeProduct->name}' ke keranjang terlebih dahulu untuk memakai voucher ini.");
                    }
                    $voucherDiscountAmount = (float) $freeProduct->selling_price;
                }

                $voucherDiscountAmount = min($voucherDiscountAmount, $subtotal);
            }

            // Cap combined discounts
            $totalDiscounts = $discountAmount + $voucherDiscountAmount;
            if ($totalDiscounts > $subtotal) {
                $discountAmount = max(0.0, $subtotal - $voucherDiscountAmount);
                $totalDiscounts = $subtotal;
            }

            $netSales = round(max(0.0, $subtotal - $totalDiscounts), 2);
            $pb1Enabled = (bool) $this->settings->get('pb1_enabled', true, $branchId);
            $applyTax = $pb1Enabled && filter_var($payload['apply_tax'] ?? false, FILTER_VALIDATE_BOOLEAN);
            $configuredTaxRate = (float) $this->settings->get('pb1_tax_rate', 10, $branchId);
            $taxRate = $applyTax ? $configuredTaxRate : 0.0;
            $taxAmount = $applyTax ? round($netSales * ($taxRate / 100), 2) : 0.0;
            $totalAmount = round($netSales + $taxAmount, 2);

            $orderChannel = (string) ($payload['order_channel'] ?? $this->settings->get('default_order_channel', 'pos', $branchId));
            $commissionAmount = $payload['platform_commission_amount'] ?? null;
            if ($commissionAmount === null || $commissionAmount === '') {
                $commissionKey = match ($orderChannel) {
                    'gofood' => 'commission_gofood_pct',
                    'grabfood' => 'commission_grabfood_pct',
                    'shopeefood' => 'commission_shopeefood_pct',
                    default => null,
                };
                if ($commissionKey !== null) {
                    $pct = max(0.0, min(100.0, (float) $this->settings->get($commissionKey, 20, $branchId)));
                    $commissionAmount = round($netSales * ($pct / 100), 2);
                } else {
                    $commissionAmount = 0.0;
                }
            } else {
                $commissionAmount = round((float) $commissionAmount, 2);
            }

            $paymentMethod = $payload['payment_method'];
            $paymentProvider = $paymentMethod === 'QRIS'
                ? ($payload['payment_provider'] ?? 'static_qris')
                : 'cash';

            $cashReceived = null;
            $changeAmount = null;
            if ($paymentMethod === 'Cash') {
                if (array_key_exists('cash_received', $payload) && $payload['cash_received'] !== null && $payload['cash_received'] !== '') {
                    $cashReceived = round((float) $payload['cash_received'], 2);
                    if ($cashReceived < $totalAmount) {
                        throw new RuntimeException('Uang tunai yang diterima kurang dari total tagihan.');
                    }
                    $changeAmount = round($cashReceived - $totalAmount, 2);
                } else {
                    $cashReceived = $totalAmount;
                    $changeAmount = 0.0;
                }
            }

            $invoiceNumber = $this->invoices->next($branchId, null, $timestamp);

            $transaction = Transaction::create([
                'invoice_number' => $invoiceNumber,
                'idempotency_key' => $idempotencyKey,
                'customer_name' => $payload['customer_name'] ?? null,
                'user_id' => $userId,
                'branch_id' => $branchId,
                'cash_register_id' => $activeShift?->id,
                'subtotal' => round($subtotal, 2),
                'discount_type' => $discountType,
                'discount_value' => $discountValue,
                'discount_amount' => round($discountAmount, 2),
                'net_sales' => $netSales,
                'tax_rate' => $taxRate,
                'tax_amount' => $taxAmount,
                'total_amount' => $totalAmount,
                'cash_received' => $cashReceived,
                'change_amount' => $changeAmount,
                'voucher_id' => $voucherModel?->id,
                'voucher_discount_amount' => round($voucherDiscountAmount, 2),
                'payment_method' => $paymentMethod,
                'payment_provider' => $paymentProvider,
                'payment_status' => $paymentMethod === 'QRIS' ? 'Pending' : 'Paid',
                'payment_confirmed_at' => $paymentMethod === 'Cash' ? $timestamp : null,
                'payment_confirmed_by' => $paymentMethod === 'Cash' ? $userId : null,
                'order_status' => 'Belum',
                'order_channel' => $orderChannel,
                'platform_commission_amount' => $commissionAmount,
                'created_at' => $timestamp,
                'updated_at' => $timestamp,
            ]);

            foreach ($preparedItems as $itemData) {
                $product = $itemData['product'];

                $tItem = TransactionItem::create([
                    'transaction_id' => $transaction->id,
                    'branch_id' => $branchId,
                    'product_id' => $product->id,
                    'price' => $itemData['price'],
                    'cost_price' => $itemData['cost_price'],
                    'quantity' => $itemData['quantity'],
                    'subtotal' => $itemData['subtotal'],
                    'notes' => $itemData['notes'],
                ]);

                if (!empty($itemData['variations'])) {
                    $varsToInsert = array_map(function ($var) use ($tItem, $branchId) {
                        $var['transaction_item_id'] = $tItem->id;
                        $var['branch_id'] = $branchId;
                        return $var;
                    }, $itemData['variations']);
                    TransactionItemVariation::insert($varsToInsert);
                }

                if (!empty($itemData['addons'])) {
                    $addonsToInsert = [];
                    foreach ($itemData['addons'] as $addonData) {
                        $ingredients = $addonData['ingredients'];
                        unset($addonData['ingredients']);
                        $addonData['transaction_item_id'] = $tItem->id;
                        $addonData['branch_id'] = $branchId;
                        $addonsToInsert[] = $addonData;

                        foreach ($ingredients as $ingredient) {
                            $this->inventory->deductRawMaterial(
                                templateMaterial: $ingredient,
                                quantity: ((float) $ingredient->pivot->quantity) * $addonData['quantity'] * $itemData['quantity'],
                                branchId: $branchId,
                                type: 'sale',
                                referenceType: Transaction::class,
                                referenceId: (int) $transaction->id,
                                userId: $userId,
                                notes: "Sale {$invoiceNumber} (Add-on: {$addonData['addon_name']})"
                            );
                        }
                    }
                    TransactionItemAddon::insert($addonsToInsert);
                }

                if ($product->is_recipe_based && $product->rawMaterials->isNotEmpty()) {
                    foreach ($product->rawMaterials as $ingredient) {
                        $resolved = BranchMaterialResolver::resolve($ingredient, $branchId, true);
                        if (in_array((int) $resolved->id, $itemData['excluded_ids'], true)) {
                            continue;
                        }

                        $this->inventory->deductRawMaterial(
                            templateMaterial: $ingredient,
                            quantity: ((float) $ingredient->pivot->quantity) * $itemData['quantity'],
                            branchId: $branchId,
                            type: 'sale',
                            referenceType: Transaction::class,
                            referenceId: (int) $transaction->id,
                            userId: $userId,
                            notes: "Sale {$invoiceNumber} ({$product->name})"
                        );
                    }
                } else {
                    $this->inventory->deductProduct(
                        productId: (int) $product->id,
                        quantity: (float) $itemData['quantity'],
                        branchId: $branchId,
                        type: 'sale',
                        referenceType: Transaction::class,
                        referenceId: (int) $transaction->id,
                        userId: $userId,
                        notes: "Sale {$invoiceNumber} ({$product->name})"
                    );
                }
            }

            if ($voucherModel) {
                $voucherModel->increment('used_count');
            }

            $this->audit->log('transaction.created', $transaction, null, array_filter([
                'invoice_number' => $transaction->invoice_number,
                'total_amount' => (float) $transaction->total_amount,
                'payment_method' => $transaction->payment_method,
                'order_channel' => $transaction->order_channel,
                'client_created_at' => $payload['client_created_at'] ?? null,
                'synced_at' => $timestamp->copy()->setTimezone('Asia/Jakarta')->toIso8601String(),
            ], fn ($v) => $v !== null), $branchId, $userId);

            return [
                'transaction' => $transaction->fresh(['items.product', 'items.variations', 'items.addons', 'voucher']),
                'replayed' => false,
            ];
        });
    }

    /**
     * Confirm payment for a Pending QRIS transaction.
     */
    public function confirmPayment(Transaction $transaction, ?string $paymentReference, int $userId): Transaction
    {
        return DB::transaction(function () use ($transaction, $paymentReference, $userId) {
            $tx = Transaction::withoutGlobalScopes()->whereKey($transaction->id)->lockForUpdate()->firstOrFail();

            if ($tx->payment_status === 'Voided' || $tx->trashed()) {
                throw new RuntimeException('Transaksi yang sudah dibatalkan (void) tidak dapat dikonfirmasi.');
            }
            if ($tx->payment_status === 'Paid') {
                return $tx;
            }

            $old = $tx->only(['payment_status', 'payment_reference']);
            $tx->update([
                'payment_status' => 'Paid',
                'payment_reference' => $paymentReference ?: $tx->payment_reference,
                'payment_confirmed_at' => now(),
                'payment_confirmed_by' => $userId,
            ]);

            $this->shifts->logIfClosedShiftMutated($tx, 'payment_confirmed', $userId);
            $this->audit->log('transaction.payment_confirmed', $tx, $old, [
                'payment_status' => 'Paid',
                'payment_reference' => $tx->payment_reference,
            ], (int) $tx->branch_id, $userId);

            return $tx->fresh();
        });
    }

    /**
     * Mark an order completed on KDS/Order History (refuses unpaid or voided orders).
     */
    public function markOrderComplete(Transaction $transaction, int $userId): Transaction
    {
        return DB::transaction(function () use ($transaction, $userId) {
            $tx = Transaction::withoutGlobalScopes()->whereKey($transaction->id)->lockForUpdate()->firstOrFail();

            if ($tx->payment_status === 'Voided' || $tx->order_status === 'Dibatalkan' || $tx->trashed()) {
                throw new RuntimeException('Pesanan yang sudah dibatalkan tidak dapat diselesaikan.');
            }
            if ($tx->payment_status !== 'Paid') {
                throw new RuntimeException('Pesanan belum dibayar (Pending) tidak dapat ditandai selesai.');
            }

            if ($tx->order_status === 'Sudah') {
                return $tx;
            }

            $tx->update([
                'order_status' => 'Sudah',
                'completed_at' => now(),
            ]);

            $this->audit->log('transaction.completed', $tx, ['order_status' => 'Belum'], ['order_status' => 'Sudah'], (int) $tx->branch_id, $userId);

            return $tx->fresh();
        });
    }

    /**
     * Void / cancel a transaction safely (soft delete, stock ledger rollback, voucher rollback, audit log).
     */
    public function voidTransaction(Transaction $transaction, string $reason, int $userId): Transaction
    {
        $reason = trim($reason);
        if ($reason === '') {
            throw new RuntimeException('Alasan pembatalan (void) wajib diisi.');
        }

        return DB::transaction(function () use ($transaction, $reason, $userId) {
            $tx = Transaction::withoutGlobalScopes()
                ->with(['items.product', 'items.variations', 'items.addons', 'voucher'])
                ->whereKey($transaction->id)
                ->lockForUpdate()
                ->firstOrFail();

            if ($tx->payment_status === 'Voided' || $tx->trashed()) {
                throw new RuntimeException("Transaksi {$tx->invoice_number} sudah pernah di-void.");
            }

            $branchId = (int) $tx->branch_id;
            $oldValues = $tx->only(['payment_status', 'order_status', 'total_amount']);

            if (!$tx->is_imported) {
                foreach ($tx->items as $item) {
                    $product = $item->product;
                    if ($product) {
                        $productIngredients = $product->rawMaterials()->withoutGlobalScopes()->get();
                        if ($product->is_recipe_based && $productIngredients->isNotEmpty()) {
                            $rawExcluded = [];
                            foreach ($item->variations as $var) {
                                $arr = is_string($var->excluded_ingredient_ids)
                                    ? json_decode($var->excluded_ingredient_ids, true)
                                    : $var->excluded_ingredient_ids;
                                if (is_array($arr)) {
                                    $rawExcluded = array_merge($rawExcluded, $arr);
                                }
                            }
                            $resolvedExcluded = BranchMaterialResolver::resolveExcludedIds($rawExcluded, $branchId);

                            foreach ($productIngredients as $ingredient) {
                                $resolvedMat = BranchMaterialResolver::resolve($ingredient, $branchId, true, true);
                                if (in_array((int) $resolvedMat->id, $resolvedExcluded, true)) {
                                    continue;
                                }

                                $this->inventory->restoreRawMaterial(
                                    templateMaterial: $ingredient,
                                    quantity: ((float) $ingredient->pivot->quantity) * (int) $item->quantity,
                                    branchId: $branchId,
                                    type: 'void_restore',
                                    referenceType: Transaction::class,
                                    referenceId: (int) $tx->id,
                                    userId: $userId,
                                    notes: "Void {$tx->invoice_number}: {$reason}"
                                );
                            }
                        } else {
                            $this->inventory->restoreProduct(
                                productId: (int) $product->id,
                                quantity: (float) $item->quantity,
                                branchId: $branchId,
                                type: 'void_restore',
                                referenceType: Transaction::class,
                                referenceId: (int) $tx->id,
                                userId: $userId,
                                notes: "Void {$tx->invoice_number}: {$reason}"
                            );
                        }
                    }

                    foreach ($item->addons as $addonItem) {
                        $addon = Addon::withTrashed()
                            ->with(['rawMaterials' => fn ($q) => $q->withoutGlobalScopes()])
                            ->find($addonItem->addon_id);

                        if ($addon && $addon->rawMaterials->isNotEmpty()) {
                            foreach ($addon->rawMaterials as $ingredient) {
                                $this->inventory->restoreRawMaterial(
                                    templateMaterial: $ingredient,
                                    quantity: ((float) $ingredient->pivot->quantity) * (int) $addonItem->quantity * (int) $item->quantity,
                                    branchId: $branchId,
                                    type: 'void_restore',
                                    referenceType: Transaction::class,
                                    referenceId: (int) $tx->id,
                                    userId: $userId,
                                    notes: "Void {$tx->invoice_number} (Add-on: {$addonItem->addon_name}): {$reason}"
                                );
                            }
                        }
                    }
                }
            }

            if ($tx->voucher_id && $tx->voucher) {
                $voucher = Voucher::whereKey($tx->voucher_id)->lockForUpdate()->first();
                if ($voucher && $voucher->used_count > 0) {
                    $voucher->decrement('used_count');
                }
            }

            $tx->update([
                'payment_status' => 'Voided',
                'order_status' => 'Dibatalkan',
                'voided_at' => now(),
                'voided_by' => $userId,
                'void_reason' => $reason,
            ]);

            $this->shifts->logIfClosedShiftMutated($tx, 'voided', $userId);
            $this->audit->log('transaction.voided', $tx, $oldValues, [
                'payment_status' => 'Voided',
                'order_status' => 'Dibatalkan',
                'void_reason' => $reason,
            ], $branchId, $userId);

            // Soft-delete preserves full audit trail while hiding from active lists
            $tx->delete();

            return $tx;
        });
    }

    /**
     * Manually import a historical transaction (owner/super_owner only).
     * Supports variations, add-ons, custom unit prices, historical time, customer name,
     * optional stock deduction, and idempotency protection. Never touches KDS or active shift.
     */
    public function importHistorical(array $payload, int $branchId, int $userId): Transaction
    {
        $idempotencyKey = isset($payload['idempotency_key']) && trim((string) $payload['idempotency_key']) !== ''
            ? trim((string) $payload['idempotency_key'])
            : null;

        if ($idempotencyKey !== null) {
            $existing = Transaction::withoutGlobalScopes()
                ->withTrashed()
                ->with(['items.product', 'items.variations', 'items.addons', 'user'])
                ->where('branch_id', $branchId)
                ->where('idempotency_key', $idempotencyKey)
                ->first();

            if ($existing) {
                return $existing;
            }
        }

        return DB::transaction(function () use ($payload, $branchId, $userId, $idempotencyKey) {
            $dateStr = (string) $payload['transaction_date'];
            $timeStr = !empty($payload['transaction_time'])
                ? (strlen((string) $payload['transaction_time']) === 5
                    ? $payload['transaction_time'] . ':00'
                    : (string) $payload['transaction_time'])
                : now()->toTimeString();
            $timestamp = Carbon::parse($dateStr, 'Asia/Jakarta')->setTimeFromTimeString($timeStr);
            $deductStock = filter_var($payload['deduct_stock'] ?? false, FILTER_VALIDATE_BOOLEAN);

            $subtotal = 0.0;
            $preparedItems = [];

            foreach ($payload['cart'] as $cartItem) {
                $product = Product::withoutGlobalScopes()
                    ->with([
                        'rawMaterials',
                        'variationGroups.options' => fn ($q) => $q->orderBy('sort_order'),
                        'variationGroups.options.excludedIngredients',
                        'addons.rawMaterials',
                    ])
                    ->where('branch_id', $branchId)
                    ->findOrFail((int) $cartItem['id']);

                $qty = (int) $cartItem['quantity'];
                if ($qty < 1) {
                    throw new RuntimeException('Kuantitas item minimal 1.');
                }

                $attachedGroups = $product->variationGroups->keyBy('id');
                $submittedVariations = is_array($cartItem['variations'] ?? null) ? $cartItem['variations'] : [];
                $variationSubtotal = 0.0;
                $selectedVariations = [];
                $itemExcludedIds = [];

                foreach ($submittedVariations as $groupId => $groupData) {
                    $optionIds = is_array($groupData['selected'] ?? null) ? $groupData['selected'] : [];
                    if (empty($optionIds)) {
                        continue;
                    }
                    $group = $attachedGroups->get((int) $groupId);
                    if (!$group) {
                        continue;
                    }
                    $allowedOptions = $group->options->keyBy('id');
                    foreach ($optionIds as $optionId) {
                        /** @var VariationOption|null $option */
                        $option = $allowedOptions->get((int) $optionId);
                        if (!$option) {
                            continue;
                        }
                        $variationSubtotal += (float) $option->price_modifier;
                        $rawExcludedIds = $option->excludedIngredients->pluck('id')->all();
                        $resolvedExcludedIds = BranchMaterialResolver::resolveExcludedIds($rawExcludedIds, $branchId);
                        $itemExcludedIds = array_values(array_unique(array_merge($itemExcludedIds, $resolvedExcludedIds)));
                        $costModifier = $this->hpp->calculateVariationCostModifier($option, $product, $branchId);

                        $selectedVariations[] = [
                            'variation_option_id' => $option->id,
                            'variation_name' => $group->name,
                            'option_name' => $option->short_name ?: $option->name,
                            'price_modifier' => (float) $option->price_modifier,
                            'cost_modifier' => $costModifier,
                            'excluded_ingredient_ids' => json_encode($resolvedExcludedIds),
                            'created_at' => $timestamp,
                            'updated_at' => $timestamp,
                        ];
                    }
                }

                $attachedAddons = $product->addons->keyBy('id');
                $submittedAddons = is_array($cartItem['addons'] ?? null) ? $cartItem['addons'] : [];
                $addonsSubtotal = 0.0;
                $selectedAddons = [];

                foreach ($submittedAddons as $addonData) {
                    $addonId = (int) ($addonData['id'] ?? 0);
                    $addonQty = (int) ($addonData['quantity'] ?? 0);
                    if ($addonQty < 1) {
                        continue;
                    }
                    /** @var Addon|null $addon */
                    $addon = $attachedAddons->get($addonId);
                    if (!$addon) {
                        continue;
                    }
                    $addonCost = $this->hpp->calculateAddonHpp($addon, $branchId);
                    $addonsSubtotal += ((float) $addon->selling_price) * $addonQty;

                    $selectedAddons[] = [
                        'addon_id' => $addon->id,
                        'addon_name' => $addon->name,
                        'selling_price' => (float) $addon->selling_price,
                        'cost_price' => $addonCost,
                        'quantity' => $addonQty,
                        'ingredients' => $addon->rawMaterials,
                        'created_at' => $timestamp,
                        'updated_at' => $timestamp,
                    ];
                }

                // Use explicit custom_price when supplied; otherwise calculate from catalog + variations + add-ons
                $hasCustomPrice = array_key_exists('custom_price', $cartItem) && $cartItem['custom_price'] !== null && $cartItem['custom_price'] !== '';
                $unitPrice = $hasCustomPrice
                    ? round(max(0.0, (float) $cartItem['custom_price']), 2)
                    : round(max(0.0, (float) $product->selling_price + $variationSubtotal + $addonsSubtotal), 2);

                $itemSubtotal = round($unitPrice * $qty, 2);
                $subtotal += $itemSubtotal;

                $preparedItems[] = [
                    'product' => $product,
                    'product_id' => $product->id,
                    'price' => $unitPrice,
                    'cost_price' => $this->hpp->calculateProductHpp($product, $branchId),
                    'quantity' => $qty,
                    'subtotal' => $itemSubtotal,
                    'notes' => isset($cartItem['notes']) && trim((string) $cartItem['notes']) !== '' ? trim((string) $cartItem['notes']) : null,
                    'variations' => $selectedVariations,
                    'addons' => $selectedAddons,
                    'excluded_ids' => $itemExcludedIds,
                ];
            }

            $discountAmount = 0.0;
            $discountType = $payload['discount_type'] ?? null;
            $discountValue = (float) ($payload['discount_value'] ?? 0);
            if ($discountType === 'percentage') {
                $discountAmount = round($subtotal * (min(100, max(0, $discountValue)) / 100), 2);
            } elseif ($discountType === 'nominal') {
                $discountAmount = round(max(0, $discountValue), 2);
            }
            $discountAmount = min($discountAmount, $subtotal);

            // Enforce cashier manual discount limit (anti-fraud)
            $maxCashierDiscount = (float) $this->settings->get('max_cashier_discount_percent', 100, $branchId);
            if ($discountAmount > 0 && $maxCashierDiscount < 100 && $subtotal > 0) {
                $actor = \App\Models\User::find($userId);
                if ($actor && $actor->role === 'cashier') {
                    $effectivePct = ($discountAmount / $subtotal) * 100;
                    if ($effectivePct > ($maxCashierDiscount + 0.01)) {
                        $limitStr = rtrim(rtrim(number_format($maxCashierDiscount, 1, '.', ''), '0'), '.');
                        throw new RuntimeException("Diskon melebihi batas maksimal kasir ({$limitStr}%). Silakan minta otorisasi Owner.");
                    }
                }
            }

            $netSales = round(max(0.0, $subtotal - $discountAmount), 2);
            $pb1Enabled = (bool) $this->settings->get('pb1_enabled', true, $branchId);
            $applyTax = $pb1Enabled && filter_var($payload['apply_tax'] ?? false, FILTER_VALIDATE_BOOLEAN);
            $taxRate = $applyTax ? (float) $this->settings->get('pb1_tax_rate', 10, $branchId) : 0.0;
            $taxAmount = $applyTax ? round($netSales * ($taxRate / 100), 2) : 0.0;
            $totalAmount = round($netSales + $taxAmount, 2);

            $invoiceNumber = $this->invoices->next($branchId, null, $timestamp);

            $customerName = isset($payload['customer_name']) && trim((string) $payload['customer_name']) !== ''
                ? trim((string) $payload['customer_name'])
                : null;

            $transaction = new Transaction([
                'invoice_number' => $invoiceNumber,
                'idempotency_key' => $idempotencyKey,
                'user_id' => $userId,
                'branch_id' => $branchId,
                'customer_name' => $customerName,
                'subtotal' => round($subtotal, 2),
                'discount_type' => $discountType,
                'discount_value' => $discountValue,
                'discount_amount' => $discountAmount,
                'net_sales' => $netSales,
                'tax_rate' => $taxRate,
                'tax_amount' => $taxAmount,
                'total_amount' => $totalAmount,
                'cash_received' => $payload['payment_method'] === 'Cash' ? $totalAmount : null,
                'change_amount' => $payload['payment_method'] === 'Cash' ? 0.0 : null,
                'payment_method' => $payload['payment_method'],
                'payment_provider' => $payload['payment_method'] === 'QRIS' ? 'static_qris' : 'cash',
                'payment_status' => 'Paid',
                'order_status' => 'Sudah',
                'order_channel' => $payload['order_channel'] ?? 'pos',
                'platform_commission_amount' => round((float) ($payload['platform_commission_amount'] ?? 0), 2),
                'payment_confirmed_at' => $timestamp,
                'payment_confirmed_by' => $userId,
                'completed_at' => $timestamp,
                'is_imported' => true,
            ]);
            $transaction->created_at = $timestamp;
            $transaction->updated_at = $timestamp;
            $transaction->save();

            foreach ($preparedItems as $itemData) {
                /** @var Product $product */
                $product = $itemData['product'];

                $tItem = new TransactionItem([
                    'branch_id' => $branchId,
                    'product_id' => $itemData['product_id'],
                    'price' => $itemData['price'],
                    'cost_price' => $itemData['cost_price'],
                    'quantity' => $itemData['quantity'],
                    'subtotal' => $itemData['subtotal'],
                    'notes' => $itemData['notes'],
                ]);
                $tItem->transaction_id = $transaction->id;
                $tItem->created_at = $timestamp;
                $tItem->updated_at = $timestamp;
                $tItem->save();

                if (!empty($itemData['variations'])) {
                    $varsToInsert = array_map(function ($var) use ($tItem, $branchId) {
                        $var['transaction_item_id'] = $tItem->id;
                        $var['branch_id'] = $branchId;
                        return $var;
                    }, $itemData['variations']);
                    TransactionItemVariation::insert($varsToInsert);
                }

                if (!empty($itemData['addons'])) {
                    $addonsToInsert = [];
                    foreach ($itemData['addons'] as $addonData) {
                        $ingredients = $addonData['ingredients'];
                        unset($addonData['ingredients']);
                        $addonData['transaction_item_id'] = $tItem->id;
                        $addonData['branch_id'] = $branchId;
                        $addonsToInsert[] = $addonData;

                        if ($deductStock) {
                            foreach ($ingredients as $ingredient) {
                                $this->inventory->deductRawMaterial(
                                    templateMaterial: $ingredient,
                                    quantity: ((float) $ingredient->pivot->quantity) * $addonData['quantity'] * $itemData['quantity'],
                                    branchId: $branchId,
                                    type: 'import_sale',
                                    referenceType: Transaction::class,
                                    referenceId: (int) $transaction->id,
                                    userId: $userId,
                                    notes: "Import {$invoiceNumber} (Add-on: {$addonData['addon_name']})"
                                );
                            }
                        }
                    }
                    TransactionItemAddon::insert($addonsToInsert);
                }

                if ($deductStock) {
                    if ($product->is_recipe_based && $product->rawMaterials->isNotEmpty()) {
                        foreach ($product->rawMaterials as $ingredient) {
                            $resolved = BranchMaterialResolver::resolve($ingredient, $branchId, true);
                            if (in_array((int) $resolved->id, $itemData['excluded_ids'], true)) {
                                continue;
                            }
                            $this->inventory->deductRawMaterial(
                                templateMaterial: $ingredient,
                                quantity: ((float) $ingredient->pivot->quantity) * $itemData['quantity'],
                                branchId: $branchId,
                                type: 'import_sale',
                                referenceType: Transaction::class,
                                referenceId: (int) $transaction->id,
                                userId: $userId,
                                notes: "Import {$invoiceNumber} ({$product->name})"
                            );
                        }
                    } else {
                        $this->inventory->deductProduct(
                            productId: (int) $product->id,
                            quantity: (float) $itemData['quantity'],
                            branchId: $branchId,
                            type: 'import_sale',
                            referenceType: Transaction::class,
                            referenceId: (int) $transaction->id,
                            userId: $userId,
                            notes: "Import {$invoiceNumber} ({$product->name})"
                        );
                    }
                }
            }

            $this->audit->log('transaction.imported', $transaction, null, [
                'invoice_number' => $invoiceNumber,
                'total_amount' => $totalAmount,
                'transaction_date' => $timestamp->toDateString(),
                'transaction_time' => $timestamp->format('H:i'),
                'order_channel' => $transaction->order_channel,
                'deduct_stock' => $deductStock,
            ], $branchId, $userId);

            return $transaction->fresh(['items.product', 'items.variations', 'items.addons', 'user']);
        });
    }

    /**
     * Guard against reusing the same idempotency_key with a different checkout payload (HTTP 409 Conflict).
     *
     * @throws IdempotencyConflictException
     */
    private function assertIdempotencyMatches(Transaction $existing, array $payload): void
    {
        if ($existing->payment_method !== ($payload['payment_method'] ?? null)) {
            throw new IdempotencyConflictException('Idempotency key sudah digunakan dengan metode pembayaran berbeda.');
        }

        $existingCartSignature = $existing->items
            ->map(fn ($i) => ((int) $i->product_id) . ':' . ((int) $i->quantity))
            ->sort()
            ->values()
            ->implode(',');

        $incomingCartSignature = collect($payload['cart'] ?? [])
            ->map(fn ($i) => ((int) ($i['id'] ?? 0)) . ':' . ((int) ($i['quantity'] ?? 0)))
            ->sort()
            ->values()
            ->implode(',');

        if ($existingCartSignature !== $incomingCartSignature) {
            throw new IdempotencyConflictException('Idempotency key sudah digunakan dengan isi keranjang berbeda.');
        }

        $existingCustomer = (string) ($existing->customer_name ?? '');
        $incomingCustomer = (string) ($payload['customer_name'] ?? '');
        if ($existingCustomer !== $incomingCustomer) {
            throw new IdempotencyConflictException('Idempotency key sudah digunakan dengan nama pelanggan berbeda.');
        }
    }
}
