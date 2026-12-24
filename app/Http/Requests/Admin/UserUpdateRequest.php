<?php

namespace App\Http\Requests\Admin;

use Illuminate\Foundation\Http\FormRequest;
use Illuminate\Validation\Rule;

class UserUpdateRequest extends FormRequest
{
    public function authorize(): bool
    {
        $actor = $this->user();
        $target = $this->route('user');

        return $actor !== null && $target !== null && $actor->can('update', $target);
    }

    public function rules(): array
    {
        $actor = $this->user();
        $target = $this->route('user');
        $userId = $target->id;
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
            'email' => ['required', 'string', 'email', 'max:255', Rule::unique('users')->ignore($userId)],
            'password' => ['sometimes', 'nullable', 'string', 'min:8'],
            'role' => ['required', Rule::in($allowedRoles)],
            'branch_id' => $branchRules,
            'status' => ['required', 'boolean'],
        ];
    }

    public function messages(): array
    {
        return [
            'role.in' => 'Anda tidak memiliki izin untuk menetapkan role tersebut.',
            'branch_id.in' => 'Anda hanya dapat memodifikasi akun untuk cabang Anda sendiri.',
        ];
    }
}
