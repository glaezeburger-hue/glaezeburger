<?php

namespace Tests\Feature;

use App\Models\AuditLog;
use App\Models\StockMovement;
use App\Models\Transaction;
use App\Services\CheckoutService;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Monolog\Formatter\JsonFormatter;
use Tests\Concerns\SeedsPosFixtures;
use Tests\TestCase;

class ProductionHardeningTest extends TestCase
{
    use RefreshDatabase, SeedsPosFixtures;

    protected function setUp(): void
    {
        parent::setUp();
        $this->seedPosFixtures();
    }

    public function test_healthcheck_up_endpoint_returns_200_with_request_id(): void
    {
        $response = $this->getJson('/up')
            ->assertOk()
            ->assertJson(['status' => 'ok']);

        $requestId = $response->headers->get('X-Request-Id');
        $this->assertNotEmpty($requestId);

        // Echoes valid incoming correlation ID
        $this->withHeader('X-Request-Id', 'req-custom-12345')
            ->getJson('/up')
            ->assertOk()
            ->assertHeader('X-Request-Id', 'req-custom-12345');
    }

    public function test_stderr_logging_uses_structured_json_formatter(): void
    {
        $this->assertSame(JsonFormatter::class, config('logging.channels.stderr.formatter'));
        $this->assertSame('Asia/Jakarta', config('app.timezone'));
        $this->assertSame('id', config('app.locale'));
        $this->assertSame('GLÆZE Burger', config('app.name'));
    }

    public function test_qris_expire_pending_command_expires_overdue_orders_and_restores_stock(): void
    {
        $checkout = app(CheckoutService::class);

        $overdueTx = $checkout->checkout([
            'payment_method' => 'QRIS',
            'cart' => [[
                'id' => $this->burgerB1->id,
                'quantity' => 1,
                'variations' => [$this->spicyGroup->id => ['selected' => [$this->noSpicyOpt->id]]],
            ]],
        ], $this->branch1->id, $this->ownerB1->id)['transaction'];
        $overdueTx->update(['payment_expires_at' => now()->subMinutes(20)]);

        $freshTx = $checkout->checkout([
            'payment_method' => 'QRIS',
            'cart' => [[
                'id' => $this->burgerB1->id,
                'quantity' => 1,
                'variations' => [$this->spicyGroup->id => ['selected' => [$this->noSpicyOpt->id]]],
            ]],
        ], $this->branch1->id, $this->ownerB1->id)['transaction'];
        $freshTx->update(['payment_expires_at' => now()->addMinutes(15)]);

        $this->assertSame(48.0, (float) $this->bunB1->fresh()->stock);

        $this->artisan('qris:expire-pending')->assertExitCode(0);

        $this->assertSame('Expired', $overdueTx->fresh()->payment_status);
        $this->assertSame('Dibatalkan', $overdueTx->fresh()->order_status);
        $this->assertSame('Pending', $freshTx->fresh()->payment_status);
        $this->assertSame(49.0, (float) $this->bunB1->fresh()->stock);
        $this->assertSame(3, StockMovement::where('reference_type', Transaction::class)->where('reference_id', $overdueTx->id)->where('type', 'void_restore')->count());
        $this->assertTrue(AuditLog::where('action', 'transaction.qris_expired')->where('auditable_id', $overdueTx->id)->exists());
    }

    public function test_dead_branch_edit_route_is_removed(): void
    {
        $this->actingAs($this->superOwner)
            ->withSession(['current_branch_id' => $this->branch1->id])
            ->get("/branches/{$this->branch1->id}/edit")
            ->assertStatus(404);
    }
}
