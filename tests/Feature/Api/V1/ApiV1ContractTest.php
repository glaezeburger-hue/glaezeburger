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

    public function test_settings_are_genuinely_enforced_across_pos_kds_shift_qris_and_auth(): void
    {
        $ownerToken = $this->ownerB1->createToken('settings-owner')->plainTextToken;
        $ownerHdr = ['Authorization' => "Bearer {$ownerToken}", 'X-Branch-Id' => (string) $this->branch1->id];

        $cashierToken = $this->cashierB1->createToken('settings-cashier')->plainTextToken;
        $cashierHdr = ['Authorization' => "Bearer {$cashierToken}", 'X-Branch-Id' => (string) $this->branch1->id];

        // 1. Validate QRIS endpoint
        $base = '00020101021126610014COM.GO-JEK.WWW01189360091436238863780210G6238863780303UMI51440014ID.CO.QRIS.WWW0215ID10264884866180303UMI5204581253033605802ID5913GLAEZE BURGER6006BEKASI6105175306304';
        $validQris = $base . QrisService::calculateCrc16($base);

        $this->withHeaders($ownerHdr)
            ->postJson('/api/v1/settings/validate-qris', ['payload' => $validQris])
            ->assertOk()
            ->assertJsonPath('data.merchant_name', 'GLAEZE BURGER')
            ->assertJsonPath('data.merchant_city', 'BEKASI');

        // 2. Update branch-scoped settings
        $this->withHeaders($ownerHdr)
            ->putJson('/api/v1/settings', [
                'scope' => 'branch',
                'pb1_enabled' => false,
                'max_cashier_discount_percent' => 10,
                'commission_gofood_pct' => 20,
                'kds_show_waiting_payment' => false,
                'shift_diff_tolerance' => 5000,
                'receipt_show_cashier' => false,
                'receipt_copies' => 2,
                'qris_static_payload' => $validQris,
            ])
            ->assertOk()
            ->assertJsonPath('data.pb1_enabled', false)
            ->assertJsonPath('data.kds_show_waiting_payment', false);

        // 3. Branch receipt update
        $this->withHeaders($ownerHdr)
            ->putJson('/api/v1/settings/branch-receipt', [
                'receipt_header' => 'Fresh Smash Daily',
                'receipt_footer' => 'Sampai jumpa lagi!',
                'phone' => '08123456789',
            ])
            ->assertOk()
            ->assertJsonPath('data.receipt_header', 'Fresh Smash Daily');

        // 4. Cashier blocked from >10% manual discount (reset guard cache when switching tokens in same test)
        $this->app->make('auth')->forgetGuards();
        $this->withHeaders($cashierHdr)
            ->postJson('/api/v1/pos/checkout', [
                'payment_method' => 'Cash',
                'discount_type' => 'percentage',
                'discount_value' => 25,
                'cart' => [[
                    'id' => $this->burgerB1->id,
                    'quantity' => 1,
                    'variations' => [$this->spicyGroup->id => ['selected' => [$this->noSpicyOpt->id]]],
                ]],
            ])
            ->assertStatus(422);

        // 5. pb1_enabled = false forces 0 tax even if apply_tax = true & GoFood commission auto-calculated
        $this->app->make('auth')->forgetGuards();
        $co = $this->withHeaders($ownerHdr)
            ->postJson('/api/v1/pos/checkout', [
                'payment_method' => 'QRIS',
                'order_channel' => 'gofood',
                'apply_tax' => true,
                'cart' => [[
                    'id' => $this->burgerB1->id,
                    'quantity' => 1,
                    'variations' => [$this->spicyGroup->id => ['selected' => [$this->noSpicyOpt->id]]],
                ]],
            ])
            ->assertStatus(201)
            ->assertJsonPath('data.tax_amount', 0)
            ->assertJsonPath('data.platform_commission_amount', 5000);

        // 6. kds_show_waiting_payment = false hides Pending QRIS order
        $this->withHeaders($ownerHdr)
            ->getJson('/api/v1/kds/orders')
            ->assertOk()
            ->assertJsonCount(0, 'data');

        // 7. Receipt payload includes receipt_options & branch receipt updates
        $this->withHeaders($ownerHdr)
            ->getJson('/api/v1/transactions/' . $co->json('data.id') . '/receipt-data')
            ->assertOk()
            ->assertJsonPath('data.receipt_options.show_cashier', false)
            ->assertJsonPath('data.receipt_options.copies', 2)
            ->assertJsonPath('data.branch.receipt_header', 'Fresh Smash Daily');

        // 8. shift_diff_tolerance allows closing shift within Rp 5.000 without notes
        $this->withHeaders($ownerHdr)
            ->postJson('/api/v1/shifts/close', ['closing_balance' => 97000])
            ->assertOk()
            ->assertJsonPath('data.difference', -3000);

        // 9. shift_required = false allows checkout with NO active shift
        $this->withHeaders($ownerHdr)
            ->putJson('/api/v1/settings', ['scope' => 'branch', 'shift_required' => false])
            ->assertOk();

        $this->withHeaders($ownerHdr)
            ->postJson('/api/v1/pos/checkout', [
                'payment_method' => 'Cash',
                'cart' => [[
                    'id' => $this->burgerB1->id,
                    'quantity' => 1,
                    'variations' => [$this->spicyGroup->id => ['selected' => [$this->noSpicyOpt->id]]],
                ]],
            ])
            ->assertStatus(201)
            ->assertJsonPath('data.cash_register_id', null);

        // 10. Password change succeeds & verifies old password
        $this->withHeaders($ownerHdr)
            ->postJson('/api/v1/auth/change-password', [
                'current_password' => 'wrongpass',
                'password' => 'newpass1234',
                'password_confirmation' => 'newpass1234',
            ])
            ->assertStatus(422);

        $this->withHeaders($ownerHdr)
            ->postJson('/api/v1/auth/change-password', [
                'current_password' => 'password123',
                'password' => 'newpass1234',
                'password_confirmation' => 'newpass1234',
            ])
            ->assertOk();
    }
}
