<?php

namespace App\Http\Controllers\Api\V1;

use App\Exceptions\IdempotencyConflictException;
use App\Http\Controllers\VoucherController;
use App\Http\Resources\Api\V1\ProductResource;
use App\Http\Resources\Api\V1\RawMaterialResource;
use App\Http\Resources\Api\V1\ShiftResource;
use App\Http\Resources\Api\V1\TransactionResource;
use App\Models\Branch;
use App\Models\Category;
use App\Models\Product;
use App\Models\RawMaterial;
use App\Models\Transaction;
use App\Models\Voucher;
use App\Services\CheckoutService;
use App\Services\QrisService;
use App\Services\SettingService;
use App\Services\ShiftService;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;

class PosApiController extends ApiController
{
    public function bootstrap(Request $request, ShiftService $shifts, SettingService $settings): JsonResponse
    {
        $branchId = $this->resolveBranchId($request);
        if (!$branchId) {
            return $this->fail('Pilih cabang spesifik (header X-Branch-Id) untuk memuat data POS.', 422);
        }

        $branch = Branch::find($branchId, ['id', 'name', 'code', 'address', 'city', 'phone', 'receipt_header', 'receipt_footer', 'receipt_instagram', 'receipt_tiktok']);
        $categories = Category::orderBy('name')->get(['id', 'name', 'slug']);

        $products = Product::with([
            'category',
            'rawMaterials',
            'variationGroups.options' => fn ($q) => $q->where('is_active', true),
            'addons' => fn ($q) => $q->where('is_active', true)->with('rawMaterials'),
        ])->where('is_active', true)->orderBy('name')->get();

        $rawMaterials = RawMaterial::orderBy('name')->get();
        $activeShift = $shifts->getActiveShift($branchId);

        $latestUpdated = collect([
            $products->max('updated_at'),
            $rawMaterials->max('updated_at'),
            $activeShift?->updated_at,
        ])->filter()->max();

        $payload = [
            'sync_timestamp' => now()->setTimezone('Asia/Jakarta')->toIso8601String(),
            'catalog_version' => $latestUpdated ? $latestUpdated->copy()->setTimezone('Asia/Jakarta')->toIso8601String() : null,
            'branch' => $branch,
            'settings' => [
                'brand_name' => $settings->get('brand_name', 'GLÆZE Burger', $branchId),
                'pb1_tax_rate' => (float) $settings->get('pb1_tax_rate', 10, $branchId),
                'logo_url' => $settings->get('logo_url', '/images/icons/icon-192x192.png', $branchId),
                'kds_overdue_minutes' => (int) $settings->get('kds_overdue_minutes', 10, $branchId),
                'qris_expiry_minutes' => (int) $settings->get('qris_expiry_minutes', 15, $branchId),
            ],
            'active_shift' => $activeShift ? (new ShiftResource($activeShift))->resolve() : null,
            'categories' => $categories,
            'products' => ProductResource::collection($products)->resolve(),
            'raw_materials' => RawMaterialResource::collection($rawMaterials)->resolve(),
        ];

        return $this->withEtag($request, $payload, 'POS bootstrap synced.');
    }

    public function stock(Request $request): JsonResponse
    {
        $branchId = $this->resolveBranchId($request);
        if (!$branchId) {
            return $this->fail('Pilih cabang spesifik (header X-Branch-Id) untuk memuat stok POS.', 422);
        }

        $products = Product::with(['rawMaterials', 'addons' => fn ($q) => $q->where('is_active', true)->with('rawMaterials')])
            ->where('is_active', true)
            ->orderBy('id')
            ->get()
            ->map(fn (Product $p) => [
                'id' => (int) $p->id,
                'stock' => (float) $p->stock,
                'calculated_stock' => (float) $p->calculated_stock,
                'stock_status' => $p->stock_status,
                'updated_at' => $p->updated_at?->copy()->setTimezone('Asia/Jakarta')->toIso8601String(),
            ])->values();

        $rawMaterials = RawMaterial::orderBy('id')
            ->get()
            ->map(fn (RawMaterial $m) => [
                'id' => (int) $m->id,
                'sku' => $m->sku,
                'stock' => (float) $m->stock,
                'stock_status' => $m->stock_status,
                'updated_at' => $m->updated_at?->copy()->setTimezone('Asia/Jakarta')->toIso8601String(),
            ])->values();

        $payload = [
            'sync_timestamp' => now()->setTimezone('Asia/Jakarta')->toIso8601String(),
            'products' => $products,
            'raw_materials' => $rawMaterials,
        ];

        return $this->withEtag($request, $payload, 'POS stock synced.');
    }

