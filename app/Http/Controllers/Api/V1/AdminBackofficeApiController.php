<?php

namespace App\Http\Controllers\Api\V1;

use App\Http\Middleware\SetBranchContext;
use App\Http\Requests\Admin\UserStoreRequest;
use App\Http\Requests\Admin\UserUpdateRequest;
use App\Http\Resources\Api\V1\UserResource;
use App\Models\Branch;
use App\Models\User;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Hash;

class AdminBackofficeApiController extends ApiController
{
    // ==========================================
    // USERS MANAGEMENT (owner / super_owner)
    // ==========================================

    public function users(Request $request): JsonResponse
    {
        $this->authorize('viewAny', User::class);

        $actor = $request->user();
        $query = User::with('branch');

        if (!$actor->isSuperOwner()) {
            $query->where('branch_id', $actor->branch_id)
                ->where('role', '!=', 'super_owner');
        } elseif ($request->filled('branch_id') && $request->branch_id !== 'all') {
            $query->where('branch_id', (int) $request->branch_id);
        }

        if ($request->filled('role')) {
            $query->where('role', $request->role);
        }

        if ($request->has('status') && $request->status !== '') {
            $query->where('status', filter_var($request->status, FILTER_VALIDATE_BOOLEAN));
        }

        if ($request->filled('search')) {
            $search = (string) $request->search;
            $query->where(function ($q) use ($search) {
                $q->where('name', 'like', '%' . $search . '%')
                    ->orWhere('email', 'like', '%' . $search . '%');
            });
        }

        return $this->paginated(
            $query->orderBy('name')->paginate($this->perPage($request)),
            UserResource::class
        );
    }

    public function storeUser(UserStoreRequest $request): JsonResponse
    {
        $this->authorize('create', User::class);

        $validated = $request->validated();
        $validated['password'] = Hash::make($validated['password']);
        $validated['status'] = true;

        $user = User::create($validated)->load('branch');

        return $this->ok(
            (new UserResource($user))->resolve(),
            'Akun pengguna berhasil ditambahkan.',
            null,
            201
        );
    }

    public function updateUser(UserUpdateRequest $request, User $user): JsonResponse
    {
        $this->authorize('update', $user);

        $validated = $request->validated();

        if ($request->filled('password')) {
            $validated['password'] = Hash::make($request->password);
        } else {
            unset($validated['password']);
        }

        $user->update($validated);

        if (!$user->status) {
            $user->tokens()->delete();
        }

        return $this->ok(
            (new UserResource($user->fresh('branch')))->resolve(),
            'Data pengguna berhasil diperbarui.'
        );
    }

    public function destroyUser(Request $request, User $user): JsonResponse
    {
        if ((int) $request->user()->id === (int) $user->id) {
            return $this->fail('Anda tidak dapat menghapus akun Anda sendiri.', 422);
        }

        $this->authorize('delete', $user);

        $user->tokens()->delete();
        $user->delete();

        return $this->ok(null, 'Akun pengguna berhasil dinonaktifkan.');
    }

    // ==========================================
    // BRANCH MANAGEMENT (super_owner only)
    // ==========================================

    public function branches(): JsonResponse
    {
        $branches = Branch::withCount(['users', 'transactions'])
            ->orderBy('name')
            ->get()
            ->map(fn (Branch $b) => [
                'id' => (int) $b->id,
                'name' => $b->name,
                'code' => $b->code,
                'address' => $b->address,
                'city' => $b->city,
                'phone' => $b->phone,
                'receipt_header' => $b->receipt_header,
                'receipt_footer' => $b->receipt_footer,
                'receipt_instagram' => $b->receipt_instagram,
                'receipt_tiktok' => $b->receipt_tiktok,
                'is_active' => (bool) $b->is_active,
                'users_count' => (int) $b->users_count,
                'transactions_count' => (int) $b->transactions_count,
                'updated_at' => $b->updated_at?->copy()->setTimezone('Asia/Jakarta')->toIso8601String(),
            ])
            ->values();

        return $this->ok($branches);
    }

