<?php

namespace App\Http\Controllers\Auth;

use App\Http\Controllers\Controller;
use App\Http\Requests\Auth\LoginRequest;
use App\Providers\RouteServiceProvider;
use Illuminate\Http\RedirectResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Auth;
use Illuminate\View\View;
use Symfony\Component\HttpFoundation\BinaryFileResponse;

class AuthenticatedSessionController extends Controller
{
    /**
     * Display the login view (defaults to the new React SPA login at /login unless ?legacy=1).
     */
    public function create(Request $request): View|RedirectResponse|BinaryFileResponse
    {
        if (!$request->boolean('legacy')) {
            $spaIndex = public_path('spa/index.html');
            if (is_file($spaIndex)) {
                return response()->file($spaIndex, [
                    'Content-Type' => 'text/html; charset=UTF-8',
                    'Cache-Control' => 'no-cache, must-revalidate',
                ]);
            }
        }

        return view('auth.login');
    }

    /**
     * Handle an incoming authentication request.
     */
    public function store(LoginRequest $request): RedirectResponse
    {
        $request->authenticate();

        $request->session()->regenerate();

        $role = $request->user()->role;
        if (in_array($role, ['owner', 'super_owner'])) {
            return redirect()->intended(route('dashboard'));
        } elseif ($role === 'cashier') {
            return redirect()->intended(route('pos.index'));
        } elseif ($role === 'kitchen') {
            return redirect()->intended(route('kds.index'));
        }

        return redirect()->intended(RouteServiceProvider::HOME);
    }

    /**
     * Destroy an authenticated session.
     */
    public function destroy(Request $request): RedirectResponse
    {
        Auth::guard('web')->logout();

        $request->session()->invalidate();

        $request->session()->regenerateToken();

        return redirect('/');
    }
}
