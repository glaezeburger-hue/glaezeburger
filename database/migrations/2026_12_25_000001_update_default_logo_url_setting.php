<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        if (!Schema::hasTable('settings')) {
            return;
        }

        // Only replace the legacy placeholder default; preserve any custom uploaded R2 logo.
        DB::table('settings')
            ->where('scope_key', 'global')
            ->where('key', 'logo_url')
            ->whereIn('value', ['/images/icons/icon-192x192.png', ''])
            ->update([
                'value' => '/images/glaeze-logo.png',
                'updated_at' => now(),
            ]);

        // Ensure row exists if global logo_url was never seeded.
        $exists = DB::table('settings')
            ->where('scope_key', 'global')
            ->where('key', 'logo_url')
            ->exists();

        if (!$exists) {
            DB::table('settings')->insert([
                'branch_id' => null,
                'scope_key' => 'global',
                'key' => 'logo_url',
                'value' => '/images/glaeze-logo.png',
                'type' => 'string',
                'description' => 'URL logo terpusat untuk aplikasi & struk thermal',
                'created_at' => now(),
                'updated_at' => now(),
            ]);
        }
    }

    public function down(): void
    {
        if (!Schema::hasTable('settings')) {
            return;
        }

        DB::table('settings')
            ->where('scope_key', 'global')
            ->where('key', 'logo_url')
            ->where('value', '/images/glaeze-logo.png')
            ->update([
                'value' => '/images/icons/icon-192x192.png',
                'updated_at' => now(),
            ]);
    }
};
