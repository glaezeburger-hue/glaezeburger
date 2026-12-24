<?php

namespace App\Policies;

use App\Models\User;
use App\Models\Voucher;

class VoucherPolicy
{
    public function viewAny(User $actor): bool
    {
        return in_array($actor->role, ['super_owner', 'owner', 'cashier', 'kitchen'], true);
    }

    public function view(User $actor, Voucher $voucher): bool
    {
        return $this->viewAny($actor);
    }

    public function apply(User $actor): bool
    {
        return $this->viewAny($actor);
    }

    public function create(User $actor): bool
    {
        return $actor->isOwner();
    }

    public function update(User $actor, Voucher $voucher): bool
    {
        return $actor->isOwner();
    }

    public function delete(User $actor, Voucher $voucher): bool
    {
        return $actor->isOwner();
    }
}
