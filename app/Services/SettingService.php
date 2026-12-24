<?php

namespace App\Services;

use App\Models\Setting;
use Illuminate\Support\Facades\Crypt;
use Illuminate\Support\Facades\Schema;

class SettingService
{
    /**
     * Get setting value for a branch (falls back to global setting, then $default).
     */
    public function get(string $key, mixed $default = null, ?int $branchId = null): mixed
    {
        if (!Schema::hasTable('settings')) {
            return $default;
        }

        if ($branchId !== null) {
            $branchSetting = Setting::where('scope_key', "branch:{$branchId}")
                ->where('key', $key)
                ->first();
            if ($branchSetting) {
                return $this->castValue($branchSetting->value, $branchSetting->type);
            }
        }

        $global = Setting::where('scope_key', 'global')
            ->where('key', $key)
            ->first();

        if (!$global) {
            return $default;
        }

        return $this->castValue($global->value, $global->type);
    }

    public function set(string $key, mixed $value, string $type = 'string', ?int $branchId = null, ?string $description = null): Setting
    {
        $scopeKey = $branchId !== null ? "branch:{$branchId}" : 'global';
        $stored = $value;

        if ($type === 'encrypted' && $value !== null && $value !== '') {
            $stored = Crypt::encryptString((string) $value);
        } elseif ($type === 'json') {
            $stored = json_encode($value);
        } elseif ($type === 'boolean') {
            $stored = $value ? '1' : '0';
        } elseif ($value !== null) {
            $stored = (string) $value;
        }

        return Setting::updateOrCreate(
            ['scope_key' => $scopeKey, 'key' => $key],
            [
                'branch_id' => $branchId,
                'value' => $stored,
                'type' => $type,
                'description' => $description,
            ]
        );
    }

    private function castValue(?string $value, string $type): mixed
    {
        if ($value === null) {
            return null;
        }

        return match ($type) {
            'number', 'float' => (float) $value,
            'int', 'integer' => (int) $value,
            'boolean', 'bool' => filter_var($value, FILTER_VALIDATE_BOOLEAN),
            'json' => json_decode($value, true),
            'encrypted' => $value !== '' ? Crypt::decryptString($value) : null,
            default => $value,
        };
    }
}
