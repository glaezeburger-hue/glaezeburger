<?php

namespace App\Http\Resources\Api\V1;

use Illuminate\Http\Request;
use Illuminate\Http\Resources\Json\JsonResource;

class UserResource extends JsonResource
{
    public function toArray(Request $request): array
    {
        return [
            'id' => (int) $this->id,
            'name' => $this->name,
            'email' => $this->email,
            'role' => $this->role,
            'status' => (bool) $this->status,
            'branch_id' => $this->branch_id ? (int) $this->branch_id : null,
            'branch' => $this->whenLoaded('branch', fn () => $this->branch ? [
                'id' => (int) $this->branch->id,
                'name' => $this->branch->name,
                'code' => $this->branch->code,
            ] : null),
            'last_login_at' => $this->last_login_at?->copy()->setTimezone('Asia/Jakarta')->toIso8601String(),
        ];
    }
}
