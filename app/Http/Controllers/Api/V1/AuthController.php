<?php

namespace App\Http\Controllers\Api\V1;

use App\Http\Resources\Api\V1\UserResource;
use App\Models\Branch;
use App\Models\Setting;
use App\Models\User;
use App\Services\SettingService;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Hash;

class AuthController extends ApiController
{
    public function login(Request $request): JsonResponse
    {
        $validated = $request->validate([
            'email' => ['required', 'string', 'email'],
            'password' => ['required', 'string'],
            'device_name' => ['nullable', 'string', 'max:100'],
        ]);

        $user = User::with('branch')->where('email', $validated['email'])->first();

        if (!$user || !Hash::check($validated['password'], $user->password)) {
            return $this->fail('Email atau password tidak sesuai.', 401);
        }

        if (!$user->status) {
            $user->tokens()->delete();
            return $this->fail('Akun Anda dinonaktifkan. Silakan hubungi Owner.', 403);
        }

        $user->update(['last_login_at' => now()]);

        $deviceName = $validated['device_name'] ?? 'glaeze-pos-spa';
        $token = $user->createToken($deviceName)->plainTextToken;

        $branches = $user->isSuperOwner()
            ? Branch::where('is_active', true)->orderBy('name')->get(['id', 'name', 'code', 'city', 'phone'])
            : ($user->branch ? collect([$user->branch->only(['id', 'name', 'code', 'city', 'phone'])]) : collect());

        return $this->ok([
            'token' => $token,
            'token_type' => 'Bearer',
            'user' => (new UserResource($user))->resolve(),
            'active_branch_id' => $user->branch_id ? (int) $user->branch_id : null,
            'available_branches' => $branches->values(),
        ], 'Login berhasil.');
    }

    public function logout(Request $request): JsonResponse
    {
        $user = $request->user();
        if ($user && $user->currentAccessToken()) {
            $user->currentAccessToken()->delete();
        }

        return $this->ok(null, 'Logout berhasil.');
    }

    public function me(Request $request): JsonResponse
    {
        $user = $request->user()->load('branch');
        $activeBranchId = $this->resolveBranchId($request);

        return $this->ok([
            'user' => (new UserResource($user))->resolve(),
            'active_branch_id' => $activeBranchId,
            'active_branch' => $activeBranchId ? Branch::find($activeBranchId, ['id', 'name', 'code', 'address', 'city', 'phone', 'receipt_header', 'receipt_footer', 'receipt_instagram', 'receipt_tiktok']) : null,
            'available_branches' => $user->isSuperOwner()
                ? Branch::where('is_active', true)->orderBy('name')->get(['id', 'name', 'code', 'city'])
                : ($user->branch ? [$user->branch->only(['id', 'name', 'code', 'city'])] : []),
        ]);
    }

    public function switchBranch(Request $request): JsonResponse
    {
        $user = $request->user();
        if (!$user->isSuperOwner()) {
            return $this->fail('Hanya super_owner yang dapat berpindah cabang.', 403);
        }

        $validated = $request->validate([
            'branch_id' => ['required'],
        ]);

        if ($validated['branch_id'] === 'all') {
            if ($request->hasSession()) {
                $request->session()->put('current_branch_id', null);
            }
            return $this->ok(['active_branch_id' => null, 'mode' => 'all'], 'Beralih ke mode Semua Cabang.');
        }

        $branch = Branch::where('id', (int) $validated['branch_id'])->where('is_active', true)->first();
        if (!$branch) {
            return $this->fail('Cabang tidak ditemukan atau tidak aktif.', 404);
        }

        if ($request->hasSession()) {
            $request->session()->put('current_branch_id', $branch->id);
        }

        return $this->ok([
            'active_branch_id' => (int) $branch->id,
            'branch' => $branch->only(['id', 'name', 'code', 'city']),
        ], "Beralih ke cabang {$branch->name}.");
    }

    public function settings(Request $request, SettingService $settings): JsonResponse
    {
        $branchId = $this->resolveBranchId($request);
        $keys = ['brand_name', 'pb1_tax_rate', 'hpp_costing_method', 'logo_url', 'kds_overdue_minutes', 'qris_expiry_minutes'];

        $data = [];
        foreach ($keys as $key) {
            $data[$key] = $settings->get($key, null, $branchId);
        }

        return $this->ok($data);
    }

    public function updateSettings(Request $request, SettingService $settings): JsonResponse
    {
        $validated = $request->validate([
            'brand_name' => 'nullable|string|max:100',
            'pb1_tax_rate' => 'nullable|numeric|min:0|max:50',
            'hpp_costing_method' => 'nullable|in:weighted_average,latest',
            'logo_url' => 'nullable|string|max:500',
            'kds_overdue_minutes' => 'nullable|integer|min:1|max:120',
            'qris_expiry_minutes' => 'nullable|integer|min:1|max:120',
            'scope' => 'nullable|in:global,branch',
        ]);

        $user = $request->user();
        $scope = $validated['scope'] ?? ($user->isSuperOwner() ? 'global' : 'branch');
        $branchId = $scope === 'branch' ? $this->resolveBranchId($request) : null;

        if ($scope === 'global' && !$user->isSuperOwner()) {
            return $this->fail('Hanya super_owner yang dapat mengubah pengaturan global.', 403);
        }

        $types = [
            'brand_name' => 'string',
            'pb1_tax_rate' => 'number',
            'hpp_costing_method' => 'string',
            'logo_url' => 'string',
            'kds_overdue_minutes' => 'number',
            'qris_expiry_minutes' => 'number',
        ];

        foreach ($types as $key => $type) {
            if (array_key_exists($key, $validated) && $validated[$key] !== null) {
                $settings->set($key, $validated[$key], $type, $branchId);
            }
        }

        return $this->settings($request, $settings);
    }
}
