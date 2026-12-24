<?php

namespace App\Http\Middleware;

use App\Models\Branch;
use Closure;
use Illuminate\Http\Request;
use Symfony\Component\HttpFoundation\Response;

class SetApiBranchContext
{
    /**
     * Resolve active branch context cleanly for stateless Sanctum Bearer Token API
     * as well as optional session-cookie SPA requests.
     */
    public function handle(Request $request, Closure $next): Response
    {
        $user = $request->user();
        if (!$user) {
            return $next($request);
        }

        $branchId = null;

        if ($user->isSuperOwner()) {
            $headerVal = $request->header('X-Branch-Id') ?? $request->query('branch_id');

            if ($headerVal === 'all') {
                $branchId = null;
            } elseif ($headerVal !== null && $headerVal !== '') {
                $candidate = Branch::where('id', (int) $headerVal)->where('is_active', true)->first();
                if (!$candidate) {
                    return response()->json([
                        'success' => false,
                        'message' => 'Cabang yang dipilih tidak ditemukan atau tidak aktif.',
                        'data' => null,
                        'meta' => null,
                        'errors' => null,
                    ], 404);
                }
                $branchId = (int) $candidate->id;
            } elseif ($request->hasSession() && $request->session()->has('current_branch_id')) {
                $branchId = $request->session()->get('current_branch_id') ? (int) $request->session()->get('current_branch_id') : null;
            } elseif ($user->branch_id) {
                $branchId = (int) $user->branch_id;
            }
        } else {
            if (!$user->branch_id) {
                return response()->json([
                    'success' => false,
                    'message' => 'Akses ditolak: akun Anda belum ditetapkan ke cabang mana pun.',
                    'data' => null,
                    'meta' => null,
                    'errors' => null,
                ], 403);
            }
            $branchId = (int) $user->branch_id;
        }

        // Bind for BranchGlobalScope (stateless-safe!)
        app()->instance('api_branch_id', $branchId);
        $request->attributes->set('branch_id', $branchId);

        if ($request->hasSession() && $request->session()->isStarted()) {
            $request->session()->put('current_branch_id', $branchId);
        }

        return $next($request);
    }
}
