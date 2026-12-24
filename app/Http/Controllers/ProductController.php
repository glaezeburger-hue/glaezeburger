<?php

namespace App\Http\Controllers;

use App\Models\Addon;
use App\Models\Category;
use App\Models\Product;
use App\Models\RawMaterial;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Storage;
use Illuminate\Support\Str;
use Illuminate\Validation\Rule;

class ProductController extends Controller
{
    /**
     * Display a listing of the resource.
     */
    public function index(Request $request)
    {
        $query = Product::with(['category', 'rawMaterials', 'variationGroups', 'addons']);

        if ($request->filled('search')) {
            $search = $request->search;
            $query->where(function ($q) use ($search) {
                $q->where('name', 'like', '%' . $search . '%')
                  ->orWhere('sku', 'like', '%' . $search . '%');
            });
        }

        if ($request->filled('category_id')) {
            $query->where('category_id', $request->category_id);
        }

        $products = $query->latest()->paginate(10)->withQueryString();
        $categories = Category::orderBy('name')->get();
        $rawMaterials = RawMaterial::orderBy('name')->get(['id', 'name', 'unit', 'cost_per_unit']);
        $variationGroups = \App\Models\VariationGroup::with('options')->get();
        $addonsList = Addon::orderBy('name')->get();
        $branches = \App\Models\Branch::where('is_active', true)
            ->where('id', '!=', session('current_branch_id'))
            ->get();

        return view('products.index', compact('products', 'categories', 'rawMaterials', 'variationGroups', 'addonsList', 'branches'));
    }

