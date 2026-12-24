<?php

namespace App\Http\Resources\Api\V1;

use Illuminate\Http\Request;
use Illuminate\Http\Resources\Json\JsonResource;

class VoucherResource extends JsonResource
{
    public function toArray(Request $request): array
    {
        $tz = 'Asia/Jakarta';

        return [
            'id' => (int) $this->id,
            'code' => $this->code,
            'reward_type' => $this->reward_type,
            'reward_value' => (float) $this->reward_value,
            'free_product_id' => $this->free_product_id ? (int) $this->free_product_id : null,
            'free_product_name' => $this->whenLoaded('freeProduct', fn () => $this->freeProduct?->name),
            'min_purchase' => (float) $this->min_purchase,
            'max_discount' => $this->max_discount !== null ? (float) $this->max_discount : null,
            'quota' => $this->quota !== null ? (int) $this->quota : null,
            'used_count' => (int) $this->used_count,
            'valid_from' => $this->valid_from?->copy()->setTimezone($tz)->toIso8601String(),
            'valid_until' => $this->valid_until?->copy()->setTimezone($tz)->toIso8601String(),
            'is_active' => (bool) $this->is_active,
        ];
    }
}
