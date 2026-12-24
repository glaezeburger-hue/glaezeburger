<?php

namespace Database\Factories;

use App\Models\Branch;
use Illuminate\Database\Eloquent\Factories\Factory;
use Illuminate\Support\Facades\Hash;
use Illuminate\Support\Str;

class UserFactory extends Factory
{
    protected static ?string $password;

    public function definition(): array
    {
        $branchId = Branch::query()->orderBy('id')->value('id');
        if (!$branchId) {
            $branchId = Branch::create([
                'name' => 'Centra Niaga Square',
                'code' => 'CNS',
                'city' => 'Cikarang Utara, Kab Bekasi',
                'receipt_header' => 'Street Smash Burger',
                'receipt_footer' => 'Follow & Tag Us',
                'receipt_instagram' => '@glaezeburger',
                'receipt_tiktok' => '@glaezeburger',
                'is_active' => true,
            ])->id;
        }

        return [
            'name' => fake()->name(),
            'email' => fake()->unique()->safeEmail(),
            'email_verified_at' => now(),
            'password' => static::$password ??= Hash::make('password'),
            'role' => 'owner',
            'status' => true,
            'branch_id' => $branchId,
            'remember_token' => Str::random(10),
        ];
    }

    public function unverified(): static
    {
        return $this->state(fn (array $attributes) => [
            'email_verified_at' => null,
        ]);
    }
}
