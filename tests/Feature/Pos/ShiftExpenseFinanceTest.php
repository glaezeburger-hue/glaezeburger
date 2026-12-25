<?php

namespace Tests\Feature\Pos;

use App\Models\CashMovement;
use App\Services\CheckoutService;
use App\Services\ExpenseService;
use App\Services\FinanceReportService;
use App\Services\InventoryService;
use App\Services\ShiftService;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Tests\Concerns\SeedsPosFixtures;
use Tests\TestCase;

class ShiftExpenseFinanceTest extends TestCase
{
    use RefreshDatabase, SeedsPosFixtures;

    protected function setUp(): void
    {
        parent::setUp();
        $this->seedPosFixtures();
    }

    public function test_only_one_open_shift_per_branch_and_active_route_works(): void
    {
        $shifts = app(ShiftService::class);

        $this->expectException(\RuntimeException::class);
        $shifts->openShift($this->branch1->id, $this->ownerB1->id, 50000);
    }

    public function test_shift_active_route_returns_200_and_close_with_difference_requires_notes(): void
    {
        $this->actingAs($this->ownerB1)
            ->withSession(['current_branch_id' => $this->branch1->id])
            ->getJson('/pos/shift/active')
            ->assertOk()
            ->assertJson(['success' => true]);

        $shifts = app(ShiftService::class);
        try {
            $shifts->closeShift($this->branch1->id, 90000, '', $this->ownerB1->id);
            $this->fail('Expected RuntimeException when closing shift with difference and no notes');
        } catch (\RuntimeException $e) {
            $this->assertStringContainsString('Catatan wajib', $e->getMessage());
        }

        $closed = $shifts->closeShift($this->branch1->id, 90000, 'Selisih uang koin', $this->ownerB1->id);
        $this->assertSame('closed', $closed->status);
        $this->assertSame(-10000.0, (float) $closed->difference);
    }

    public function test_expense_create_update_delete_syncs_cash_movements_and_restock_wac(): void
    {
        $expenses = app(ExpenseService::class);

        // Cash operational expense
        $exp = $expenses->create([
            'expense_category_id' => $this->catOps->id,
            'description' => 'Token Listrik',
            'amount' => 50000,
            'expense_date' => now()->toDateString(),
            'payment_method' => 'Cash',
        ], $this->branch1->id, $this->ownerB1->id);

        $cm = CashMovement::where('expense_id', $exp->id)->first();
        $this->assertNotNull($cm);
        $this->assertSame(50000.0, (float) $cm->amount);

        // Update amount -> CashMovement updates too
        $exp = $expenses->update($exp, [
            'expense_category_id' => $this->catOps->id,
            'description' => 'Token Listrik Revisi',
            'amount' => 75000,
            'expense_date' => now()->toDateString(),
            'payment_method' => 'Cash',
        ], $this->ownerB1->id);

        $this->assertSame(75000.0, (float) $cm->fresh()->amount);

        // Delete -> CashMovement removed
        $expenses->delete($exp, $this->ownerB1->id);
        $this->assertSame(0, CashMovement::where('expense_id', $exp->id)->count());

        // Restock WAC updates raw material cost & syncs product HPP
        // Beef B1: 50 @ 5000 + 50 @ 7000 = 6000 -> Original Glaeze HPP: 1500 + 6000 + 1500 = 9000
        $res = app(InventoryService::class)->restock($this->beefB1->id, 50, 7000, $this->branch1->id, null, null, $this->ownerB1->id, 'Restock WAC');
        $this->assertSame(6000.0, $res['new_cost_per_unit']);
        $this->assertSame(9000.0, (float) $this->burgerB1->fresh()->cost_price);
    }

    public function test_finance_single_source_of_truth_and_historical_hpp_immutability(): void
    {
        $checkout = app(CheckoutService::class);
        $expenses = app(ExpenseService::class);
        $reports = app(FinanceReportService::class);

        $tx = $checkout->checkout([
            'payment_method' => 'Cash',
            'apply_tax' => true,
            'cart' => [[
                'id' => $this->burgerB1->id,
                'quantity' => 1,
                'variations' => [
                    $this->spicyGroup->id => ['selected' => [$this->noSpicyOpt->id]],
                    $this->cheeseGroup->id => ['selected' => [$this->noCheeseOpt->id]],
                ],
            ]],
        ], $this->branch1->id, $this->ownerB1->id)['transaction'];
        $checkout->markOrderComplete($tx, $this->ownerB1->id);

        // Record wastage & operating expense
        $wastage = $expenses->createWastage([
            'raw_material_id' => $this->bunB1->id,
            'quantity' => 1,
            'reason' => 'damaged',
            'wastage_date' => now()->toDateString(),
        ], $this->branch1->id, $this->ownerB1->id);
        $expenses->create([
            'expense_category_id' => $this->catOps->id,
            'description' => 'Air Galon',
            'amount' => 5000,
            'expense_date' => now()->toDateString(),
            'payment_method' => 'Transfer',
        ], $this->branch1->id, $this->ownerB1->id);

        // Raise ingredient prices AFTER transaction & wastage
        app(InventoryService::class)->restock($this->bunB1->id, 50, 9500, $this->branch1->id, null, null, $this->ownerB1->id, 'Price spike');

        // Historical snapshots MUST remain frozen!
        $this->assertSame(8000.0, (float) $tx->items->first()->fresh()->cost_price);
        $this->assertSame(1500.0, (float) $wastage->fresh()->unit_cost);

        // Expected: net_sales=23000, tax=2300 (excluded!), cogs=6500, wastage=1500, exp=5000 => net_profit=10000
        $this->actingAs($this->ownerB1)->withSession(['current_branch_id' => $this->branch1->id]);
        $today = now()->toDateString();

        $dash = $this->get('/dashboard')->assertOk();
        $fin = $this->get('/finance?period=today')->assertOk();
        $pl = $this->get("/finance/profit-loss?period=custom&date_from={$today}&date_to={$today}")->assertOk();

        $this->assertSame(10000.0, (float) $dash->viewData('todayNetProfit'));
        $this->assertSame(10000.0, (float) $fin->viewData('netProfit'));
        $this->assertSame(10000.0, (float) $pl->viewData('netProfit'));
        $this->assertSame(2300.0, (float) $pl->viewData('taxCollected'));
    }

