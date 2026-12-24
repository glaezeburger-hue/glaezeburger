<?php

namespace App\Scopes;

use Illuminate\Database\Eloquent\Builder;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Scope;

class BranchGlobalScope implements Scope
{
    /**
     * Apply the branch scope to all queries on models using BranchScope trait.
     *
     * Rules:
     * 1. If a specific branch is set in session (`current_branch_id`), always filter by it.
     * 2. In HTTP context with an authenticated non-super_owner and no session branch:
     *    - Fallback to the user's assigned branch_id.
     *    - If the user has no branch assigned at all, fail closed with HTTP 403
     *      (never silently expose all branches).
     * 3. In HTTP context with an authenticated super_owner and `current_branch_id === null`:
     *    - Allow "Semua Cabang" view explicitly.
     * 4. In console/queue contexts (no HTTP session), callers MUST use `->forBranch($id)`
     *    or `->withoutGlobalScope(BranchGlobalScope::class)` explicitly.
     */
    public function apply(Builder $builder, Model $model): void
    {
        $table = $model->getTable();

        // Stateless API branch binding (takes precedence when set by SetApiBranchContext)
        if (app()->bound('api_branch_id')) {
            $apiBranchId = app('api_branch_id');
            if ($apiBranchId !== null) {
                $builder->where($table . '.branch_id', (int) $apiBranchId);
            }
            return;
        }

        $hasSession = app()->bound('session') && session()->isStarted();
        $branchId = $hasSession ? session('current_branch_id') : null;

        if ($branchId) {
            $builder->where($table . '.branch_id', (int) $branchId);
            return;
        }

        if (!app()->runningInConsole() && auth()->hasUser()) {
            $user = auth()->user();

            if ($user->isSuperOwner()) {
                return;
            }

            if ($user->branch_id) {
                $builder->where($table . '.branch_id', (int) $user->branch_id);
                return;
            }

            abort(403, 'Akses ditolak: akun Anda belum memiliki cabang yang ditetapkan.');
        }
    }
}
