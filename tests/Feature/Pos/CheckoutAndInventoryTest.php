<?php

namespace Tests\Feature\Pos;

use App\Exceptions\IdempotencyConflictException;
use App\Models\AuditLog;
use App\Models\StockMovement;
use App\Models\Transaction;
use App\Models\Voucher;
use App\Services\CheckoutService;
use App\Services\InvoiceNumberService;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Tests\Concerns\SeedsPosFixtures;
use Tests\TestCase;

class CheckoutAndInventoryTest extends TestCase
{
    use RefreshDatabase, SeedsPosFixtures;

    protected function setUp(): void
    {
        parent::setUp();
        $this->seedPosFixtures();
    }

    public function test_checkout_cash_with_no_cheese_applies_dynamic_negative_cost_modifier_and_records_stock_ledger(): void
    {
        $checkout = app(CheckoutService::class);

        $result = $checkout->checkout([
            'payment_method' => 'Cash',
            'customer_name' => 'Budi',
            'apply_tax' => true,
            'cash_received' => 50000,
            'cart' => [[
                'id' => $this->burgerB1->id,
                'quantity' => 1,
                'variations' => [
                    $this->spicyGroup->id => ['selected' => [$this->noSpicyOpt->id]],
                    $this->cheeseGroup->id => ['selected' => [$this->noCheeseOpt->id]],
                ],
                'addons' => [],
            ]],
        ], $this->branch1->id, $this->ownerB1->id);

        $tx = $result['transaction'];
        $this->assertFalse($result['replayed']);
        $this->assertSame(23000.0, (float) $tx->subtotal);
        $this->assertSame(10.0, (float) $tx->tax_rate);
        $this->assertSame(2300.0, (float) $tx->tax_amount);
        $this->assertSame(25300.0, (float) $tx->total_amount);
        $this->assertSame(50000.0, (float) $tx->cash_received);
        $this->assertSame(24700.0, (float) $tx->change_amount);

        $noCheeseRow = $tx->items->first()->variations->firstWhere('option_name', 'No Cheese');
        $this->assertNotNull($noCheeseRow);
        $this->assertSame(-1500.0, (float) $noCheeseRow->cost_modifier);
        $this->assertSame(6500.0, (float) $tx->items->first()->getItemCogs());

        // Keju Slice NOT deducted; Bun & Beef deducted
        $this->assertSame(50.0, (float) $this->cheeseB1->fresh()->stock);
        $this->assertSame(49.0, (float) $this->bunB1->fresh()->stock);
        $this->assertSame(49.0, (float) $this->beefB1->fresh()->stock);
        $this->assertSame(2, StockMovement::where('reference_type', Transaction::class)->where('reference_id', $tx->id)->count());
    }

    public function test_idempotency_replay_and_conflict(): void
    {
        $checkout = app(CheckoutService::class);
        $payload = [
            'idempotency_key' => 'uuid-test-replay-001',
            'payment_method' => 'Cash',
            'customer_name' => 'Andi',
            'cart' => [[
                'id' => $this->burgerB1->id,
                'quantity' => 1,
                'variations' => [$this->spicyGroup->id => ['selected' => [$this->noSpicyOpt->id]]],
            ]],
        ];

        $first = $checkout->checkout($payload, $this->branch1->id, $this->ownerB1->id);
        $replay = $checkout->checkout($payload, $this->branch1->id, $this->ownerB1->id);

        $this->assertTrue($replay['replayed']);
        $this->assertSame($first['transaction']->id, $replay['transaction']->id);
        $this->assertSame(49.0, (float) $this->bunB1->fresh()->stock);

        $conflict = $payload;
        $conflict['customer_name'] = 'Orang Lain';

        $this->expectException(IdempotencyConflictException::class);
        $checkout->checkout($conflict, $this->branch1->id, $this->ownerB1->id);
    }