    public function test_finance_api_supports_yesterday_all_custom_and_enriched_breakdowns(): void
    {
        $checkout = app(CheckoutService::class);
        $expenses = app(ExpenseService::class);

        $yesterday = now()->setTimezone('Asia/Jakarta')->subDay();

        // Today sale (GoFood)
        $txToday = $checkout->checkout([
            'payment_method' => 'QRIS',
            'order_channel' => 'gofood',
            'apply_tax' => false,
            'cart' => [[
                'id' => $this->burgerB1->id,
                'quantity' => 2,
                'variations' => [$this->spicyGroup->id => ['selected' => [$this->noSpicyOpt->id]]],
            ]],
        ], $this->branch1->id, $this->ownerB1->id)['transaction'];
        $checkout->confirmPayment($txToday, 'QRIS-TEST', $this->ownerB1->id);
        $checkout->markOrderComplete($txToday, $this->ownerB1->id);

        // Yesterday sale (Cash)
        $txYesterday = $checkout->checkout([
            'payment_method' => 'Cash',
            'order_channel' => 'takeaway',
            'apply_tax' => false,
            'cart' => [[
                'id' => $this->burgerB1->id,
                'quantity' => 1,
                'variations' => [$this->spicyGroup->id => ['selected' => [$this->noSpicyOpt->id]]],
            ]],
        ], $this->branch1->id, $this->ownerB1->id)['transaction'];
        $checkout->markOrderComplete($txYesterday, $this->ownerB1->id);
        \App\Models\Transaction::whereKey($txYesterday->id)->update([
            'created_at' => $yesterday->copy()->setTime(14, 0),
        ]);

        // Operating expense yesterday
        $expenses->create([
            'expense_category_id' => $this->catOps->id,
            'description' => 'Gas LPG',
            'amount' => 10000,
            'expense_date' => $yesterday->toDateString(),
            'payment_method' => 'Cash',
        ], $this->branch1->id, $this->ownerB1->id);

        $token = $this->ownerB1->createToken('finance-test')->plainTextToken;
        $hdr = ['Authorization' => "Bearer {$token}", 'X-Branch-Id' => (string) $this->branch1->id];

        // 1. Yesterday (hourly granularity + 1 order)
        $this->withHeaders($hdr)->getJson('/api/v1/finance/overview?period=yesterday')
            ->assertOk()
            ->assertJsonPath('data.period', 'yesterday')
            ->assertJsonPath('data.summary.order_count', 1)
            ->assertJsonPath('data.trend_series.granularity', 'hour')
            ->assertJsonPath('data.channel_split.0.channel', 'takeaway')
            ->assertJsonPath('data.top_products.0.quantity', 1);

        // 2. All-time (no previous_period, includes both orders)
        $this->withHeaders($hdr)->getJson('/api/v1/finance/overview?period=all')
            ->assertOk()
            ->assertJsonPath('data.period', 'all')
            ->assertJsonPath('data.summary.order_count', 2)
            ->assertJsonPath('data.previous_period', null)
            ->assertJsonCount(2, 'data.channel_split');

        // 3. Custom reversed range safely auto-swaps
        $todayStr = now()->setTimezone('Asia/Jakarta')->toDateString();
        $yStr = $yesterday->toDateString();
        $this->withHeaders($hdr)->getJson("/api/v1/finance/profit-loss?period=custom&date_from={$todayStr}&date_to={$yStr}")
            ->assertOk()
            ->assertJsonPath('data.start_date', $yStr)
            ->assertJsonPath('data.end_date', $todayStr)
            ->assertJsonPath('data.order_count', 2)
            ->assertJsonPath('data.total_operating_expenses', 10000)
            ->assertJsonStructure(['data' => ['gross_margin_pct', 'net_margin_pct', 'cogs_pct', 'opex_pct', 'restock_expenses', 'operating_expenses', 'previous_period']]);

        // 4. CSV export respects custom/all period filter
        $this->withHeaders($hdr)->get('/api/v1/reports/export?period=yesterday')
            ->assertOk();
    }
}
