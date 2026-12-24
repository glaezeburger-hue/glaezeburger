<?php

namespace App\Http\Resources\Api\V1;

use Illuminate\Http\Request;
use Illuminate\Http\Resources\Json\JsonResource;

class StockMovementResource extends JsonResource
{
    public function toArray(Request $request): array
    {
        return [
            'id' => (int) $this->id,
            'branch_id' => (int) $this->branch_id,
            'raw_material_id' => $this->raw_material_id ? (int) $this->raw_material_id : null,
            'raw_material_name' => $this->whenLoaded('rawMaterial', fn () => $this->rawMaterial?->name),
            'product_id' => $this->product_id ? (int) $this->product_id : null,
            'product_name' => $this->whenLoaded('product', fn () => $this->product?->name),
            'user_id' => $this->user_id ? (int) $this->user_id : null,
            'user_name' => $this->whenLoaded('user', fn () => $this->user?->name),
            'type' => $this->type,
            'quantity_change' => (float) $this->quantity_change,
            'balance_before' => (float) $this->balance_before,
            'balance_after' => (float) $this->balance_after,
            'unit_cost' => (float) $this->unit_cost,
            'reference_type' => $this->reference_type,
            'reference_id' => $this->reference_id ? (int) $this->reference_id : null,
            'notes' => $this->notes,
            'created_at' => $this->created_at?->copy()->setTimezone('Asia/Jakarta')->toIso8601String(),
        ];
    }
}
