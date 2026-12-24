<?php

namespace App\Http\Controllers\Api\V1;

use App\Http\Resources\Api\V1\ProductResource;
use App\Http\Resources\Api\V1\RawMaterialResource;
use App\Http\Resources\Api\V1\StockMovementResource;
use App\Http\Resources\Api\V1\VoucherResource;
use App\Models\Addon;
use App\Models\Category;
use App\Models\Product;
use App\Models\RawMaterial;
use App\Models\StockMovement;
use App\Models\VariationGroup;
use App\Models\Voucher;
use Carbon\Carbon;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;

class CatalogInventoryApiController extends ApiController
{
    public function products(Request $request): JsonResponse
    {
        $query = Product::with(['category', 'rawMaterials', 'variationGroups.options', 'addons']);

        if ($request->filled('search')) {
            $search = (string) $request->search;
            $query->where(function ($q) use ($search) {
                $q->where('name', 'like', '%' . $search . '%')
                  ->orWhere('sku', 'like', '%' . $search . '%');
            });
        }

        if ($request->filled('category_id')) {
            $query->where('category_id', (int) $request->category_id);
        }

        if ($request->has('is_active')) {
            $query->where('is_active', filter_var($request->is_active, FILTER_VALIDATE_BOOLEAN));
        }

        return $this->paginated($query->orderBy('name')->paginate($this->perPage($request)), ProductResource::class);
    }

    public function categories(): JsonResponse
    {
        return $this->ok(Category::orderBy('name')->get(['id', 'name', 'slug']));
    }

    public function variations(): JsonResponse
    {
        $groups = VariationGroup::with('options')->orderBy('name')->get();
        return $this->ok($groups);
    }

    public function addons(): JsonResponse
    {
        $addons = Addon::with('rawMaterials')->orderBy('name')->get();
        return $this->ok($addons->map(fn (Addon $a) => [
            'id' => (int) $a->id,
            'name' => $a->name,
            'selling_price' => (float) $a->selling_price,
            'cost_price' => (float) $a->cost_price,
            'is_active' => (bool) $a->is_active,
            'is_available' => (bool) $a->is_available,
        ]));
    }

    public function rawMaterials(Request $request): JsonResponse
    {
        $query = RawMaterial::query();

        if ($request->filled('search')) {
            $search = (string) $request->search;
            $query->where(function ($q) use ($search) {
                $q->where('name', 'like', '%' . $search . '%')
                  ->orWhere('sku', 'like', '%' . $search . '%');
            });
        }

        if ($request->boolean('low_stock_only')) {
            $query->whereColumn('stock', '<=', 'low_stock_threshold');
        }

        return $this->paginated($query->orderBy('name')->paginate($this->perPage($request)), RawMaterialResource::class);
    }

    public function stockMovements(Request $request): JsonResponse
    {
        $query = StockMovement::with(['rawMaterial', 'product', 'user']);

        if ($request->filled('raw_material_id')) {
            $query->where('raw_material_id', (int) $request->raw_material_id);
        }

        if ($request->filled('product_id')) {
            $query->where('product_id', (int) $request->product_id);
        }

        if ($request->filled('type')) {
            $query->where('type', $request->type);
        }

        if ($request->filled('date_from') || $request->filled('date_to')) {
            $from = $request->filled('date_from') ? Carbon::parse($request->date_from)->startOfDay() : Carbon::createFromTimestamp(0);
            $to = $request->filled('date_to') ? Carbon::parse($request->date_to)->endOfDay() : now()->endOfDay();
            $query->whereBetween('created_at', [$from, $to]);
        }

        return $this->paginated($query->latest('created_at')->latest('id')->paginate($this->perPage($request)), StockMovementResource::class);
    }

    public function vouchers(Request $request): JsonResponse
    {
        $query = Voucher::with('freeProduct')->latest();

        if (!$request->user()->isOwner()) {
            $query->where('is_active', true)
                  ->where(function ($q) {
                      $q->whereNull('valid_until')->orWhere('valid_until', '>=', now());
                  });
        }

        return $this->paginated($query->paginate($this->perPage($request)), VoucherResource::class);
    }

    public function storeVoucher(Request $request): JsonResponse
    {
        $this->authorize('create', Voucher::class);

        $validated = $request->validate([
            'code' => 'required|string|max:64|unique:vouchers,code|regex:/^[a-zA-Z0-9\-\_]+$/',
            'reward_type' => 'required|in:percentage,nominal,free_item',
            'reward_value' => 'required_unless:reward_type,free_item|numeric|min:0',
            'free_product_id' => 'required_if:reward_type,free_item|nullable|exists:products,id',
            'min_purchase' => 'nullable|numeric|min:0',
            'max_discount' => 'nullable|numeric|min:0',
            'quota' => 'nullable|integer|min:1',
            'valid_from' => 'nullable|date',
            'valid_until' => 'nullable|date|after_or_equal:valid_from',
            'is_active' => 'boolean',
        ]);

        if ($validated['reward_type'] === 'percentage' && (float) ($validated['reward_value'] ?? 0) > 100) {
            return $this->fail('Persentase voucher tidak boleh lebih dari 100%.', 422);
        }

        $validated['code'] = strtoupper(trim($validated['code']));
        $validated['min_purchase'] = $validated['min_purchase'] ?? 0;
        if ($validated['reward_type'] === 'free_item') {
            $validated['reward_value'] = 0;
            $validated['max_discount'] = null;
        } else {
            $validated['free_product_id'] = null;
        }

        $voucher = Voucher::create($validated);

        return $this->ok((new VoucherResource($voucher->load('freeProduct')))->resolve(), 'Voucher berhasil dibuat.', null, 201);
    }

    public function updateVoucher(Request $request, Voucher $voucher): JsonResponse
    {
        $this->authorize('update', $voucher);

        $validated = $request->validate([
            'code' => 'required|string|max:64|regex:/^[a-zA-Z0-9\-\_]+$/|unique:vouchers,code,' . $voucher->id,
            'reward_type' => 'required|in:percentage,nominal,free_item',
            'reward_value' => 'required_unless:reward_type,free_item|numeric|min:0',
            'free_product_id' => 'required_if:reward_type,free_item|nullable|exists:products,id',
            'min_purchase' => 'nullable|numeric|min:0',
            'max_discount' => 'nullable|numeric|min:0',
            'quota' => 'nullable|integer|min:1',
            'valid_from' => 'nullable|date',
            'valid_until' => 'nullable|date|after_or_equal:valid_from',
            'is_active' => 'boolean',
        ]);

        if ($validated['reward_type'] === 'percentage' && (float) ($validated['reward_value'] ?? 0) > 100) {
            return $this->fail('Persentase voucher tidak boleh lebih dari 100%.', 422);
        }

        $validated['code'] = strtoupper(trim($validated['code']));
        $validated['min_purchase'] = $validated['min_purchase'] ?? 0;
        if ($validated['reward_type'] === 'free_item') {
            $validated['reward_value'] = 0;
            $validated['max_discount'] = null;
        } else {
            $validated['free_product_id'] = null;
        }

        $voucher->update($validated);

        return $this->ok((new VoucherResource($voucher->fresh('freeProduct')))->resolve(), 'Voucher berhasil diperbarui.');
    }

    public function destroyVoucher(Voucher $voucher): JsonResponse
    {
        $this->authorize('delete', $voucher);
        $voucher->delete();

        return $this->ok(null, 'Voucher berhasil dihapus.');
    }
}
