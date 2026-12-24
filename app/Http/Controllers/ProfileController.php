<?php

namespace App\Http\Controllers;

use App\Http\Requests\ProfileUpdateRequest;
use Illuminate\Http\RedirectResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Auth;
use Illuminate\Support\Facades\Redirect;
use Illuminate\View\View;

class ProfileController extends Controller
{
    /**
     * Display the user's profile form.
     */
    public function edit(Request $request): View
    {
        return view('profile.edit', [
            'user' => $request->user(),
        ]);
    }

    /**
     * Update the user's profile information.
     */
    public function update(ProfileUpdateRequest $request): RedirectResponse
    {
        $request->user()->fill($request->validated());

        if ($request->user()->isDirty('email')) {
            $request->user()->email_verified_at = null;
        }

        $request->user()->save();

        return Redirect::route('profile.edit')->with('status', 'profile-updated');
    }

    /**
     * Delete the user's account.
     */
    public function destroy(Request $request): RedirectResponse
    {
        $request->validateWithBag('userDeletion', [
            'password' => ['required', 'current_password'],
        ]);

        $user = $request->user();

        // Prevent deleting the last active super_owner account
        if ($user->isSuperOwner()) {
            $activeSuperOwners = \App\Models\User::where('role', 'super_owner')
                ->where('status', true)
                ->count();
            if ($activeSuperOwners <= 1) {
                return Redirect::route('profile.edit')
                    ->withErrors(['password' => 'Tidak dapat menghapus satu-satunya akun super_owner yang aktif.'], 'userDeletion');
            }
        }

        // Prevent deleting an account that still has an open shift
        $hasOpenShift = \App\Models\CashRegister::withoutGlobalScopes()
            ->where('user_id', $user->id)
            ->where('status', 'open')
            ->exists();

        if ($hasOpenShift) {
            return Redirect::route('profile.edit')
                ->withErrors(['password' => 'Tidak dapat menghapus akun yang masih memiliki shift kasir berstatus open. Tutup shift terlebih dahulu.'], 'userDeletion');
        }

        Auth::logout();

        $user->tokens()->delete();
        $user->delete();

        $request->session()->invalidate();
        $request->session()->regenerateToken();

        return Redirect::to('/');
    }
}
