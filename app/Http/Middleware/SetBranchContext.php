<?php

namespace App\Http\Middleware;

use App\Models\Branch;
use Closure;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Cache;
use Symfony\Component\HttpFoundation\Response;

class SetBranchContext
{
    private const BRANCH_CACHE_TTL_SECONDS = 60;

    /**
     * Set the current branch context for all queries.
     *
     * - super_owner: Can switch branches via session/request param
     * - Other roles: Always use their assigned branch
     */
    public function handle(Request $request, Closure $next): Response
    {
        $user = auth()->user();

        if (!$user) {
            return $next($request);
        }

        $isPollingRequest = $request->is(
            'api/kds/*',
            'pos/refresh-stock',
            'api/v1/pos/stock',
            'pos/shift/active'
        );

        if ($user->isSuperOwner()) {
            // Super owner can switch branches
            if ($request->has('switch_branch')) {
                $switchVal = $request->input('switch_branch');
                if ($switchVal === 'all') {
                    session([
                        'current_branch_id' => null,
                        'current_branch_name' => 'Semua Cabang',
                        'current_branch_code' => 'ALL',
                    ]);
                } else {
                    $branchId = (int) $switchVal;
                    $branch = Branch::where('id', $branchId)->where('is_active', true)->first();
                    if ($branch) {
                        session([
                            'current_branch_id' => $branch->id,
                            'current_branch_name' => $branch->name,
                            'current_branch_code' => $branch->code,
                        ]);
                    }
                }
                return redirect()->to($request->url());
            }

            // Use session value or fallback to first active branch
            if (!session()->has('current_branch_id')) {
                $branch = Branch::where('is_active', true)->orderBy('id')->first();
                if ($branch) {
                    session([
                        'current_branch_id' => $branch->id,
                        'current_branch_name' => $branch->name,
                        'current_branch_code' => $branch->code,
                    ]);
                }
            }
        } else {
            // Non-super_owner must have an assigned branch (fail closed)
            if (!$user->branch_id) {
                if ($request->expectsJson() || $isPollingRequest) {
                    return response()->json([
                        'success' => false,
                        'message' => 'Akses ditolak: akun Anda belum ditetapkan ke cabang mana pun.',
                    ], 403);
                }
                abort(403, 'Akses ditolak: akun Anda belum ditetapkan ke cabang mana pun.');
            }

            $cachedBranch = $this->getCachedBranch((int) $user->branch_id);

            session([
                'current_branch_id' => $user->branch_id,
                'current_branch_name' => $cachedBranch?->name ?? 'Unknown',
                'current_branch_code' => $cachedBranch?->code ?? '???',
            ]);
        }

        // Skip view sharing and $allBranches query on lightweight JSON polling requests
        if ($isPollingRequest || $request->expectsJson()) {
            return $next($request);
        }

        $currentBranchId = session('current_branch_id');
        $currentBranch = $currentBranchId ? $this->getCachedBranch((int) $currentBranchId) : null;

        view()->share('currentBranch', $currentBranch);
        view()->share('currentBranchId', $currentBranchId);
        view()->share('currentBranchName', session('current_branch_name'));

        // For super_owner: share all active branches for switcher dropdown
        if ($user->isSuperOwner()) {
            $allBranches = Cache::remember(
                'branches.active.list',
                self::BRANCH_CACHE_TTL_SECONDS,
                fn () => Branch::where('is_active', true)->orderBy('name')->get()
            );
            view()->share('allBranches', $allBranches);
        }

        return $next($request);
    }

    private function getCachedBranch(int $branchId): ?Branch
    {
        return Cache::remember(
            "branch.meta.{$branchId}",
            self::BRANCH_CACHE_TTL_SECONDS,
            fn () => Branch::find($branchId)
        );
    }

    public static function flushBranchCache(?int $branchId = null): void
    {
        Cache::forget('branches.active.list');
        if ($branchId) {
            Cache::forget("branch.meta.{$branchId}");
        }
    }
}
