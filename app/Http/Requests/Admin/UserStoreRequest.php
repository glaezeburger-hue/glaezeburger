<?php

namespace App\Http\Requests\Admin;

use Illuminate\Foundation\Http\FormRequest;
use Illuminate\Validation\Rule;

class UserStoreRequest extends FormRequest
{
    public function authorize(): bool
    {
        $actor = $this->user();
        return $actor !== null && $actor->isOwner();
    }

    public function rules(): array
    {
        $actor = $this->user();
        $isSuperOwner = $actor && $actor->isSuperOwner();

        $allowedRoles = $isSuperOwner
            ? ['super_owner', 'owner', 'cashier']
            : ['owner', 'cashier'];

        $branchRules = ['required', 'exists:branches,id'];
        if (!$isSuperOwner) {
            $branchRules[] = Rule::in([(int) $actor->branch_id]);
        }

        return [
            'name' => ['required', 'string', 'max:255'],
            'email' => ['required', 'string', 'email', 'max:255', 'unique:users'],
            'password' => ['required', 'string', 'min:8'],
            'role' => ['required', Rule::in($allowedRoles)],
            'branch_id' => $branchRules,
        ];
    }

    public function messages(): array
    {
        return [
            'role.in' => 'Anda tidak memiliki izin untuk menetapkan role tersebut.',
            'branch_id.in' => 'Anda hanya dapat menambahkan akun untuk cabang Anda sendiri.',
        ];
    }
}
