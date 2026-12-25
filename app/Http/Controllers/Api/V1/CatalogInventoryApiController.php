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
use App\Models\VariationOption;
use App\Models\Voucher;
use App\Services\HppCalculationService;
use App\Support\MediaStorage;
use Carbon\Carbon;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Str;
use Illuminate\Validation\Rule;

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

        if ($request->has('is_active') && $request->is_active !== '') {
            $query->where('is_active', filter_var($request->is_active, FILTER_VALIDATE_BOOLEAN));
        }

        return $this->paginated($query->orderBy('name')->paginate($this->perPage($request)), ProductResource::class);
    }

    public function storeProduct(Request $request): JsonResponse
    {
        $branchId = $this->resolveBranchId($request);
        if (!$branchId) {
            return $this->fail('Pilih cabang spesifik sebelum menambahkan produk.', 422);
        }

        $validated = $request->validate([
            'category_id' => 'required|exists:categories,id',
            'name' => [
                'required',
                'string',
                'max:255',
                Rule::unique('products', 'name')->where('branch_id', $branchId)->whereNull('deleted_at'),
            ],
            'sku' => [
                'required',
                'string',
                Rule::unique('products', 'sku')->where('branch_id', $branchId)->whereNull('deleted_at'),
            ],
            'description' => 'nullable|string',
            'cost_price' => 'required|numeric|min:0',
            'selling_price' => 'required|numeric|min:0',
            'stock' => 'nullable|integer|min:0',
            'image' => 'nullable|image|mimes:jpeg,png,jpg,gif,webp|max:2048',
            'is_active' => 'nullable',
            'is_recipe_based' => 'nullable',
            'ingredients' => 'nullable|array',
            'ingredients.*.id' => 'required_with:ingredients|exists:raw_materials,id',
            'ingredients.*.quantity' => 'required_with:ingredients|numeric|min:0',
            'variation_groups' => 'nullable|array',
            'variation_groups.*' => 'exists:variation_groups,id',
            'addons' => 'nullable|array',
            'addons.*' => 'exists:addons,id',
        ]);

        $slug = Str::slug($validated['name']);
        $trashedConflict = Product::withoutGlobalScopes()
            ->onlyTrashed()
            ->where('branch_id', $branchId)
            ->where(function ($q) use ($validated, $slug) {
                $q->where('sku', $validated['sku'])
                    ->orWhere('slug', $slug);
            })
            ->first();

        if ($trashedConflict) {
            return $this->fail("SKU atau nama/slug bentrok dengan produk yang sudah dihapus ('{$trashedConflict->name}', SKU: {$trashedConflict->sku}). Gunakan SKU/nama lain.", 422);
        }

        $activeSlugExists = Product::withoutGlobalScopes()
            ->whereNull('deleted_at')
            ->where('branch_id', $branchId)
            ->where('slug', $slug)
            ->exists();

        if ($activeSlugExists) {
            return $this->fail("Slug produk '{$slug}' sudah digunakan di cabang ini. Gunakan nama produk yang sedikit berbeda.", 422);
        }

        $isRecipeBased = $request->has('is_recipe_based') ? $request->boolean('is_recipe_based') : false;
        $isActive = $request->has('is_active') ? $request->boolean('is_active') : true;

        $data = [
            'branch_id' => $branchId,
            'category_id' => (int) $validated['category_id'],
            'name' => $validated['name'],
            'slug' => $slug,
            'sku' => $validated['sku'],
            'description' => $validated['description'] ?? null,
            'cost_price' => (float) $validated['cost_price'],
            'selling_price' => (float) $validated['selling_price'],
            'stock' => $isRecipeBased ? 0 : (int) ($validated['stock'] ?? 0),
            'is_active' => $isActive,
            'is_recipe_based' => $isRecipeBased,
        ];

        if ($request->hasFile('image')) {
            $data['image_path'] = MediaStorage::store($request->file('image'), 'products');
        }

        $product = DB::transaction(function () use ($data, $isRecipeBased, $request) {
            $product = Product::create($data);

            if ($isRecipeBased && $request->has('ingredients')) {
                $syncData = [];
                foreach ($request->input('ingredients', []) as $ingredient) {
                    if (!empty($ingredient['id']) && isset($ingredient['quantity']) && (float) $ingredient['quantity'] > 0) {
                        $syncData[(int) $ingredient['id']] = ['quantity' => (float) $ingredient['quantity']];
                    }
                }
                $product->rawMaterials()->sync($syncData);
                $product->load('rawMaterials');
                $product->update(['cost_price' => $product->calculateHpp()]);
            }

            if ($request->has('variation_groups')) {
                $syncData = [];
                foreach ($request->input('variation_groups', []) as $index => $groupId) {
                    $syncData[(int) $groupId] = ['sort_order' => $index];
                }
                $product->variationGroups()->sync($syncData);
            }

            if ($request->has('addons')) {
                $syncData = [];
                foreach ($request->input('addons', []) as $index => $addonId) {
                    $syncData[(int) $addonId] = ['sort_order' => $index];
                }
                $product->addons()->sync($syncData);
            }

            return $product;
        });

        $product->load(['category', 'rawMaterials', 'variationGroups.options', 'addons']);

        return $this->ok((new ProductResource($product))->resolve(), 'Produk berhasil ditambahkan.', null, 201);
    }

    public function updateProduct(Request $request, Product $product): JsonResponse
    {
        $branchId = (int) $product->branch_id;

        $validated = $request->validate([
            'category_id' => 'required|exists:categories,id',
            'name' => [
                'required',
                'string',
                'max:255',
                Rule::unique('products', 'name')->where('branch_id', $branchId)->whereNull('deleted_at')->ignore($product->id),
            ],
            'sku' => [
                'required',
                'string',
                Rule::unique('products', 'sku')->where('branch_id', $branchId)->whereNull('deleted_at')->ignore($product->id),
            ],
            'description' => 'nullable|string',
            'cost_price' => 'required|numeric|min:0',
            'selling_price' => 'required|numeric|min:0',
            'stock' => 'nullable|integer|min:0',
            'image' => 'nullable|image|mimes:jpeg,png,jpg,gif,webp|max:2048',
            'is_active' => 'nullable',
            'is_recipe_based' => 'nullable',
            'ingredients' => 'nullable|array',
            'ingredients.*.id' => 'required_with:ingredients|exists:raw_materials,id',
            'ingredients.*.quantity' => 'required_with:ingredients|numeric|min:0',
            'variation_groups' => 'nullable|array',
            'variation_groups.*' => 'exists:variation_groups,id',
            'addons' => 'nullable|array',
            'addons.*' => 'exists:addons,id',
        ]);

        $slug = Str::slug($validated['name']);
        $trashedConflict = Product::withoutGlobalScopes()
            ->onlyTrashed()
            ->where('branch_id', $branchId)
            ->where(function ($q) use ($validated, $slug) {
                $q->where('sku', $validated['sku'])
                    ->orWhere('slug', $slug);
            })
            ->first();

        if ($trashedConflict) {
            return $this->fail("SKU atau nama/slug bentrok dengan produk yang sudah dihapus ('{$trashedConflict->name}', SKU: {$trashedConflict->sku}).", 422);
        }

        $activeSlugExists = Product::withoutGlobalScopes()
            ->whereNull('deleted_at')
            ->where('branch_id', $branchId)
            ->where('slug', $slug)
            ->where('id', '!=', $product->id)
            ->exists();

        if ($activeSlugExists) {
            return $this->fail("Slug produk '{$slug}' sudah digunakan di cabang ini. Gunakan nama produk yang sedikit berbeda.", 422);
        }

        $isRecipeBased = $request->has('is_recipe_based') ? $request->boolean('is_recipe_based') : (bool) $product->is_recipe_based;
        $isActive = $request->has('is_active') ? $request->boolean('is_active') : (bool) $product->is_active;

        $data = [
            'category_id' => (int) $validated['category_id'],
            'name' => $validated['name'],
            'slug' => $slug,
            'sku' => $validated['sku'],
            'description' => $validated['description'] ?? null,
            'cost_price' => (float) $validated['cost_price'],
            'selling_price' => (float) $validated['selling_price'],
            'stock' => $isRecipeBased ? 0 : (int) ($validated['stock'] ?? 0),
            'is_active' => $isActive,
            'is_recipe_based' => $isRecipeBased,
        ];

        if ($request->hasFile('image')) {
            MediaStorage::delete($product->image_path);
            $data['image_path'] = MediaStorage::store($request->file('image'), 'products');
        }

        DB::transaction(function () use ($product, $data, $isRecipeBased, $request) {
            $product->update($data);

            if ($isRecipeBased && $request->has('ingredients')) {
                $syncData = [];
                foreach ($request->input('ingredients', []) as $ingredient) {
                    if (!empty($ingredient['id']) && isset($ingredient['quantity']) && (float) $ingredient['quantity'] > 0) {
                        $syncData[(int) $ingredient['id']] = ['quantity' => (float) $ingredient['quantity']];
                    }
                }
                $product->rawMaterials()->sync($syncData);
                $product->load('rawMaterials');
                $product->update(['cost_price' => $product->calculateHpp()]);
            } elseif (!$isRecipeBased) {
                $product->rawMaterials()->sync([]);
            } elseif ($request->boolean('sync_relations')) {
                $product->rawMaterials()->sync([]);
                $product->update(['cost_price' => (float) $data['cost_price']]);
            }

            if ($request->has('variation_groups')) {
                $syncData = [];
                foreach ($request->input('variation_groups', []) as $index => $groupId) {
                    $syncData[(int) $groupId] = ['sort_order' => $index];
                }
                $product->variationGroups()->sync($syncData);
            } elseif ($request->boolean('sync_relations')) {
                $product->variationGroups()->sync([]);
            }

            if ($request->has('addons')) {
                $syncData = [];
                foreach ($request->input('addons', []) as $index => $addonId) {
                    $syncData[(int) $addonId] = ['sort_order' => $index];
                }
                $product->addons()->sync($syncData);
            } elseif ($request->boolean('sync_relations')) {
                $product->addons()->sync([]);
            }
        });

        $product->load(['category', 'rawMaterials', 'variationGroups.options', 'addons']);

        return $this->ok((new ProductResource($product))->resolve(), 'Produk berhasil diperbarui.');
    }

    public function toggleProductActive(Product $product): JsonResponse
    {
        $product->is_active = !$product->is_active;
        $product->save();

        return $this->ok([
            'id' => (int) $product->id,
            'is_active' => (bool) $product->is_active,
        ], $product->is_active ? 'Produk diaktifkan.' : 'Produk dinonaktifkan.');
    }

    public function duplicateProduct(Request $request, Product $product): JsonResponse
    {
        $validated = $request->validate([
            'target_branch_id' => 'required|exists:branches,id',
        ]);

        $targetBranchId = (int) $validated['target_branch_id'];
        if ($targetBranchId === (int) $product->branch_id) {
            return $this->fail('Tidak dapat menduplikasi produk ke cabang yang sama.', 422);
        }

        $existingProduct = Product::withoutGlobalScopes()
            ->withTrashed()
            ->where('branch_id', $targetBranchId)
            ->where(function ($q) use ($product) {
                $q->where('sku', $product->sku)
                    ->orWhere('slug', $product->slug);
            })
            ->first();

        if ($existingProduct) {
            $status = $existingProduct->trashed() ? ' (status: sudah dihapus / soft-deleted)' : '';
            return $this->fail("Produk dengan SKU {$product->sku} atau slug {$product->slug} sudah ada di cabang tujuan{$status}.", 422);
        }

        $newProduct = DB::transaction(function () use ($product, $targetBranchId) {
            $clone = $product->replicate();
            $clone->branch_id = $targetBranchId;

            if ($product->image_path) {
                $copiedPath = MediaStorage::copy($product->image_path, 'products');
                if ($copiedPath) {
                    $clone->image_path = $copiedPath;
                }
            }

            $clone->save();

            $sourceIngredients = $product->rawMaterials()->withoutGlobalScopes()->get();
            if ($product->is_recipe_based && $sourceIngredients->isNotEmpty()) {
                $syncData = [];
                foreach ($sourceIngredients as $ingredient) {
                    $targetMaterial = RawMaterial::withTrashed()
                        ->withoutGlobalScopes()
                        ->where('branch_id', $targetBranchId)
                        ->where('sku', $ingredient->sku)
                        ->first();

                    if ($targetMaterial) {
                        if ($targetMaterial->trashed()) {
                            $targetMaterial->restore();
                        }
                    } else {
                        $targetMaterial = RawMaterial::create([
                            'branch_id' => $targetBranchId,
                            'name' => $ingredient->name,
                            'sku' => $ingredient->sku,
                            'unit' => $ingredient->unit,
                            'cost_per_unit' => $ingredient->cost_per_unit,
                            'stock' => 0,
                            'low_stock_threshold' => $ingredient->low_stock_threshold,
                        ]);
                    }

                    $syncData[$targetMaterial->id] = ['quantity' => $ingredient->pivot->quantity];
                }
                $clone->rawMaterials()->sync($syncData);
                $clone->load('rawMaterials');
                $clone->update(['cost_price' => $clone->calculateHpp()]);
            }

            $sourceVariationGroups = $product->variationGroups()->withoutGlobalScopes()->get();
            if ($sourceVariationGroups->isNotEmpty()) {
                $varSyncData = [];
                foreach ($sourceVariationGroups as $vg) {
                    $varSyncData[$vg->id] = ['sort_order' => $vg->pivot->sort_order];
                }
                $clone->variationGroups()->sync($varSyncData);
            }

            $sourceAddons = $product->addons()->withoutGlobalScopes()->get();
            if ($sourceAddons->isNotEmpty()) {
                $addonSyncData = [];
                foreach ($sourceAddons as $addon) {
                    $addonSyncData[$addon->id] = ['sort_order' => $addon->pivot->sort_order];
                }
                $clone->addons()->sync($addonSyncData);
            }

            return $clone;
        });

        return $this->ok(['id' => (int) $newProduct->id], 'Produk berhasil diduplikasi ke cabang tujuan.', null, 201);
    }

    public function destroyProduct(Product $product): JsonResponse
    {
        $product->delete();
        return $this->ok(null, 'Produk berhasil dihapus.');
    }

    public function categories(): JsonResponse
    {
        return $this->ok(Category::orderBy('name')->get(['id', 'name', 'slug']));
    }

    public function variations(Request $request): JsonResponse
    {
        $query = VariationGroup::with(['options', 'options.excludedIngredients']);

        if ($request->filled('search')) {
            $query->where('name', 'like', '%' . $request->search . '%');
        }

        if ($request->filled('type')) {
            $query->where('type', $request->type);
        }

        $groups = $query->orderBy('name')->get()->map(function (VariationGroup $group) {
            return [
                'id' => (int) $group->id,
                'name' => $group->name,
                'type' => $group->type,
                'is_required' => (bool) $group->is_required,
                'options' => $group->options->map(fn ($o) => [
                    'id' => (int) $o->id,
                    'name' => $o->name,
                    'short_name' => $o->short_name ?: $o->name,
                    'price_modifier' => (float) $o->price_modifier,
                    'cost_modifier' => (float) $o->cost_modifier,
                    'is_default' => (bool) $o->is_default,
                    'is_active' => (bool) $o->is_active,
                    'excluded_ingredients' => $o->excludedIngredients->pluck('id')->map(fn ($id) => (int) $id)->values()->all(),
                ])->values(),
            ];
        })->values();

        return $this->ok($groups);
    }

    public function storeVariation(Request $request): JsonResponse
    {
        $validated = $request->validate([
            'name' => 'required|string|max:255',
            'type' => 'required|in:single,multiple',
            'is_required' => 'boolean',
            'options' => 'required|array|min:1',
            'options.*.name' => 'required|string|max:255',
            'options.*.short_name' => 'nullable|string|max:50',
            'options.*.price_modifier' => 'nullable|numeric',
            'options.*.cost_modifier' => 'nullable|numeric',
            'options.*.is_default' => 'boolean',
            'options.*.excluded_ingredients' => 'nullable|array',
            'options.*.excluded_ingredients.*' => 'exists:raw_materials,id',
        ]);

        $group = DB::transaction(function () use ($validated, $request) {
            $group = VariationGroup::create([
                'name' => $validated['name'],
                'type' => $validated['type'],
                'is_required' => $request->boolean('is_required'),
            ]);

            foreach ($validated['options'] as $index => $opt) {
                $newOption = $group->options()->create([
                    'name' => $opt['name'],
                    'short_name' => $opt['short_name'] ?? null,
                    'price_modifier' => $opt['price_modifier'] ?? 0,
                    'cost_modifier' => $opt['cost_modifier'] ?? 0,
                    'is_default' => !empty($opt['is_default']),
                    'sort_order' => $index,
                ]);

                if (!empty($opt['excluded_ingredients'])) {
                    $newOption->excludedIngredients()->attach($opt['excluded_ingredients'], ['action' => 'exclude']);
                }
            }

            if ($group->type === 'single') {
                $defaults = $group->options()->where('is_default', true)->get();
                foreach ($defaults->skip(1) as $opt) {
                    $opt->update(['is_default' => false]);
                }
            }

            return $group;
        });

        return $this->ok(['id' => (int) $group->id], 'Grup variasi berhasil ditambahkan.', null, 201);
    }

    public function updateVariation(Request $request, VariationGroup $variation): JsonResponse
    {
        $validated = $request->validate([
            'name' => 'required|string|max:255',
            'type' => 'required|in:single,multiple',
            'is_required' => 'boolean',
            'options' => 'required|array|min:1',
            'options.*.id' => 'nullable|exists:variation_options,id',
            'options.*.name' => 'required|string|max:255',
            'options.*.short_name' => 'nullable|string|max:50',
            'options.*.price_modifier' => 'nullable|numeric',
            'options.*.cost_modifier' => 'nullable|numeric',
            'options.*.is_default' => 'boolean',
            'options.*.excluded_ingredients' => 'nullable|array',
            'options.*.excluded_ingredients.*' => 'exists:raw_materials,id',
        ]);

        DB::transaction(function () use ($validated, $request, $variation) {
            $variation->update([
                'name' => $validated['name'],
                'type' => $validated['type'],
                'is_required' => $request->boolean('is_required'),
            ]);

            $existingIds = [];
            foreach ($validated['options'] as $index => $opt) {
                $isDefault = !empty($opt['is_default']);

                if (!empty($opt['id'])) {
                    $option = $variation->options()->find($opt['id']);
                    if ($option) {
                        $option->update([
                            'name' => $opt['name'],
                            'short_name' => $opt['short_name'] ?? null,
                            'price_modifier' => $opt['price_modifier'] ?? 0,
                            'cost_modifier' => $opt['cost_modifier'] ?? 0,
                            'is_default' => $isDefault,
                            'sort_order' => $index,
                        ]);
                        $existingIds[] = $option->id;
                        if (!empty($opt['excluded_ingredients'])) {
                            $option->excludedIngredients()->syncWithPivotValues($opt['excluded_ingredients'], ['action' => 'exclude']);
                        } else {
                            $option->excludedIngredients()->detach();
                        }
                    }
                } else {
                    $newOption = $variation->options()->create([
                        'name' => $opt['name'],
                        'short_name' => $opt['short_name'] ?? null,
                        'price_modifier' => $opt['price_modifier'] ?? 0,
                        'cost_modifier' => $opt['cost_modifier'] ?? 0,
                        'is_default' => $isDefault,
                        'sort_order' => $index,
                    ]);
                    $existingIds[] = $newOption->id;
                    if (!empty($opt['excluded_ingredients'])) {
                        $newOption->excludedIngredients()->attach($opt['excluded_ingredients'], ['action' => 'exclude']);
                    }
                }
            }

            $variation->options()->whereNotIn('id', $existingIds)->delete();

            if ($variation->type === 'single') {
                $defaults = $variation->options()->where('is_default', true)->get();
                foreach ($defaults->skip(1) as $opt) {
                    $opt->update(['is_default' => false]);
                }
            }
        });

        return $this->ok(['id' => (int) $variation->id], 'Grup variasi berhasil diperbarui.');
    }

    public function destroyVariation(VariationGroup $variation): JsonResponse
    {
        $variation->delete();
        return $this->ok(null, 'Grup variasi berhasil dihapus.');
    }

    public function addons(Request $request): JsonResponse
    {
        $query = Addon::with('rawMaterials');

        if ($request->filled('search')) {
            $query->where('name', 'like', '%' . $request->search . '%');
        }

        $addons = $query->orderBy('name')->get();
        return $this->ok($addons->map(fn (Addon $a) => [
            'id' => (int) $a->id,
            'name' => $a->name,
            'selling_price' => (float) $a->selling_price,
            'cost_price' => (float) $a->cost_price,
            'gross_margin' => $a->gross_margin,
            'is_active' => (bool) $a->is_active,
            'is_available' => (bool) $a->is_available,
            'raw_materials' => $a->rawMaterials->map(fn ($rm) => [
                'id' => (int) $rm->id,
                'name' => $rm->name,
                'unit' => $rm->unit,
                'cost_per_unit' => (float) $rm->cost_per_unit,
                'quantity' => (float) ($rm->pivot->quantity ?? 0),
            ])->values(),
        ])->values());
    }

    public function storeAddon(Request $request): JsonResponse
    {
        $validated = $request->validate([
            'name' => 'required|string|max:255',
            'selling_price' => 'required|numeric|min:0',
            'is_active' => 'boolean',
            'ingredients' => 'nullable|array',
            'ingredients.*.id' => 'required_with:ingredients|exists:raw_materials,id',
            'ingredients.*.quantity' => 'required_with:ingredients|numeric|min:0',
        ]);

        $addon = DB::transaction(function () use ($validated, $request) {
            $addon = Addon::create([
                'name' => $validated['name'],
                'selling_price' => (float) $validated['selling_price'],
                'is_active' => $request->has('is_active') ? $request->boolean('is_active') : true,
                'cost_price' => 0,
            ]);

            if (!empty($validated['ingredients'])) {
                $syncData = [];
                foreach ($validated['ingredients'] as $ing) {
                    if (!empty($ing['id']) && (float) ($ing['quantity'] ?? 0) > 0) {
                        $syncData[(int) $ing['id']] = ['quantity' => (float) $ing['quantity']];
                    }
                }
                $addon->rawMaterials()->sync($syncData);
                $addon->load('rawMaterials');
                $addon->update(['cost_price' => $addon->calculateCostPrice()]);
            }

            return $addon;
        });

        return $this->ok(['id' => (int) $addon->id], 'Add-on berhasil ditambahkan.', null, 201);
    }

    public function updateAddon(Request $request, Addon $addon): JsonResponse
    {
        $validated = $request->validate([
            'name' => 'required|string|max:255',
            'selling_price' => 'required|numeric|min:0',
            'is_active' => 'boolean',
            'ingredients' => 'nullable|array',
            'ingredients.*.id' => 'required_with:ingredients|exists:raw_materials,id',
            'ingredients.*.quantity' => 'required_with:ingredients|numeric|min:0',
        ]);

        DB::transaction(function () use ($validated, $request, $addon) {
            $addon->update([
                'name' => $validated['name'],
                'selling_price' => (float) $validated['selling_price'],
                'is_active' => $request->has('is_active') ? $request->boolean('is_active') : $addon->is_active,
            ]);

            $syncData = [];
            foreach ($validated['ingredients'] ?? [] as $ing) {
                if (!empty($ing['id']) && (float) ($ing['quantity'] ?? 0) > 0) {
                    $syncData[(int) $ing['id']] = ['quantity' => (float) $ing['quantity']];
                }
            }
            $addon->rawMaterials()->sync($syncData);
            $addon->load('rawMaterials');
            $addon->update(['cost_price' => $addon->calculateCostPrice()]);
        });

        return $this->ok(['id' => (int) $addon->id], 'Add-on berhasil diperbarui.');
    }

    public function destroyAddon(Addon $addon): JsonResponse
    {
        $addon->delete();
        return $this->ok(null, 'Add-on berhasil dihapus.');
    }

    public function syncAddonCosts(): JsonResponse
    {
        $addons = Addon::with('rawMaterials')->get();

        DB::transaction(function () use ($addons) {
            foreach ($addons as $addon) {
                if ($addon->rawMaterials->isNotEmpty()) {
                    $addon->update(['cost_price' => $addon->calculateCostPrice()]);
                }
            }
        });

        return $this->ok(null, 'HPP seluruh add-on berhasil disinkronisasi dengan harga bahan baku terbaru.');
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

    public function storeRawMaterial(Request $request): JsonResponse
    {
        $branchId = $this->resolveBranchId($request);
        if (!$branchId) {
            return $this->fail('Pilih cabang spesifik sebelum menambahkan bahan baku.', 422);
        }

        $validated = $request->validate([
            'name' => 'required|string|max:255',
            'sku' => [
                'required',
                'string',
                Rule::unique('raw_materials')->where('branch_id', $branchId)->whereNull('deleted_at'),
            ],
            'unit' => 'required|string|max:50',
            'stock' => 'required|numeric|min:0',
            'low_stock_threshold' => 'required|numeric|min:0',
            'cost_per_unit' => 'required|numeric|min:0',
        ]);

        $validated['branch_id'] = $branchId;
        $material = RawMaterial::create($validated);

        return $this->ok((new RawMaterialResource($material))->resolve(), 'Bahan baku berhasil ditambahkan.', null, 201);
    }

    public function updateRawMaterial(Request $request, RawMaterial $rawMaterial, HppCalculationService $hpp): JsonResponse
    {
        $branchId = (int) $rawMaterial->branch_id;

        $validated = $request->validate([
            'name' => 'required|string|max:255',
            'sku' => [
                'required',
                'string',
                Rule::unique('raw_materials')
                    ->where('branch_id', $branchId)
                    ->whereNull('deleted_at')
                    ->ignore($rawMaterial->id),
            ],
            'unit' => 'required|string|max:50',
            'stock' => 'required|numeric|min:0',
            'low_stock_threshold' => 'required|numeric|min:0',
            'cost_per_unit' => 'required|numeric|min:0',
        ]);

        $costChanged = (float) $rawMaterial->cost_per_unit !== (float) $validated['cost_per_unit'];
        $rawMaterial->update($validated);

        if ($costChanged) {
            $hpp->syncCostsForBranch($branchId, (int) $rawMaterial->id);
        }

        return $this->ok((new RawMaterialResource($rawMaterial->fresh()))->resolve(), 'Bahan baku berhasil diperbarui.');
    }

    public function destroyRawMaterial(RawMaterial $rawMaterial): JsonResponse
    {
        $activeProducts = $rawMaterial->products()
            ->withoutGlobalScopes()
            ->whereNull('products.deleted_at')
            ->pluck('products.name')
            ->all();

        $activeAddons = Addon::whereNull('deleted_at')
            ->whereHas('rawMaterials', fn ($q) => $q->withoutGlobalScopes()->where('raw_materials.id', $rawMaterial->id))
            ->pluck('name')
            ->all();

        $variationOptions = VariationOption::whereHas(
            'excludedIngredients',
            fn ($q) => $q->withoutGlobalScopes()->where('raw_materials.id', $rawMaterial->id)
        )->pluck('name')->all();

        $references = [];
        if (!empty($activeProducts)) {
            $references[] = 'Produk: ' . implode(', ', array_slice($activeProducts, 0, 5));
        }
        if (!empty($activeAddons)) {
            $references[] = 'Add-on: ' . implode(', ', array_slice($activeAddons, 0, 5));
        }
        if (!empty($variationOptions)) {
            $references[] = 'Variasi: ' . implode(', ', array_slice($variationOptions, 0, 5));
        }

        if (!empty($references)) {
            return $this->fail(
                "Bahan baku '{$rawMaterial->name}' tidak dapat dihapus karena masih digunakan oleh " . implode('; ', $references) . '.',
                422
            );
        }

        $rawMaterial->delete();
        return $this->ok(null, 'Bahan baku berhasil dihapus.');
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