    public function checkout(Request $request, CheckoutService $checkout): JsonResponse
    {
        $branchId = $this->resolveBranchId($request);
        if (!$branchId) {
            return $this->fail('Pilih cabang spesifik (header X-Branch-Id) untuk checkout.', 422);
        }

        $validated = $request->validate([
            'idempotency_key' => 'nullable|string|max:64',
            'client_created_at' => 'nullable|date',
            'payment_method' => 'required|in:Cash,QRIS',
            'cash_received' => 'nullable|numeric|min:0',
            'customer_name' => 'nullable|string|max:20',
            'order_channel' => 'nullable|string|in:pos,dine_in,takeaway,gofood,grabfood,shopeefood',
            'platform_commission_amount' => 'nullable|numeric|min:0',
            'apply_tax' => 'boolean',
            'discount_type' => 'nullable|in:percentage,nominal',
            'discount_value' => 'nullable|numeric|min:0',
            'voucher_code' => 'nullable|string|max:64',
            'cart' => 'required|array|min:1',
            'cart.*.id' => 'required|integer',
            'cart.*.quantity' => 'required|integer|min:1',
            'cart.*.notes' => 'nullable|string|max:255',
            'cart.*.variations' => 'nullable|array',
            'cart.*.addons' => 'nullable|array',
            'cart.*.addons.*.id' => 'required_with:cart.*.addons|integer',
            'cart.*.addons.*.quantity' => 'required_with:cart.*.addons|integer|min:1',
        ]);

        if (empty($validated['idempotency_key']) && $request->hasHeader('Idempotency-Key')) {
            $validated['idempotency_key'] = substr((string) $request->header('Idempotency-Key'), 0, 64);
        }

        try {
            $result = $checkout->checkout($validated, $branchId, (int) $request->user()->id);
            $tx = $result['transaction'];
            $resource = (new TransactionResource($tx))->additional([
                'client_created_at' => $validated['client_created_at'] ?? null,
            ]);

            return $this->ok(
                data: $resource->resolve(),
                message: $result['replayed']
                    ? 'Transaksi duplikat dicegah (idempotency replay).'
                    : 'Transaksi berhasil diproses.',
                meta: ['replayed' => $result['replayed']],
                status: $result['replayed'] ? 200 : 201
            );
        } catch (IdempotencyConflictException $e) {
            return $this->fail($e->getMessage(), 409);
        } catch (\RuntimeException $e) {
            $isStockShortage = str_contains(strtolower($e->getMessage()), 'stok');
            return $this->fail(
                $e->getMessage(),
                422,
                $isStockShortage ? ['stock_shortage' => [$e->getMessage()]] : null
            );
        }
    }

    public function validateVoucher(Request $request): JsonResponse
    {
        $this->authorize('apply', Voucher::class);

        $request->validate([
            'voucher_code' => 'required|string|max:64',
            'cart_subtotal' => 'required|numeric|min:0',
            'cart_items' => 'required|array|min:1',
            'cart_items.*.id' => 'required|integer',
        ]);

        $result = VoucherController::calculateVoucherDiscount(
            $request->voucher_code,
            (float) $request->cart_subtotal,
            $request->cart_items
        );

        if (!$result['success']) {
            return $this->fail($result['message'], 422);
        }

        return $this->ok([
            'voucher_code' => $result['voucher']->code,
            'reward_type' => $result['voucher']->reward_type,
            'discount_amount' => (float) $result['discount_amount'],
        ], 'Voucher valid.');
    }

    public function generateQris(Request $request, QrisService $qris): JsonResponse
    {
        $validated = $request->validate([
            'transaction_id' => 'required|integer|exists:transactions,id',
        ]);

        $transaction = Transaction::findOrFail((int) $validated['transaction_id']);

        if ($transaction->payment_status === 'Voided' || $transaction->trashed()) {
            return $this->fail('Transaksi yang sudah di-void tidak dapat dibuatkan QRIS.', 422);
        }

        $charge = $qris->createCharge($transaction);

        return $this->ok($charge, 'QRIS dinamis berhasil dibuat.');
    }

    public function paymentWebhook(string $provider, Request $request, QrisService $qris): JsonResponse
    {
        $result = $qris->verifyWebhook($request->all(), $request->headers->all());

        return $this->fail(
            $result['message'] ?? "Webhook provider '{$provider}' belum diaktifkan.",
            501,
            null,
            ['provider' => $provider, 'supported' => false]
        );
    }
}
