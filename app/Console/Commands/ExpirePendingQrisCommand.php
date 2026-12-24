<?php

namespace App\Console\Commands;

use App\Models\Addon;
use App\Models\Transaction;
use App\Models\Voucher;
use App\Services\AuditLogService;
use App\Services\InventoryService;
use App\Services\ShiftService;
use App\Support\BranchMaterialResolver;
use Illuminate\Console\Command;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Log;

class ExpirePendingQrisCommand extends Command
{
    protected $signature = 'qris:expire-pending {--dry-run : Tampilkan jumlah transaksi yang akan di-expire tanpa mengubah data}';

    protected $description = 'Auto-expire transaksi QRIS Pending yang melewati payment_expires_at, kembalikan stok ke stock_movements, dan catat audit_logs';

    public function handle(InventoryService $inventory, AuditLogService $audit, ShiftService $shifts): int
    {
        $dryRun = (bool) $this->option('dry-run');

        $candidates = Transaction::withoutGlobalScopes()
            ->whereNull('deleted_at')
            ->where('payment_method', 'QRIS')
            ->where('payment_status', 'Pending')
            ->whereNotNull('payment_expires_at')
            ->where('payment_expires_at', '<', now())
            ->orderBy('id')
            ->get(['id', 'branch_id', 'invoice_number', 'payment_expires_at']);

        if ($candidates->isEmpty()) {
            $this->info('Tidak ada transaksi QRIS Pending yang melewati batas waktu.');
            return self::SUCCESS;
        }

        if ($dryRun) {
            $this->info("[DRY-RUN] {$candidates->count()} transaksi QRIS Pending akan di-expire.");
            return self::SUCCESS;
        }

        $expiredCount = 0;

        foreach ($candidates as $candidate) {
            DB::transaction(function () use ($candidate, $inventory, $audit, $shifts, &$expiredCount) {
                $tx = Transaction::withoutGlobalScopes()
                    ->with(['items.product', 'items.variations', 'items.addons', 'voucher'])
                    ->whereKey($candidate->id)
                    ->lockForUpdate()
                    ->first();

                if (!$tx || $tx->trashed() || $tx->payment_status !== 'Pending') {
                    return;
                }

                $branchId = (int) $tx->branch_id;
                $old = $tx->only(['payment_status', 'order_status']);

                if (!$tx->is_imported) {
                    foreach ($tx->items as $item) {
                        $product = $item->product;
                        if ($product) {
                            $ingredients = $product->rawMaterials()->withoutGlobalScopes()->get();
                            if ($product->is_recipe_based && $ingredients->isNotEmpty()) {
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

                                foreach ($ingredients as $ingredient) {
                                    $resolvedMat = BranchMaterialResolver::resolve($ingredient, $branchId, true, true);
                                    if (in_array((int) $resolvedMat->id, $resolvedExcluded, true)) {
                                        continue;
                                    }
                                    $inventory->restoreRawMaterial(
                                        templateMaterial: $ingredient,
                                        quantity: ((float) $ingredient->pivot->quantity) * (int) $item->quantity,
                                        branchId: $branchId,
                                        type: 'void_restore',
                                        referenceType: Transaction::class,
                                        referenceId: (int) $tx->id,
                                        userId: null,
                                        notes: "Auto-expire QRIS {$tx->invoice_number}"
                                    );
                                }
                            } else {
                                $inventory->restoreProduct(
                                    productId: (int) $product->id,
                                    quantity: (float) $item->quantity,
                                    branchId: $branchId,
                                    type: 'void_restore',
                                    referenceType: Transaction::class,
                                    referenceId: (int) $tx->id,
                                    userId: null,
                                    notes: "Auto-expire QRIS {$tx->invoice_number}"
                                );
                            }
                        }

                        foreach ($item->addons as $addonItem) {
                            $addon = Addon::withTrashed()
                                ->with(['rawMaterials' => fn ($q) => $q->withoutGlobalScopes()])
                                ->find($addonItem->addon_id);
                            if ($addon && $addon->rawMaterials->isNotEmpty()) {
                                foreach ($addon->rawMaterials as $ingredient) {
                                    $inventory->restoreRawMaterial(
                                        templateMaterial: $ingredient,
                                        quantity: ((float) $ingredient->pivot->quantity) * (int) $addonItem->quantity * (int) $item->quantity,
                                        branchId: $branchId,
                                        type: 'void_restore',
                                        referenceType: Transaction::class,
                                        referenceId: (int) $tx->id,
                                        userId: null,
                                        notes: "Auto-expire QRIS {$tx->invoice_number} (Add-on: {$addonItem->addon_name})"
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
                    'payment_status' => 'Expired',
                    'order_status' => 'Dibatalkan',
                    'voided_at' => now(),
                    'void_reason' => 'Auto-expire QRIS melewati batas waktu pembayaran',
                ]);

                $shifts->logIfClosedShiftMutated($tx, 'qris_expired', null);
                $audit->log('transaction.qris_expired', $tx, $old, [
                    'payment_status' => 'Expired',
                    'order_status' => 'Dibatalkan',
                    'payment_expires_at' => $tx->payment_expires_at?->toIso8601String(),
                ], $branchId, null);

                $expiredCount++;
            });
        }

        Log::info("qris:expire-pending completed", ['expired_count' => $expiredCount]);
        $this->info("Berhasil meng-expire {$expiredCount} transaksi QRIS Pending.");

        return self::SUCCESS;
    }
}
