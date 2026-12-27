<?php

namespace App\Http\Resources\Api\V1;

use Illuminate\Http\Request;
use Illuminate\Http\Resources\Json\JsonResource;

class ProductResource extends JsonResource
{
    public function toArray(Request $request): array
    {
        return [
            'id' => (int) $this->id,
            'branch_id' => (int) $this->branch_id,
            'category_id' => (int) $this->category_id,
            'category' => $this->whenLoaded('category', fn () => [
                'id' => (int) $this->category->id,
                'name' => $this->category->name,
                'slug' => $this->category->slug,
            ]),
            'name' => $this->name,
            'slug' => $this->slug,
            'sku' => $this->sku,
            'description' => $this->description,
            'cost_price' => (float) $this->cost_price,
            'selling_price' => (float) $this->selling_price,
            'is_recipe_based' => (bool) $this->is_recipe_based,
            'is_active' => (bool) $this->is_active,
            'stock' => (float) $this->stock,
            'calculated_stock' => (float) $this->calculated_stock,
            'stock_status' => $this->stock_status,
            'image_url' => \App\Support\MediaStorage::url($this->image_path),
            'raw_materials' => $this->whenLoaded('rawMaterials', fn () => $this->rawMaterials->map(fn ($rm) => [
                'id' => (int) $rm->id,
                'name' => $rm->name,
                'sku' => $rm->sku,
                'unit' => $rm->unit,
                'stock' => (float) $rm->stock,
                'low_stock_threshold' => (float) $rm->low_stock_threshold,
                'cost_per_unit' => (float) $rm->cost_per_unit,
                'quantity' => (float) ($rm->pivot->quantity ?? 0),
            ])->values()),
            'variation_groups' => $this->whenLoaded('variationGroups', fn () => $this->variationGroups->map(fn ($g) => [
                'id' => (int) $g->id,
                'name' => $g->name,
                'type' => $g->type,
                'is_required' => (bool) $g->is_required,
                'sort_order' => (int) ($g->pivot->sort_order ?? 0),
                'options' => $g->relationLoaded('options') ? $g->options->map(fn ($o) => [
                    'id' => (int) $o->id,
                    'name' => $o->name,
                    'short_name' => $o->short_name ?: $o->name,
                    'price_modifier' => (float) $o->price_modifier,
                    'cost_modifier' => (float) $o->cost_modifier,
                    'is_default' => (bool) $o->is_default,
                    'is_active' => (bool) $o->is_active,
                    'excluded_ingredients' => $o->relationLoaded('excludedIngredients')
                        ? $o->excludedIngredients->pluck('id')->map(fn ($id) => (int) $id)->values()
                        : [],
                    'excluded_ingredient_skus' => $o->relationLoaded('excludedIngredients')
                        ? $o->excludedIngredients->pluck('sku')->filter()->map(fn ($sku) => strtoupper(trim((string) $sku)))->values()
                        : [],
                ])->values() : [],
            ])->values()),
            'addons' => $this->whenLoaded('addons', fn () => $this->addons->map(fn ($a) => [
                'id' => (int) $a->id,
                'name' => $a->name,
                'selling_price' => (float) $a->selling_price,
                'is_active' => (bool) $a->is_active,
                'is_available' => (bool) $a->is_available,
                'raw_materials' => $a->relationLoaded('rawMaterials') ? $a->rawMaterials->map(fn ($rm) => [
                    'id' => (int) $rm->id,
                    'name' => $rm->name,
                    'sku' => $rm->sku,
                    'unit' => $rm->unit,
                    'stock' => (float) $rm->stock,
                    'low_stock_threshold' => (float) $rm->low_stock_threshold,
                    'cost_per_unit' => (float) $rm->cost_per_unit,
                    'quantity' => (float) ($rm->pivot->quantity ?? 0),
                ])->values() : [],
            ])->values()),
            'updated_at' => $this->updated_at?->copy()->setTimezone('Asia/Jakarta')->toIso8601String(),
        ];
    }
}
