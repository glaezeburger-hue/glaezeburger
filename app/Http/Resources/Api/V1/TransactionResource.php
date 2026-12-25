<?php

namespace App\Http\Resources\Api\V1;

use Illuminate\Http\Request;
use Illuminate\Http\Resources\Json\JsonResource;

class TransactionResource extends JsonResource
{
    public function toArray(Request $request): array
    {
        $tz = 'Asia/Jakarta';
        $clientCreatedAt = $this->additional['client_created_at'] ?? null;

        return [
            'id' => (int) $this->id,
            'branch_id' => (int) $this->branch_id,
            'invoice_number' => $this->invoice_number,
            'idempotency_key' => $this->idempotency_key,
            'customer_name' => $this->customer_name,
            'cashier' => $this->whenLoaded('user', fn () => $this->user ? [
                'id' => (int) $this->user->id,
                'name' => $this->user->name,
            ] : null),
            'order_channel' => $this->order_channel ?? 'pos',
            'platform_commission_amount' => (float) ($this->platform_commission_amount ?? 0),
            'subtotal' => (float) $this->subtotal,
            'discount_type' => $this->discount_type,
            'discount_value' => (float) $this->discount_value,
            'discount_amount' => (float) $this->discount_amount,
            'voucher_code' => $this->whenLoaded('voucher', fn () => $this->voucher?->code),
            'voucher_discount_amount' => (float) $this->voucher_discount_amount,
            'net_sales' => (float) $this->net_sales,
            'tax_rate' => (float) ($this->tax_rate ?? 0),
            'tax_amount' => (float) $this->tax_amount,
            'total_amount' => (float) $this->total_amount,
            'cash_received' => $this->cash_received !== null ? (float) $this->cash_received : null,
            'change_amount' => $this->change_amount !== null ? (float) $this->change_amount : null,
            'payment_method' => $this->payment_method,
            'payment_provider' => $this->payment_provider,
            'payment_status' => $this->payment_status,
            'payment_reference' => $this->payment_reference,
            'external_payment_id' => $this->external_payment_id,
            'payment_expires_at' => $this->payment_expires_at?->copy()->setTimezone($tz)->toIso8601String(),
            'payment_confirmed_at' => $this->payment_confirmed_at?->copy()->setTimezone($tz)->toIso8601String(),
            'order_status' => $this->order_status,
            'completed_at' => $this->completed_at?->copy()->setTimezone($tz)->toIso8601String(),
            'voided_at' => $this->voided_at?->copy()->setTimezone($tz)->toIso8601String(),
            'voided_by_name' => $this->whenLoaded('voidedBy', fn () => $this->voidedBy?->name),
            'void_reason' => $this->void_reason,
            'is_imported' => (bool) $this->is_imported,
            'cash_register_id' => $this->cash_register_id ? (int) $this->cash_register_id : null,
            'client_created_at' => $clientCreatedAt,
            'synced_at' => $this->created_at?->copy()->setTimezone($tz)->toIso8601String(),
            'created_at' => $this->created_at?->copy()->setTimezone($tz)->toIso8601String(),
            'updated_at' => $this->updated_at?->copy()->setTimezone($tz)->toIso8601String(),
            'items' => $this->whenLoaded('items', fn () => $this->items->map(fn ($item) => [
                'id' => (int) $item->id,
                'product_id' => (int) $item->product_id,
                'product_name' => $item->relationLoaded('product') ? ($item->product->name ?? 'Deleted Product') : null,
                'quantity' => (int) $item->quantity,
                'price' => (float) $item->price,
                'cost_price' => (float) $item->cost_price,
                'subtotal' => (float) $item->subtotal,
                'notes' => $item->notes,
                'variations' => $item->relationLoaded('variations') ? $item->variations->map(fn ($v) => [
                    'group' => $v->variation_name,
                    'option' => $v->option_name,
                    'price_modifier' => (float) $v->price_modifier,
                    'cost_modifier' => (float) $v->cost_modifier,
                ])->values() : [],
                'addons' => $item->relationLoaded('addons') ? $item->addons->map(fn ($a) => [
                    'addon_id' => (int) $a->addon_id,
                    'name' => $a->addon_name,
                    'price' => (float) $a->selling_price,
                    'cost_price' => (float) $a->cost_price,
                    'quantity' => (int) $a->quantity,
                ])->values() : [],
            ])->values()),
        ];
    }
}
