<?php

namespace App\Http\Resources\Api\V1;

use Illuminate\Http\Request;
use Illuminate\Http\Resources\Json\JsonResource;

class ShiftResource extends JsonResource
{
    public function toArray(Request $request): array
    {
        $tz = 'Asia/Jakarta';

        return [
            'id' => (int) $this->id,
            'branch_id' => (int) $this->branch_id,
            'user_id' => (int) $this->user_id,
            'opened_by' => $this->whenLoaded('user', fn () => $this->user?->name),
            'status' => $this->status,
            'opening_balance' => (float) $this->opening_balance,
            'closing_balance' => $this->closing_balance !== null ? (float) $this->closing_balance : null,
            'expected_balance' => $this->expected_balance !== null ? (float) $this->expected_balance : null,
            'total_cash_sales' => (float) $this->total_cash_sales,
            'total_qris_sales' => (float) $this->total_qris_sales,
            'difference' => $this->difference !== null ? (float) $this->difference : null,
            'notes' => $this->notes,
            'opened_at' => $this->opened_at?->copy()->setTimezone($tz)->toIso8601String(),
            'closed_at' => $this->closed_at?->copy()->setTimezone($tz)->toIso8601String(),
            'movements' => $this->whenLoaded('cashMovements', fn () => $this->cashMovements->map(fn ($m) => [
                'id' => (int) $m->id,
                'type' => $m->type,
                'amount' => (float) $m->amount,
                'reason' => $m->reason,
                'expense_id' => $m->expense_id ? (int) $m->expense_id : null,
                'user_id' => (int) $m->user_id,
                'created_at' => $m->created_at?->copy()->setTimezone($tz)->toIso8601String(),
            ])->values()),
        ];
    }
}
