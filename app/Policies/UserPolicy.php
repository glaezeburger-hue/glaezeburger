<?php

namespace App\Policies;

use App\Models\CashRegister;
use App\Models\User;

class UserPolicy
{
    public function viewAny(User $actor): bool
    {
        return $actor->isOwner();
    }

    public function create(User $actor): bool
    {
        return $actor->isOwner();
    }

    public function view(User $actor, User $target): bool
    {
        if ($actor->isSuperOwner()) {
            return true;
        }

        return $actor->role === 'owner'
            && !$target->isSuperOwner()
            && (int) $target->branch_id === (int) $actor->branch_id;
    }

    public function update(User $actor, User $target): bool
    {
        if ($actor->isSuperOwner()) {
            return true;
        }

        return $actor->role === 'owner'
            && !$target->isSuperOwner()
            && (int) $target->branch_id === (int) $actor->branch_id;
    }

    public function delete(User $actor, User $target): bool
    {
        // Prevent self-deletion via user management
        if ((int) $actor->id === (int) $target->id) {
            return false;
        }

        // Cannot delete a user with an active open shift
        $hasOpenShift = CashRegister::withoutGlobalScopes()
            ->where('user_id', $target->id)
            ->where('status', 'open')
            ->exists();

        if ($hasOpenShift) {
            return false;
        }

        if ($actor->isSuperOwner()) {
            // Prevent removing the last active super_owner
            if ($target->isSuperOwner()) {
                $activeSuperOwners = User::where('role', 'super_owner')
                    ->where('status', true)
                    ->count();
                if ($activeSuperOwners <= 1) {
                    return false;
                }
            }
            return true;
        }

        return $actor->role === 'owner'
            && !$target->isSuperOwner()
            && (int) $target->branch_id === (int) $actor->branch_id;
    }
}
