<?php

namespace App\Http\Middleware;

use Closure;
use Illuminate\Http\Request;
use Symfony\Component\HttpFoundation\Response;

class EnsureActiveApiUser
{
    /**
     * Reject deactivated or soft-deleted staff accounts immediately and revoke their Sanctum tokens.
     */
    public function handle(Request $request, Closure $next): Response
    {
        $user = $request->user();

        if ($user && (!$user->status || $user->trashed())) {
            if (method_exists($user, 'tokens')) {
                $user->tokens()->delete();
            }

            return response()->json([
                'success' => false,
                'message' => 'Akun Anda telah dinonaktifkan. Seluruh token akses dicabut.',
                'data' => null,
                'meta' => null,
                'errors' => null,
            ], 401);
        }

        return $next($request);
    }
}