    /**
     * Store a newly created resource in storage.
     */
    public function store(Request $request)
    {
        $branchId = (int) session('current_branch_id');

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
            'is_active' => 'boolean',
            'is_recipe_based' => 'boolean',
            'ingredients' => 'nullable|array',
            'ingredients.*.id' => 'required_with:ingredients|exists:raw_materials,id',
            'ingredients.*.quantity' => 'required_with:ingredients|numeric|min:0',
            'variation_groups' => 'nullable|array',
            'variation_groups.*' => 'exists:variation_groups,id',
            'addons' => 'nullable|array',
            'addons.*' => 'exists:addons,id',
        ]);

        // Guard against MySQL composite UNIQUE(sku, branch_id) / UNIQUE(slug, branch_id) colliding with soft-deleted rows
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
            return back()->withInput()->with('error', "SKU atau nama/slug bentrok dengan produk yang sudah dihapus ('{$trashedConflict->name}', SKU: {$trashedConflict->sku}). Gunakan SKU/nama lain atau pulihkan produk tersebut.");
        }

        $activeSlugExists = Product::withoutGlobalScopes()
            ->whereNull('deleted_at')
            ->where('branch_id', $branchId)
            ->where('slug', $slug)
            ->exists();

        if ($activeSlugExists) {
            return back()->withInput()->with('error', "Slug produk '{$slug}' sudah digunakan di cabang ini. Gunakan nama produk yang sedikit berbeda.");
        }

        $validated['slug'] = $slug;

        if ($request->hasFile('image')) {
            $validated['image_path'] = $request->file('image')->store('products', 'public');
        }

        // Handle recipe-based stock
        $validated['is_recipe_based'] = $request->input('is_recipe_based', 0) ? 1 : 0;
        if ($validated['is_recipe_based']) {
            $validated['stock'] = 0; // Or keep it null, based on your logic, but defaults to 0
        } else {
            $validated['stock'] = $request->input('stock', 0);
        }

        $product = Product::create($validated);
        
        if ($validated['is_recipe_based'] && $request->has('ingredients')) {
            $syncData = [];
            foreach ($request->ingredients as $ingredient) {
                if (!empty($ingredient['id']) && !empty($ingredient['quantity'])) {
                    $syncData[$ingredient['id']] = ['quantity' => $ingredient['quantity']];
                }
            }
            $product->rawMaterials()->sync($syncData);

            // Auto-update cost_price from calculated HPP
            $product->load('rawMaterials');
            $product->update(['cost_price' => $product->calculateHpp()]);
        }

        if ($request->has('variation_groups')) {
            $syncData = [];
            foreach ($request->variation_groups as $index => $groupId) {
                $syncData[$groupId] = ['sort_order' => $index];
            }
            $product->variationGroups()->sync($syncData);
        }

        if ($request->has('addons')) {
            $syncData = [];
            foreach ($request->addons as $index => $addonId) {
                $syncData[$addonId] = ['sort_order' => $index];
            }
            $product->addons()->sync($syncData);
        }

        return redirect()->route('products.index')->with('success', 'Product created successfully.');
    }

    /**
     * Display the specified resource.
     */
    public function show(Product $product)
    {
        // If they somehow land here, redirect back to index
        return redirect()->route('products.index');
    }

    /**
     * Update the specified resource in storage.
     */
    public function update(Request $request, Product $product)
    {
        $branchId = (int) session('current_branch_id');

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
            'is_active' => 'boolean',
            'is_recipe_based' => 'boolean',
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
            return back()->withInput()->with('error', "SKU atau nama/slug bentrok dengan produk yang sudah dihapus ('{$trashedConflict->name}', SKU: {$trashedConflict->sku}).");
        }

        $activeSlugExists = Product::withoutGlobalScopes()
            ->whereNull('deleted_at')
            ->where('branch_id', $branchId)
            ->where('slug', $slug)
            ->where('id', '!=', $product->id)
            ->exists();

        if ($activeSlugExists) {
            return back()->withInput()->with('error', "Slug produk '{$slug}' sudah digunakan di cabang ini. Gunakan nama produk yang sedikit berbeda.");
        }

        $validated['slug'] = $slug;

        if ($request->hasFile('image')) {
            // Delete old image
            if ($product->image_path) {
                Storage::disk('public')->delete($product->image_path);
            }
            $validated['image_path'] = $request->file('image')->store('products', 'public');
        }

        // Handle recipe-based stock
        $validated['is_recipe_based'] = $request->input('is_recipe_based', 0) ? 1 : 0;
        if ($validated['is_recipe_based']) {
            $validated['stock'] = 0;
        } else {
            $validated['stock'] = $request->input('stock', 0);
        }

        $product->update($validated);

        if ($validated['is_recipe_based'] && $request->has('ingredients')) {
            $syncData = [];
            foreach ($request->ingredients as $ingredient) {
                if (!empty($ingredient['id']) && !empty($ingredient['quantity'])) {
                    $syncData[$ingredient['id']] = ['quantity' => $ingredient['quantity']];
                }
            }
            $product->rawMaterials()->sync($syncData);

            // Auto-update cost_price from calculated HPP
            $product->load('rawMaterials');
            $product->update(['cost_price' => $product->calculateHpp()]);
        } else {
            // Un-sync if it's no longer recipe-based
            $product->rawMaterials()->sync([]);
        }

        if ($request->has('variation_groups')) {
            $syncData = [];
            foreach ($request->variation_groups as $index => $groupId) {
                $syncData[$groupId] = ['sort_order' => $index];
            }
            $product->variationGroups()->sync($syncData);
        } else {
            $product->variationGroups()->sync([]);
        }

        if ($request->has('addons')) {
            $syncData = [];
            foreach ($request->addons as $index => $addonId) {
                $syncData[$addonId] = ['sort_order' => $index];
            }
            $product->addons()->sync($syncData);
        } else {
            $product->addons()->sync([]);
        }

        return redirect()->route('products.index')->with('success', 'Product updated successfully.');
    }

    /**
     * Remove the specified resource from storage.
     */
    public function destroy(Product $product)
    {
        $product->delete();
        return redirect()->route('products.index')->with('success', 'Product deleted successfully.');
    }

    /**
     * Toggle the active status of the product.
     */
    public function toggleActive(Product $product)
    {
        $product->is_active = !$product->is_active;
        $product->save();

        return response()->json([
            'success' => true,
            'is_active' => $product->is_active,
            'message' => 'Status updated successfully.'
        ]);
    }

    /**
     * Duplicate a product to another branch.
     */
    public function duplicate(Request $request, Product $product)
    {
        $request->validate([
            'target_branch_id' => 'required|exists:branches,id',
        ]);

        $targetBranchId = $request->target_branch_id;

        // Ensure we're not duplicating to the same branch
        if ($targetBranchId == session('current_branch_id')) {
            return back()->with('error', 'Cannot duplicate product to the same branch.');
        }

        // Check if SKU or slug already exists in target branch (including soft-deleted rows)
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
            return back()->with('error', "Produk dengan SKU {$product->sku} atau slug {$product->slug} sudah ada di cabang tujuan{$status}.");
        }

        \Illuminate\Support\Facades\DB::transaction(function () use ($product, $targetBranchId) {
            // 1. Clone Product (and copy image file so branches never share the same file path)
            $newProduct = $product->replicate();
            $newProduct->branch_id = $targetBranchId;

            if ($product->image_path && Storage::disk('public')->exists($product->image_path)) {
                $extension = pathinfo($product->image_path, PATHINFO_EXTENSION) ?: 'png';
                $newImagePath = 'products/' . Str::uuid() . '.' . $extension;
                Storage::disk('public')->copy($product->image_path, $newImagePath);
                $newProduct->image_path = $newImagePath;
            }

            $newProduct->save();

            // 2. Clone Raw Material Ingredients
            $sourceIngredients = $product->rawMaterials()->withoutGlobalScopes()->get();
            if ($product->is_recipe_based && $sourceIngredients->isNotEmpty()) {
                $syncData = [];
                foreach ($sourceIngredients as $ingredient) {
                    // Find or create the corresponding raw material in the target branch
                    $targetMaterial = \App\Models\RawMaterial::withTrashed()
                        ->withoutGlobalScopes()
                        ->where('branch_id', $targetBranchId)
                        ->where('sku', $ingredient->sku)
                        ->first();

                    if ($targetMaterial) {
                        // If it was soft-deleted, restore it to use it again
                        if ($targetMaterial->trashed()) {
                            $targetMaterial->restore();
                        }
                    } else {
                        $targetMaterial = \App\Models\RawMaterial::create([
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
                $newProduct->rawMaterials()->sync($syncData);
                
                // Recalculate HPP for target product
                $newProduct->load('rawMaterials');
                $newProduct->update(['cost_price' => $newProduct->calculateHpp()]);
            }

            // 3. Clone Variation Groups
            $sourceVariationGroups = $product->variationGroups()->withoutGlobalScopes()->get();
            if ($sourceVariationGroups->isNotEmpty()) {
                $varSyncData = [];
                foreach ($sourceVariationGroups as $vg) {
                    $varSyncData[$vg->id] = ['sort_order' => $vg->pivot->sort_order];
                }
                $newProduct->variationGroups()->sync($varSyncData);
            }

            // 4. Clone Addons
            $sourceAddons = $product->addons()->withoutGlobalScopes()->get();
            if ($sourceAddons->isNotEmpty()) {
                $addonSyncData = [];
                foreach ($sourceAddons as $addon) {
                    $addonSyncData[$addon->id] = ['sort_order' => $addon->pivot->sort_order];
                }
                $newProduct->addons()->sync($addonSyncData);
            }
        });

        return back()->with('success', 'Product duplicated successfully to the target branch.');
    }
}
