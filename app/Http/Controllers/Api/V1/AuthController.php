<?php

namespace App\Http\Controllers\Api\V1;

use App\Http\Resources\Api\V1\UserResource;
use App\Models\Branch;
use App\Models\User;
use App\Services\AuditLogService;
use App\Services\QrisService;
use App\Services\SettingService;
use App\Support\MediaStorage;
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
        $user = $request->user();
        $isOwner = in_array($user->role, ['owner', 'super_owner'], true);

        $data = $settings->getAll($branchId);

        // Hide raw QRIS payload from non-owner staff for security
        if (!$isOwner) {
            unset($data['qris_static_payload']);
        }

        $branch = $branchId
            ? Branch::find($branchId, ['id', 'name', 'code', 'address', 'city', 'phone', 'receipt_header', 'receipt_footer', 'receipt_instagram', 'receipt_tiktok'])
            : null;

        $qrisPayloadRaw = trim((string) ($settings->get('qris_static_payload', '', $branchId) ?? ''));
        $envQris = trim((string) config('services.qris.static_payload', ''));
        $effectiveQris = $qrisPayloadRaw !== '' ? $qrisPayloadRaw : $envQris;
        $qrisMeta = $isOwner && $effectiveQris !== '' ? QrisService::validateStaticPayload($effectiveQris) : null;

        $data['_meta'] = [
            'active_branch_id' => $branchId,
            'active_branch_name' => $branch?->name,
            'branch_override_keys' => $settings->branchOverrideKeys($branchId),
            'qris_using_env_fallback' => $qrisPayloadRaw === '' && $envQris !== '',
            'qris_merchant_name' => $qrisMeta['merchant_name'] ?? null,
            'qris_merchant_city' => $qrisMeta['merchant_city'] ?? null,
            'qris_valid' => $qrisMeta['valid'] ?? false,
            'branch_receipt' => $branch,
            'media_disk' => MediaStorage::diskName(),
        ];

        return $this->ok($data);
    }

    public function updateSettings(Request $request, SettingService $settings, AuditLogService $audit): JsonResponse
    {
        $validated = $request->validate([
            'brand_name' => 'nullable|string|max:100',
            'logo_url' => 'nullable|string|max:500',
            'pb1_enabled' => 'nullable|boolean',
            'pb1_tax_rate' => 'nullable|numeric|min:0|max:50',
            'hpp_costing_method' => 'nullable|in:weighted_average,latest',
            'commission_gofood_pct' => 'nullable|numeric|min:0|max:50',
            'commission_grabfood_pct' => 'nullable|numeric|min:0|max:50',
            'commission_shopeefood_pct' => 'nullable|numeric|min:0|max:50',
            'qris_static_payload' => 'nullable|string|max:2000',
            'qris_expiry_minutes' => 'nullable|integer|min:1|max:120',
            'shift_required' => 'nullable|boolean',
            'shift_diff_tolerance' => 'nullable|numeric|min:0|max:1000000',
            'default_order_channel' => 'nullable|in:takeaway,dine_in',
            'max_cashier_discount_percent' => 'nullable|numeric|min:0|max:100',
            'import_default_deduct_stock' => 'nullable|boolean',
            'kds_warning_minutes' => 'nullable|integer|min:1|max:120',
            'kds_overdue_minutes' => 'nullable|integer|min:1|max:120',
            'kds_refresh_seconds' => 'nullable|integer|min:3|max:60',
            'kds_sound_enabled' => 'nullable|boolean',
            'kds_show_waiting_payment' => 'nullable|boolean',
            'receipt_show_logo' => 'nullable|boolean',
            'receipt_show_notes' => 'nullable|boolean',
            'receipt_show_social' => 'nullable|boolean',
            'receipt_show_cashier' => 'nullable|boolean',
            'receipt_paper_width' => 'nullable|in:58mm,80mm',
            'receipt_copies' => 'nullable|integer|min:1|max:3',
            'receipt_auto_print' => 'nullable|boolean',
            'scope' => 'nullable|in:global,branch',
        ]);

        $user = $request->user();
        $scope = $validated['scope'] ?? ($user->isSuperOwner() ? 'global' : 'branch');
        $branchId = $scope === 'branch' ? $this->resolveBranchId($request) : null;

        if ($scope === 'global' && !$user->isSuperOwner()) {
            return $this->fail('Hanya super_owner yang dapat mengubah pengaturan global.', 403);
        }

        if ($scope === 'branch' && $branchId === null) {
            return $this->fail('Pilih cabang spesifik untuk menyimpan pengaturan tingkat cabang.', 422);
        }

        // Validate QRIS static payload strictly if non-empty
        if (array_key_exists('qris_static_payload', $validated) && trim((string) $validated['qris_static_payload']) !== '') {
            $check = QrisService::validateStaticPayload((string) $validated['qris_static_payload']);
            if (!$check['valid']) {
                return $this->fail($check['error'] ?? 'Payload QRIS tidak valid.', 422, [
                    'qris_static_payload' => [$check['error'] ?? 'Payload QRIS tidak valid.'],
                ]);
            }
            $validated['qris_static_payload'] = trim((string) $validated['qris_static_payload']);
        }

        // Sanity check: warning minutes should not exceed overdue minutes
        $warn = array_key_exists('kds_warning_minutes', $validated) ? (int) $validated['kds_warning_minutes'] : null;
        $overdue = array_key_exists('kds_overdue_minutes', $validated) ? (int) $validated['kds_overdue_minutes'] : null;
        if ($warn !== null && $overdue !== null && $warn >= $overdue) {
            return $this->fail('Batas kuning KDS harus lebih kecil dari batas prioritas merah.', 422);
        }

        $defs = SettingService::definitions();
        $updatedKeys = [];

        foreach ($defs as $key => $meta) {
            if (array_key_exists($key, $validated) && $validated[$key] !== null) {
                $settings->set($key, $validated[$key], $meta['type'], $branchId);
                $updatedKeys[] = $key;
            }
        }

        if (!empty($updatedKeys)) {
            $audit->log('settings.updated', null, null, [
                'scope' => $scope,
                'branch_id' => $branchId,
                'keys' => $updatedKeys,
            ], $branchId, (int) $user->id);
        }

        return $this->settings($request, $settings);
    }

    public function uploadLogo(Request $request, SettingService $settings, AuditLogService $audit): JsonResponse
    {
        $request->validate([
            'logo' => 'required|image|mimes:png,jpg,jpeg,webp|max:2048',
            'scope' => 'nullable|in:global,branch',
        ]);

        $user = $request->user();
        $scope = $request->input('scope', $user->isSuperOwner() ? 'global' : 'branch');
        $branchId = $scope === 'branch' ? $this->resolveBranchId($request) : null;

        if ($scope === 'global' && !$user->isSuperOwner()) {
            return $this->fail('Hanya super_owner yang dapat mengubah logo global.', 403);
        }

        if ($scope === 'branch' && $branchId === null) {
            return $this->fail('Pilih cabang spesifik terlebih dahulu.', 422);
        }

        $storedPath = MediaStorage::store($request->file('logo'), 'settings');
        $url = MediaStorage::url($storedPath);
        $settings->set('logo_url', $url, 'string', $branchId, 'URL logo terpusat untuk aplikasi & struk thermal');

        $audit->log('settings.logo_updated', null, null, [
            'scope' => $scope,
            'logo_url' => $url,
        ], $branchId, (int) $user->id);

        return $this->ok(['logo_url' => $url], 'Logo berhasil diunggah.');
    }

    public function validateQris(Request $request): JsonResponse
    {
        $validated = $request->validate([
            'payload' => 'required|string|max:2000',
        ]);

        $result = QrisService::validateStaticPayload($validated['payload']);
        if (!$result['valid']) {
            return $this->fail($result['error'] ?? 'Payload QRIS tidak valid.', 422);
        }

        return $this->ok($result, 'Payload QRIS valid.');
    }

    public function updateBranchReceipt(Request $request, AuditLogService $audit): JsonResponse
    {
        $branchId = $this->resolveBranchId($request);
        if (!$branchId) {
            return $this->fail('Pilih cabang spesifik untuk mengatur identitas struk.', 422);
        }

        $branch = Branch::findOrFail($branchId);
        $validated = $request->validate([
            'address' => 'nullable|string|max:255',
            'city' => 'nullable|string|max:100',
            'phone' => 'nullable|string|max:40',
            'receipt_header' => 'nullable|string|max:100',
            'receipt_footer' => 'nullable|string|max:200',
            'receipt_instagram' => 'nullable|string|max:60',
            'receipt_tiktok' => 'nullable|string|max:60',
        ]);

        $old = $branch->only(array_keys($validated));
        $branch->update($validated);

        $audit->log('branch.receipt_updated', $branch, $old, $validated, $branchId, (int) $request->user()->id);

        return $this->ok(
            $branch->refresh()->only(['id', 'name', 'code', 'address', 'city', 'phone', 'receipt_header', 'receipt_footer', 'receipt_instagram', 'receipt_tiktok']),
            'Identitas struk cabang berhasil disimpan.'
        );
    }

    public function changePassword(Request $request, AuditLogService $audit): JsonResponse
    {
        $validated = $request->validate([
            'current_password' => 'required|string',
            'password' => 'required|string|min:8|confirmed',
        ]);

        $user = $request->user();
        if (!Hash::check($validated['current_password'], $user->password)) {
            return $this->fail('Password saat ini tidak sesuai.', 422, [
                'current_password' => ['Password saat ini tidak sesuai.'],
            ]);
        }

        $user->update(['password' => Hash::make($validated['password'])]);

        // Revoke all other device tokens while preserving the active session token
        $currentTokenId = $user->currentAccessToken()?->id;
        if ($currentTokenId) {
            $user->tokens()->where('id', '!=', $currentTokenId)->delete();
        }

        $audit->log('auth.password_changed', $user, null, [
            'user_id' => $user->id,
        ], $user->branch_id, (int) $user->id);

        return $this->ok(null, 'Password berhasil diperbarui.');
    }
}
