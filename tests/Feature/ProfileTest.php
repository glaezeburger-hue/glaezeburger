<?php

namespace Tests\Feature;

use App\Models\User;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Tests\TestCase;

class ProfileTest extends TestCase
{
    use RefreshDatabase;

    public function test_legacy_breeze_profile_routes_are_not_exposed(): void
    {
        $user = User::factory()->create();

        // Account management is handled centrally via /users by owner / super_owner.
        $this->actingAs($user)->get('/profile')->assertStatus(404);
        $this->actingAs($user)->patch('/profile', ['name' => 'X', 'email' => 'x@example.com'])->assertStatus(404);
        $this->actingAs($user)->delete('/profile', ['password' => 'password'])->assertStatus(404);
    }

    public function test_last_active_super_owner_cannot_be_deleted_via_policy(): void
    {
        $superOwner = User::factory()->create([
            'role' => 'super_owner',
            'status' => true,
        ]);

        $this->assertFalse(\Illuminate\Support\Facades\Gate::forUser($superOwner)->allows('delete', $superOwner));
    }
}
