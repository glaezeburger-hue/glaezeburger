<?php

namespace App\Http\Resources\Api\V1;

use Illuminate\Http\Request;
use Illuminate\Http\Resources\Json\JsonResource;

class RawMaterialResource extends JsonResource
{
    public function toArray(Request $request): array
    {
        return [
            'id' => (int) $this->id,
            'branch_id' => (int) $this->branch_id,
            'name' => $this->name,
            'sku' => $this->sku,
            'unit' => $this->unit,
            'stock' => (float) $this->stock,
            'low_stock_threshold' => (float) $this->low_stock_threshold,
            'cost_per_unit' => (float) $this->cost_per_unit,
            'stock_status' => $this->stock_status,
            'updated_at' => $this->updated_at?->copy()->setTimezone('Asia/Jakarta')->toIso8601String(),
        ];
    }
}
