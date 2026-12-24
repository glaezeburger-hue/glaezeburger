<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        if (!Schema::hasTable('settings')) {
            Schema::create('settings', function (Blueprint $table) {
                $table->id();
                $table->unsignedBigInteger('branch_id')->nullable();
                $table->string('scope_key', 40)->default('global');
                $table->string('key', 100);
                $table->text('value')->nullable();
                $table->string('type', 20)->default('string');
                $table->string('description', 255)->nullable();
                $table->timestamps();

                $table->foreign('branch_id')
                    ->references('id')->on('branches')->cascadeOnDelete();
                $table->unique(['scope_key', 'key'], 'settings_scope_key_unique');
                $table->index('branch_id');
            });
        }

        // Seed idempotent default global settings
        $now = now();
        $defaults = [
            [
                'key' => 'brand_name',
                'value' => 'GLÆZE Burger',
                'type' => 'string',
                'description' => 'Nama brand utama aplikasi & struk',
            ],
            [
                'key' => 'pb1_tax_rate',
                'value' => '10',
                'type' => 'number',
                'description' => 'Tarif pajak restoran PB1 default (%)',
            ],
            [
                'key' => 'hpp_costing_method',
                'value' => 'weighted_average',
                'type' => 'string',
                'description' => 'Metode perhitungan HPP saat restock: weighted_average atau latest',
            ],
            [
                'key' => 'logo_url',
                'value' => '/images/icons/icon-192x192.png',
                'type' => 'string',
                'description' => 'URL logo terpusat untuk aplikasi & struk thermal',
            ],
            [
                'key' => 'kds_overdue_minutes',
                'value' => '10',
                'type' => 'number',
                'description' => 'Batas menit pesanan dianggap prioritas/terlambat di KDS',
            ],
            [
                'key' => 'qris_expiry_minutes',
                'value' => '15',
                'type' => 'number',
                'description' => 'Masa berlaku pembayaran QRIS sebelum dianggap kadaluarsa (menit)',
            ],
        ];

        foreach ($defaults as $setting) {
            DB::table('settings')->updateOrInsert(
                ['scope_key' => 'global', 'key' => $setting['key']],
                [
                    'branch_id' => null,
                    'value' => $setting['value'],
                    'type' => $setting['type'],
                    'description' => $setting['description'],
                    'created_at' => $now,
                    'updated_at' => $now,
                ]
            );
        }
    }

    public function down(): void
    {
        Schema::dropIfExists('settings');
    }
};
