<?php

namespace Tests\Feature\Api\V1;

use App\Services\CheckoutService;
use App\Services\QrisService;
use App\Services\ReceiptService;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Tests\Concerns\SeedsPosFixtures;
use Tests\TestCase;

class ApiV1ContractTest extends TestCase
{
    use RefreshDatabase, SeedsPosFixtures;

    protected function setUp(): void
    {
        parent::setUp();
        $this->seedPosFixtures();
    }

    public function test_sanctum_login_me_and_logout_lifecycle(): void
    {
        $login = $this->postJson('/api/v1/auth/login', [
            'email' => $this->ownerB1->email,
            'password' => 'password123',
            'device_name' => 'phpunit-tablet',
        ])->assertOk()->assertJson(['success' => true]);

        $token = $login->json('data.token');
        $this->assertStringContainsString('+07:00', $login->json('data.user.last_login_at'));

        $this->withHeader('Authorization', "Bearer {$token}")
            ->getJson('/api/v1/me')
            ->assertOk()
            ->assertJsonPath('data.active_branch_id', $this->branch1->id);

        $this->withHeader('Authorization', "Bearer {$token}")
            ->postJson('/api/v1/auth/logout')
            ->assertOk();

        // Reset auth guard cache to verify revoked token is rejected
        $this->app->make('auth')->forgetGuards();
        $this->withHeader('Authorization', "Bearer {$token}")
            ->getJson('/api/v1/me')
            ->assertStatus(401);
    }

    public function test_bootstrap_and_stock_support_etag_304_not_modified(): void
    {
        $token = $this->ownerB1->createToken('etag-test')->plainTextToken;
        $hdr = ['Authorization' => "Bearer {$token}"];

        $boot1 = $this->withHeaders($hdr)->getJson('/api/v1/pos/bootstrap')->assertOk();
        $etag = $boot1->headers->get('ETag');
        $this->assertNotEmpty($etag);
        $this->assertStringContainsString('+07:00', $boot1->json('data.sync_timestamp'));

        $this->withHeaders($hdr + ['If-None-Match' => $etag])
            ->getJson('/api/v1/pos/bootstrap')
            ->assertStatus(304);

        $stock1 = $this->withHeaders($hdr)->getJson('/api/v1/pos/stock')->assertOk();
        $stockEtag = $stock1->headers->get('ETag');

        $this->withHeaders($hdr + ['If-None-Match' => $stockEtag])
            ->getJson('/api/v1/pos/stock')
            ->assertStatus(304);
    }

    public function test_api_checkout_idempotency_client_timestamp_and_pagination(): void
    {
        $token = $this->ownerB1->createToken('co-test')->plainTextToken;
        $hdr = ['Authorization' => "Bearer {$token}"];

        $body = [
            'idempotency_key' => '550e8400-e29b-41d4-a716-446655440001',
            'client_created_at' => '2026-12-24T12:30:00+07:00',
            'payment_method' => 'Cash',
            'cash_received' => 30000,
            'customer_name' => 'Rani',
            'cart' => [[
                'id' => $this->burgerB1->id,
                'quantity' => 1,
                'variations' => [$this->spicyGroup->id => ['selected' => [$this->noSpicyOpt->id]]],
            ]],
        ];

        $first = $this->withHeaders($hdr)->postJson('/api/v1/pos/checkout', $body)
            ->assertStatus(201)
            ->assertJsonPath('meta.replayed', false)
            ->assertJsonPath('data.client_created_at', '2026-12-24T12:30:00+07:00');
        $this->assertStringContainsString('+07:00', $first->json('data.synced_at'));

        // Replay -> 200
        $this->withHeaders($hdr)->postJson('/api/v1/pos/checkout', $body)
            ->assertOk()
            ->assertJsonPath('meta.replayed', true)
            ->assertJsonPath('data.id', $first->json('data.id'));

        // Conflict -> 409
        $conflict = $body;
        $conflict['customer_name'] = 'Berbeda';
        $this->withHeaders($hdr)->postJson('/api/v1/pos/checkout', $conflict)
            ->assertStatus(409)
            ->assertJson(['success' => false]);

        // Pagination meta
        $this->withHeaders($hdr)->getJson('/api/v1/transactions?per_page=5&page=1')
            ->assertOk()
            ->assertJsonStructure(['success', 'message', 'data', 'meta' => ['current_page', 'last_page', 'per_page', 'total', 'from', 'to'], 'errors']);

        // Shift active endpoint
        $this->withHeaders($hdr)->getJson('/api/v1/shifts/active')
            ->assertOk()
            ->assertJsonPath('data.status', 'open');
    }

    public function test_receipt_service_and_qris_service_use_db_values(): void
    {
        $tx = app(CheckoutService::class)->checkout([
            'payment_method' => 'QRIS',
            'apply_tax' => true,
            'cart' => [[
                'id' => $this->burgerB1->id,
                'quantity' => 1,
                'variations' => [$this->spicyGroup->id => ['selected' => [$this->noSpicyOpt->id]]],
            ]],
        ], $this->branch1->id, $this->ownerB1->id)['transaction'];

        $receipt = app(ReceiptService::class)->buildPayload($tx);
        $this->assertSame(10.0, $receipt['tax_rate']);
        $this->assertSame(2500.0, $receipt['tax_amount']);
        $this->assertArrayHasKey('cash_received', $receipt);
        $this->assertArrayHasKey('change_amount', $receipt);
        $this->assertNotEmpty($receipt['logo_url']);

        // Set valid test static QRIS payload (EMVCo with valid CRC)
        $base = '00020101021126610014COM.GO-JEK.WWW01189360091436238863780210G6238863780303UMI51440014ID.CO.QRIS.WWW0215ID10264884866180303UMI5204581253033605802ID5913GLAEZE BURGER6006BEKASI6105175306304';
        config(['services.qris.static_payload' => $base . QrisService::calculateCrc16($base)]);

        $charge = app(QrisService::class)->createCharge($tx);
        $this->assertSame(27500.0, $charge['amount']);
        $this->assertSame(
            QrisService::calculateCrc16(substr($charge['qris_string'], 0, -4)),
            substr($charge['qris_string'], -4)
        );
        $this->assertNotNull($tx->fresh()->payment_expires_at);
    }

    public function test_api_returns_clean_json_errors_and_strict_cors(): void
    {
        $this->assertNotContains('*', config('cors.allowed_origins'));

        $this->getJson('/api/v1/me')->assertStatus(401)->assertJson(['success' => false]);
        $this->getJson('/api/v1/nonexistent-route')->assertStatus(404)->assertJson(['success' => false]);

        $token = $this->cashierB1->createToken('rbac')->plainTextToken;
        $this->withHeader('Authorization', "Bearer {$token}")
            ->getJson('/api/v1/dashboard/summary')
            ->assertStatus(403)
            ->assertJson(['success' => false]);

        $this->withHeader('Authorization', "Bearer {$token}")
            ->postJson('/api/v1/pos/checkout', ['payment_method' => 'INVALID'])
            ->assertStatus(422)
            ->assertJson(['success' => false]);
    }
}
