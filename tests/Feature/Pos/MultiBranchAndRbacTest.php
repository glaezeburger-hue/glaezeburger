<?php

namespace Tests\Feature\Pos;

use App\Http\Requests\Admin\UserStoreRequest;
use App\Models\Product;
use App\Models\RawMaterial;
use App\Models\Voucher;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\Gate;
use Illuminate\Support\Facades\Validator;
use Tests\Concerns\SeedsPosFixtures;
use Tests\TestCase;

class MultiBranchAndRbacTest extends TestCase
{
    use RefreshDatabase, SeedsPosFixtures;

    protected function setUp(): void
    {
        parent::setUp();
        $this->seedPosFixtures();
    }

    public function test_or_where_search_does_not_leak_across_branches(): void
    {
        $b1Only = Product::create([
            'branch_id' => $this->branch1->id,
            'category_id' => $this->catBurger->id,
            'name' => 'SPECIAL BRANCH ONE',
            'sku' => 'B-99',
            'cost_price' => 5000,
            'selling_price' => 30000,
            'stock' => 0,
            'is_recipe_based' => true,
            'is_active' => true,
        ]);

        $response = $this->actingAs($this->ownerB2)
            ->withSession(['current_branch_id' => $this->branch2->id])
            ->get('/legacy/products?search=B-99');

        $response->assertOk();
        $response->assertDontSee($b1Only->name);

        $rmResponse = $this->actingAs($this->ownerB2)
            ->withSession(['current_branch_id' => $this->branch2->id])
            ->get('/raw-materials?search=RW-01');

        $rmResponse->assertOk();
        $this->assertSame(1, RawMaterial::forBranch($this->branch2->id)->where('sku', 'RW-01')->count());
    }

    public function test_owner_cannot_create_or_modify_super_owner_or_other_branch_users(): void
    {
        $this->assertFalse(Gate::forUser($this->ownerB1)->allows('update', $this->superOwner));
        $this->assertFalse(Gate::forUser($this->ownerB1)->allows('delete', $this->superOwner));
        $this->assertFalse(Gate::forUser($this->ownerB1)->allows('update', $this->ownerB2));
        $this->assertFalse(Gate::forUser($this->ownerB1)->allows('delete', $this->ownerB2));
        $this->assertTrue(Gate::forUser($this->superOwner)->allows('update', $this->ownerB2));

        $req = new UserStoreRequest();
        $req->setUserResolver(fn () => $this->ownerB1);

        $vRole = Validator::make([
            'name' => 'Evil', 'email' => 'evil@glaeze.test', 'password' => 'password123',
            'role' => 'super_owner', 'branch_id' => $this->branch1->id,
        ], $req->rules());
        $this->assertTrue($vRole->fails());
        $this->assertTrue($vRole->errors()->has('role'));

        $vBranch = Validator::make([
            'name' => 'Cross', 'email' => 'cross@glaeze.test', 'password' => 'password123',
            'role' => 'cashier', 'branch_id' => $this->branch2->id,
        ], $req->rules());
        $this->assertTrue($vBranch->fails());
        $this->assertTrue($vBranch->errors()->has('branch_id'));
    }

    public function test_cashier_blocked_from_voucher_mutations_but_can_validate(): void
    {
        $voucher = Voucher::create([
            'code' => 'PROMO5K',
            'reward_type' => 'nominal',
            'reward_value' => 5000,
            'min_purchase' => 10000,
            'is_active' => true,
        ]);

        $this->actingAs($this->cashierB1)
            ->withSession(['current_branch_id' => $this->branch1->id])
            ->postJson('/vouchers', ['code' => 'HACK', 'reward_type' => 'nominal', 'reward_value' => 1000])
            ->assertStatus(403);

        $this->actingAs($this->cashierB1)
            ->withSession(['current_branch_id' => $this->branch1->id])
            ->putJson("/vouchers/{$voucher->id}", ['code' => 'HACK', 'reward_type' => 'nominal', 'reward_value' => 1000])
            ->assertStatus(403);

        $this->actingAs($this->cashierB1)
            ->withSession(['current_branch_id' => $this->branch1->id])
            ->deleteJson("/vouchers/{$voucher->id}")
            ->assertStatus(403);

        $this->actingAs($this->cashierB1)
            ->withSession(['current_branch_id' => $this->branch1->id])
            ->postJson('/pos/vouchers/apply', [
                'voucher_code' => 'PROMO5K',
                'cart_subtotal' => 25000,
                'cart_items' => [['id' => $this->burgerB1->id]],
            ])
            ->assertOk()
            ->assertJson(['success' => true, 'discount_amount' => 5000]);
    }

    public function test_raw_material_in_use_cannot_be_deleted(): void
    {
        $this->actingAs($this->ownerB1)
            ->withSession(['current_branch_id' => $this->branch1->id])
            ->deleteJson("/raw-materials/{$this->cheeseB1->id}")
            ->assertStatus(422)
            ->assertJson(['success' => false]);

        $this->assertNotSoftDeleted('raw_materials', ['id' => $this->cheeseB1->id]);
    }

    public function test_deactivated_user_rejected_and_sanctum_tokens_revoked(): void
    {
        $token = $this->cashierB1->createToken('tablet')->plainTextToken;
        $this->cashierB1->update(['status' => false]);

        $this->withHeader('Authorization', "Bearer {$token}")
            ->getJson('/api/v1/me')
            ->assertStatus(401)
            ->assertJson(['success' => false]);

        $this->assertSame(0, $this->cashierB1->tokens()->count());
    }
}
