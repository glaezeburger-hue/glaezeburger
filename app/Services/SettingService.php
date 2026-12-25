<?php

namespace App\Services;

use App\Models\Setting;
use Illuminate\Support\Facades\Crypt;
use Illuminate\Support\Facades\Schema;

class SettingService
{
    /**
     * Canonical schema of all supported application settings (single source of truth).
     *
     * @return array<string, array{type: string, default: mixed}>
     */
    public static function definitions(): array
    {
        return [
            // Brand & Tax
            'brand_name' => ['type' => 'string', 'default' => 'GLÆZE Burger'],
            'logo_url' => ['type' => 'string', 'default' => '/images/glaeze-logo.png'],
            'pb1_enabled' => ['type' => 'boolean', 'default' => true],
            'pb1_tax_rate' => ['type' => 'number', 'default' => 10.0],
            'hpp_costing_method' => ['type' => 'string', 'default' => 'weighted_average'],

            // Channel Default Commission (%)
            'commission_gofood_pct' => ['type' => 'number', 'default' => 20.0],
            'commission_grabfood_pct' => ['type' => 'number', 'default' => 20.0],
            'commission_shopeefood_pct' => ['type' => 'number', 'default' => 20.0],

            // QRIS Payment
            'qris_static_payload' => ['type' => 'string', 'default' => ''],
            'qris_expiry_minutes' => ['type' => 'integer', 'default' => 15],

            // POS & Shift Rules
            'shift_required' => ['type' => 'boolean', 'default' => true],
            'shift_diff_tolerance' => ['type' => 'number', 'default' => 0.0],
            'default_order_channel' => ['type' => 'string', 'default' => 'takeaway'],
            'max_cashier_discount_percent' => ['type' => 'number', 'default' => 100.0],
            'import_default_deduct_stock' => ['type' => 'boolean', 'default' => false],

            // KDS (Kitchen Display)
            'kds_warning_minutes' => ['type' => 'integer', 'default' => 5],
            'kds_overdue_minutes' => ['type' => 'integer', 'default' => 10],
            'kds_refresh_seconds' => ['type' => 'integer', 'default' => 5],
            'kds_sound_enabled' => ['type' => 'boolean', 'default' => true],
            'kds_show_waiting_payment' => ['type' => 'boolean', 'default' => true],

            // Thermal Receipt & Print Defaults
            'receipt_show_logo' => ['type' => 'boolean', 'default' => true],
            'receipt_show_notes' => ['type' => 'boolean', 'default' => true],
            'receipt_show_social' => ['type' => 'boolean', 'default' => true],
            'receipt_show_cashier' => ['type' => 'boolean', 'default' => true],
            'receipt_paper_width' => ['type' => 'string', 'default' => '58mm'],
            'receipt_copies' => ['type' => 'integer', 'default' => 1],
            'receipt_auto_print' => ['type' => 'boolean', 'default' => false],
        ];
    }

    /**
     * Resolve all canonical settings for a branch (falling back to global, then defaults).
     *
     * @return array<string, mixed>
     */
    public function getAll(?int $branchId = null): array
    {
        $defs = self::definitions();
        $result = [];
        foreach ($defs as $key => $meta) {
            $result[$key] = $this->get($key, $meta['default'], $branchId);
        }

        return $result;
    }

    /**
     * List which setting keys have explicit branch-level overrides.
     *
     * @return string[]
     */
    public function branchOverrideKeys(?int $branchId): array
    {
        if ($branchId === null || !Schema::hasTable('settings')) {
            return [];
        }

        return Setting::where('scope_key', "branch:{$branchId}")
            ->pluck('key')
            ->values()
            ->all();
    }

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
