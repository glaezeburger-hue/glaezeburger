<?php

namespace App\Http\Resources\Api\V1;

use Illuminate\Http\Request;
use Illuminate\Http\Resources\Json\JsonResource;

class KdsOrderResource extends JsonResource
{
    public function toArray(Request $request): array
    {
        return [
            'id' => (int) $this->id,
            'invoice_number' => $this->invoice_number,
            'customer_name' => $this->customer_name,
            'order_channel' => $this->order_channel ?? 'pos',
            'payment_status' => $this->payment_status,
            'order_status' => $this->order_status,
            'created_at' => $this->created_at?->copy()->setTimezone('Asia/Jakarta')->toIso8601String(),
            'items' => $this->items->map(fn ($item) => [
                'id' => (int) $item->id,
                'name' => $item->product->name ?? 'Unknown',
                'quantity' => (int) $item->quantity,
                'notes' => $item->notes,
                'variations' => $item->variations->map(fn ($v) => [
                    'group' => $v->variation_name,
                    'name' => $v->option_name,
                    'price_modifier' => (float) $v->price_modifier,
                ])->values(),
                'addons' => $item->addons->map(fn ($a) => [
                    'name' => $a->addon_name,
                    'quantity' => (int) $a->quantity,
                ])->values(),
            ])->values(),
        ];
    }
}
