<?php

namespace App\Services;

use App\Models\AuditLog;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Support\Facades\Schema;

class AuditLogService
{
    public function log(
        string $action,
        ?Model $auditable = null,
        ?array $oldValues = null,
        ?array $newValues = null,
        ?int $branchId = null,
        ?int $userId = null
    ): ?AuditLog {
        if (!Schema::hasTable('audit_logs')) {
            return null;
        }

        $request = app()->bound('request') ? request() : null;
        $resolvedBranchId = $branchId
            ?? ($auditable && isset($auditable->branch_id) ? (int) $auditable->branch_id : null)
            ?? (app()->bound('session') && session()->isStarted() ? session('current_branch_id') : null);

        $resolvedUserId = $userId ?? (auth()->hasUser() ? (int) auth()->id() : null);

        return AuditLog::create([
            'branch_id' => $resolvedBranchId,
            'user_id' => $resolvedUserId,
            'action' => $action,
            'auditable_type' => $auditable ? $auditable::class : null,
            'auditable_id' => $auditable?->getKey(),
            'old_values' => $oldValues,
            'new_values' => $newValues,
            'ip_address' => $request?->ip(),
            'user_agent' => $request ? substr((string) $request->userAgent(), 0, 500) : null,
            'created_at' => now(),
        ]);
    }
}
