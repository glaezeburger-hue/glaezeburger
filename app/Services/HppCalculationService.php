<?php

namespace App\Services;

use App\Models\Addon;
use App\Models\Product;
use App\Models\RawMaterial;
use App\Models\VariationOption;
use App\Support\BranchMaterialResolver;

class HppCalculationService
{
    public function __construct(private readonly SettingService $settings)
    {
    }

    /**
     * Calculate updated unit cost for a raw material on restock.
     * Supports 'weighted_average' (default) and 'latest' via settings table.
     */
    public function calculateRestockUnitCost(
        float $currentStock,
        float $currentUnitCost,
        float $incomingQty,
        float $incomingUnitCost,
        ?int $branchId = null
    ): float {
        $method = (string) $this->settings->get('hpp_costing_method', 'weighted_average', $branchId);

        if ($method === 'latest' || $currentStock <= 0) {
            return round(max(0, $incomingUnitCost), 2);
        }

        $totalQty = $currentStock + $incomingQty;
        if ($totalQty <= 0) {
            return round(max(0, $incomingUnitCost), 2);
        }

        $weighted = (($currentStock * $currentUnitCost) + ($incomingQty * $incomingUnitCost)) / $totalQty;

        return round(max(0, $weighted), 2);
    }

    /**
     * Calculate recipe-based HPP for a product using branch-resolved raw materials.
     */
    public function calculateProductHpp(Product $product, ?int $branchId = null): float
    {
        if (!$product->is_recipe_based) {
            return round((float) $product->cost_price, 2);
        }

        $targetBranchId = $branchId ?? (int) $product->branch_id;
        $ingredients = $product->rawMaterials()->withoutGlobalScopes()->get();

        if ($ingredients->isEmpty()) {
            return round((float) $product->cost_price, 2);
        }

        $total = 0.0;
        foreach ($ingredients as $ingredient) {
            try {
                $material = BranchMaterialResolver::resolve($ingredient, $targetBranchId);
                $total += ((float) $ingredient->pivot->quantity) * ((float) $material->cost_per_unit);
            } catch (\RuntimeException $e) {
                $total += ((float) $ingredient->pivot->quantity) * ((float) $ingredient->cost_per_unit);
            }
        }

        return round($total, 2);
    }

    /**
     * Calculate HPP for an add-on using branch-resolved raw materials.
     */
    public function calculateAddonHpp(Addon $addon, ?int $branchId = null): float
    {
        $ingredients = $addon->rawMaterials()->withoutGlobalScopes()->get();
        if ($ingredients->isEmpty()) {
            return 0.0;
        }

        $total = 0.0;
        foreach ($ingredients as $ingredient) {
            try {
                $material = $branchId
                    ? BranchMaterialResolver::resolve($ingredient, $branchId)
                    : $ingredient;
                $total += ((float) $ingredient->pivot->quantity) * ((float) $material->cost_per_unit);
            } catch (\RuntimeException $e) {
                $total += ((float) $ingredient->pivot->quantity) * ((float) $ingredient->cost_per_unit);
            }
        }

        return round($total, 2);
    }

    /**
     * Dynamically compute the cost modifier for a VariationOption in the target branch.
     *
     * For options that exclude ingredients (e.g., "No Cheese"), returns the NEGATIVE
     * cost savings of excluded raw materials present in the product's recipe for that branch:
     *   -1 × sum(product_recipe_qty × branch_raw_material.cost_per_unit)
     *
     * Falls back to the option's configured cost_modifier when no ingredients are excluded.
     */
    public function calculateVariationCostModifier(
        VariationOption $option,
        Product $product,
        int $branchId
    ): float {
        $excludedTemplates = $option->relationLoaded('excludedIngredients')
            ? $option->excludedIngredients
            : $option->excludedIngredients()->withoutGlobalScopes()->get();

        if ($excludedTemplates->isEmpty()) {
            return round((float) $option->cost_modifier, 2);
        }

        $productIngredients = $product->relationLoaded('rawMaterials')
            ? $product->rawMaterials
            : $product->rawMaterials()->withoutGlobalScopes()->get();

        $excludedIds = BranchMaterialResolver::resolveExcludedIds(
            $excludedTemplates->pluck('id')->all(),
            $branchId
        );

        $savings = 0.0;
        foreach ($productIngredients as $ingredient) {
            try {
                $branchMaterial = BranchMaterialResolver::resolve($ingredient, $branchId);
            } catch (\RuntimeException $e) {
                continue;
            }

            if (in_array((int) $branchMaterial->id, $excludedIds, true)) {
                $savings += ((float) $ingredient->pivot->quantity) * ((float) $branchMaterial->cost_per_unit);
            }
        }

        return $savings > 0 ? round(-1 * $savings, 2) : 0.0;
    }

    /**
     * Sync cost_price of all active recipe-based products & add-ons impacted by a branch's material update.
     */
    public function syncCostsForBranch(int $branchId, ?int $rawMaterialId = null): array
    {
        $productQuery = Product::withoutGlobalScopes()
            ->whereNull('deleted_at')
            ->where('branch_id', $branchId)
            ->where('is_recipe_based', true);

        if ($rawMaterialId !== null) {
            $sku = RawMaterial::withoutGlobalScopes()->withTrashed()->whereKey($rawMaterialId)->value('sku');
            $productQuery->whereHas('rawMaterials', function ($q) use ($rawMaterialId, $sku) {
                $q->withoutGlobalScopes()->where(function ($inner) use ($rawMaterialId, $sku) {
                    $inner->where('raw_materials.id', $rawMaterialId);
                    if ($sku) {
                        $inner->orWhere('raw_materials.sku', $sku);
                    }
                });
            });
        }

        $productsUpdated = 0;
        foreach ($productQuery->get() as $product) {
            $newHpp = $this->calculateProductHpp($product, $branchId);
            if ((float) $product->cost_price !== $newHpp) {
                $product->update(['cost_price' => $newHpp]);
                $productsUpdated++;
            }
        }

        // Sync add-ons using branch 1 (primary catalog) or specified branch
        $addonQuery = Addon::whereNull('deleted_at');
        $addonsUpdated = 0;
        foreach ($addonQuery->get() as $addon) {
            if ($addon->rawMaterials()->withoutGlobalScopes()->exists()) {
                $newCost = $this->calculateAddonHpp($addon, $branchId);
                if ((float) $addon->cost_price !== $newCost) {
                    $addon->update(['cost_price' => $newCost]);
                    $addonsUpdated++;
                }
            }
        }

        return [
            'products_updated' => $productsUpdated,
            'addons_updated' => $addonsUpdated,
        ];
    }
}