    public function storeBranch(Request $request): JsonResponse
    {
        $validated = $request->validate([
            'name' => 'required|string|max:255',
            'code' => 'required|string|max:10|unique:branches,code|alpha_num',
            'address' => 'nullable|string|max:500',
            'city' => 'nullable|string|max:255',
            'phone' => 'nullable|string|max:20',
            'receipt_header' => 'nullable|string|max:255',
            'receipt_footer' => 'nullable|string|max:255',
            'receipt_instagram' => 'nullable|string|max:255',
            'receipt_tiktok' => 'nullable|string|max:255',
        ]);

        $validated['code'] = strtoupper($validated['code']);
        $validated['is_active'] = true;

        $branch = Branch::create($validated);
        $branch->loadCount(['users', 'transactions']);

        return $this->ok([
            'id' => (int) $branch->id,
            'name' => $branch->name,
            'code' => $branch->code,
            'address' => $branch->address,
            'city' => $branch->city,
            'phone' => $branch->phone,
            'receipt_header' => $branch->receipt_header,
            'receipt_footer' => $branch->receipt_footer,
            'receipt_instagram' => $branch->receipt_instagram,
            'receipt_tiktok' => $branch->receipt_tiktok,
            'is_active' => (bool) $branch->is_active,
            'users_count' => (int) $branch->users_count,
            'transactions_count' => (int) $branch->transactions_count,
        ], 'Cabang baru berhasil ditambahkan.', null, 201);
    }

    public function updateBranch(Request $request, Branch $branch): JsonResponse
    {
        $validated = $request->validate([
            'name' => 'required|string|max:255',
            'code' => 'required|string|max:10|alpha_num|unique:branches,code,' . $branch->id,
            'address' => 'nullable|string|max:500',
            'city' => 'nullable|string|max:255',
            'phone' => 'nullable|string|max:20',
            'receipt_header' => 'nullable|string|max:255',
            'receipt_footer' => 'nullable|string|max:255',
            'receipt_instagram' => 'nullable|string|max:255',
            'receipt_tiktok' => 'nullable|string|max:255',
        ]);

        $validated['code'] = strtoupper($validated['code']);
        $branch->update($validated);
        SetBranchContext::flushBranchCache($branch->id);

        $branch->loadCount(['users', 'transactions']);

        return $this->ok([
            'id' => (int) $branch->id,
            'name' => $branch->name,
            'code' => $branch->code,
            'address' => $branch->address,
            'city' => $branch->city,
            'phone' => $branch->phone,
            'receipt_header' => $branch->receipt_header,
            'receipt_footer' => $branch->receipt_footer,
            'receipt_instagram' => $branch->receipt_instagram,
            'receipt_tiktok' => $branch->receipt_tiktok,
            'is_active' => (bool) $branch->is_active,
            'users_count' => (int) $branch->users_count,
            'transactions_count' => (int) $branch->transactions_count,
        ], 'Data cabang berhasil diperbarui.');
    }

    public function toggleBranch(Branch $branch): JsonResponse
    {
        if ($branch->is_active && Branch::where('is_active', true)->count() <= 1) {
            return $this->fail('Tidak bisa menonaktifkan satu-satunya cabang aktif.', 422);
        }

        $branch->update(['is_active' => !$branch->is_active]);
        SetBranchContext::flushBranchCache($branch->id);

        $status = $branch->is_active ? 'diaktifkan' : 'dinonaktifkan';

        return $this->ok([
            'id' => (int) $branch->id,
            'is_active' => (bool) $branch->is_active,
        ], "Cabang {$branch->name} berhasil {$status}.");
    }

    public function destroyBranch(Branch $branch): JsonResponse
    {
        if ($branch->transactions()->count() > 0) {
            return $this->fail('Cabang ini memiliki data transaksi. Gunakan fitur nonaktifkan sebagai gantinya.', 422);
        }

        $branchId = $branch->id;
        $branch->delete();
        SetBranchContext::flushBranchCache($branchId);

        return $this->ok(null, 'Cabang berhasil dihapus.');
    }
}