    public function test_checkout_rejects_invalid_business_rules(): void
    {
        $checkout = app(CheckoutService::class);

        // Missing required variation
        try {
            $checkout->checkout([
                'payment_method' => 'Cash',
                'cart' => [['id' => $this->burgerB1->id, 'quantity' => 1, 'variations' => []]],
            ], $this->branch1->id, $this->ownerB1->id);
            $this->fail('Expected RuntimeException for missing required variation');
        } catch (\RuntimeException $e) {
            $this->assertStringContainsString('Variasi wajib', $e->getMessage());
        }

        // Percentage discount > 100%
        try {
            $checkout->checkout([
                'payment_method' => 'Cash',
                'discount_type' => 'percentage',
                'discount_value' => 120,
                'cart' => [['id' => $this->burgerB1->id, 'quantity' => 1, 'variations' => [$this->spicyGroup->id => ['selected' => [$this->noSpicyOpt->id]]]]],
            ], $this->branch1->id, $this->ownerB1->id);
            $this->fail('Expected RuntimeException for discount > 100%');
        } catch (\RuntimeException $e) {
            $this->assertStringContainsString('100%', $e->getMessage());
        }

        // Product belonging to another branch
        try {
            $checkout->checkout([
                'payment_method' => 'Cash',
                'cart' => [['id' => $this->burgerB2->id, 'quantity' => 1, 'variations' => [$this->spicyGroup->id => ['selected' => [$this->noSpicyOpt->id]]]]],
            ], $this->branch1->id, $this->ownerB1->id);
            $this->fail('Expected RuntimeException for cross-branch product');
        } catch (\RuntimeException $e) {
            $this->assertStringContainsString('cabang ini', $e->getMessage());
        }

        // Insufficient stock
        $this->sodaB1->update(['stock' => 1]);
        try {
            $checkout->checkout([
                'payment_method' => 'Cash',
                'cart' => [['id' => $this->sodaB1->id, 'quantity' => 5]],
            ], $this->branch1->id, $this->ownerB1->id);
            $this->fail('Expected RuntimeException for insufficient stock');
        } catch (\RuntimeException $e) {
            $this->assertStringContainsString('tidak mencukupi', $e->getMessage());
        }
    }

    public function test_cross_branch_addon_checkout_only_deducts_own_branch_stock(): void
    {
        $checkout = app(CheckoutService::class);

        $tx = $checkout->checkout([
            'payment_method' => 'QRIS',
            'cart' => [[
                'id' => $this->burgerB2->id,
                'quantity' => 1,
                'variations' => [$this->spicyGroup->id => ['selected' => [$this->noSpicyOpt->id]]],
                'addons' => [['id' => $this->extraCheeseAddon->id, 'quantity' => 1]],
            ]],
        ], $this->branch2->id, $this->ownerB2->id)['transaction'];

        // Branch 1 untouched!
        $this->assertSame(50.0, (float) $this->cheeseB1->fresh()->stock);
        // Branch 2 deducted 2 cheese (1 recipe + 1 addon)
        $this->assertSame(28.0, (float) $this->cheeseB2->fresh()->stock);
        $this->assertSame(9500.0, (float) $tx->items->first()->cost_price);
        $this->assertSame('Pending', $tx->payment_status);
    }

    public function test_invoice_sequence_is_atomic_and_branch_prefixed_including_import(): void
    {
        $invoices = app(InvoiceNumberService::class);
        $a = $invoices->next($this->branch1->id, 'CNS');
        $b = $invoices->next($this->branch1->id, 'CNS');

        $this->assertNotSame($a, $b);
        $this->assertStringStartsWith('CNS-', $a);
        $this->assertStringEndsWith('-0001', $a);
        $this->assertStringEndsWith('-0002', $b);

        $imported = app(CheckoutService::class)->importHistorical([
            'transaction_date' => '2026-03-01',
            'payment_method' => 'Cash',
            'cart' => [['id' => $this->burgerB2->id, 'quantity' => 1, 'custom_price' => 25000]],
        ], $this->branch2->id, $this->ownerB2->id);

        $this->assertSame('PSG-20260301-0001', $imported->invoice_number);
        $this->assertTrue($imported->is_imported);
    }

    public function test_void_transaction_restores_stock_voucher_and_logs_audit(): void
    {
        $voucher = Voucher::create([
            'code' => 'HEMAT10',
            'reward_type' => 'percentage',
            'reward_value' => 10,
            'min_purchase' => 10000,
            'quota' => 5,
            'used_count' => 0,
            'is_active' => true,
        ]);

        $checkout = app(CheckoutService::class);
        $tx = $checkout->checkout([
            'payment_method' => 'Cash',
            'voucher_code' => 'HEMAT10',
            'cart' => [[
                'id' => $this->burgerB1->id,
                'quantity' => 1,
                'variations' => [$this->spicyGroup->id => ['selected' => [$this->noSpicyOpt->id]]],
            ]],
        ], $this->branch1->id, $this->ownerB1->id)['transaction'];

        $this->assertSame(1, $voucher->fresh()->used_count);
        $this->assertSame(49.0, (float) $this->bunB1->fresh()->stock);

        $voided = $checkout->voidTransaction($tx, 'Salah input kasir', $this->ownerB1->id);

        $this->assertTrue($voided->trashed());
        $this->assertSame('Voided', $voided->payment_status);
        $this->assertSame('Dibatalkan', $voided->order_status);
        $this->assertSame(50.0, (float) $this->bunB1->fresh()->stock);
        $this->assertSame(0, $voucher->fresh()->used_count);
        $this->assertSame(3, StockMovement::where('reference_type', Transaction::class)->where('reference_id', $tx->id)->where('type', 'void_restore')->count());
        $this->assertTrue(AuditLog::where('action', 'transaction.voided')->where('auditable_id', $tx->id)->exists());
    }
}
