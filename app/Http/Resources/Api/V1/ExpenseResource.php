<?php

namespace App\Http\Resources\Api\V1;

use Illuminate\Http\Request;
use Illuminate\Http\Resources\Json\JsonResource;

class ExpenseResource extends JsonResource
{
    public function toArray(Request $request): array
    {
        return [
            'id' => (int) $this->id,
            'branch_id' => (int) $this->branch_id,
            'expense_category_id' => (int) $this->expense_category_id,
            'category' => $this->whenLoaded('category', fn () => $this->category ? [
                'id' => (int) $this->category->id,
                'name' => $this->category->name,
                'icon' => $this->category->icon,
                'is_restock' => (bool) $this->category->is_restock,
            ] : null),
            'user_name' => $this->whenLoaded('user', fn () => $this->user?->name),
            'description' => $this->description,
            'amount' => (float) $this->amount,
            'expense_date' => $this->expense_date?->toDateString(),
            'payment_method' => $this->payment_method,
            'receipt_url' => $this->receipt_image ? asset('storage/' . $this->receipt_image) : null,
            'notes' => $this->notes,
            'restock_items' => $this->whenLoaded('restockItems', fn () => $this->restockItems->map(fn ($r) => [
                'id' => (int) $r->id,
                'raw_material_id' => (int) $r->raw_material_id,
                'raw_material_name' => $r->relationLoaded('rawMaterial') ? $r->rawMaterial?->name : null,
                'quantity' => (float) $r->quantity,
                'unit_cost' => (float) $r->unit_cost,
            ])->values()),
            'created_at' => $this->created_at?->copy()->setTimezone('Asia/Jakarta')->toIso8601String(),
            'updated_at' => $this->updated_at?->copy()->setTimezone('Asia/Jakarta')->toIso8601String(),
        ];
    }
}
