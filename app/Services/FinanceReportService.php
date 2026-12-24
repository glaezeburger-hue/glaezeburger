<?php

namespace App\Services;

use App\Models\Expense;
use App\Models\ExpenseCategory;
use App\Models\Transaction;
use App\Models\TransactionItem;
use App\Models\Wastage;
use Carbon\Carbon;
use Illuminate\Support\Facades\DB;

/**
 * Single Source of Truth for ALL financial metrics across Dashboard, Finance Overview, and P&L.
 *
 * Canonical Accounting Formula (PB1 tax is excluded from revenue & profit):
 *   Gross Sales       = SUM(transactions.subtotal)
 *   Discounts         = SUM(discount_amount + voucher_discount_amount)
 *   Net Sales         = Gross Sales - Discounts
 *   Tax Collected     = SUM(tax_amount)   [collected on behalf of gov, NOT revenue]
 *   COGS (HPP)        = SUM(item.getItemCogs())   [uses snapshotted historical cost]
 *   Wastage Loss      = SUM(wastages.quantity * wastages.unit_cost)
 *   Gross Profit      = Net Sales - COGS - Wastage Loss
 *   Operating Expense = SUM(expenses.amount where category.is_restock = false)
 *   Net Profit        = Gross Profit - Operating Expense
 */
class FinanceReportService
{
    /**
     * Resolve period preset to [startDate, endDate] with safe default fallback.
     *
     * @return array{0: Carbon, 1: Carbon}
     */
    public function resolvePeriod(string $period, ?string $dateFrom = null, ?string $dateTo = null): array
    {
        $now = now();

        $startDate = match ($period) {
            'today' => $now->copy()->startOfDay(),
            '7_days' => $now->copy()->subDays(6)->startOfDay(),
            'last_month' => $now->copy()->subMonthNoOverflow()->startOfMonth(),
            'this_year' => $now->copy()->startOfYear(),
            'custom' => $dateFrom ? Carbon::parse($dateFrom)->startOfDay() : $now->copy()->startOfMonth(),
            default => $now->copy()->startOfMonth(),
        };

        $endDate = match ($period) {
            'last_month' => $now->copy()->subMonthNoOverflow()->endOfMonth(),
            'this_year' => $now->copy()->endOfYear(),
            'custom' => $dateTo ? Carbon::parse($dateTo)->endOfDay() : $now->copy()->endOfDay(),
            default => $now->copy()->endOfDay(),
        };

        return [$startDate, $endDate];
    }

    /**
     * Canonical P&L / financial metrics summary for a date range.
     */
    public function summarize(Carbon $startDate, Carbon $endDate): array
    {
        $txAgg = Transaction::whereBetween('created_at', [$startDate, $endDate])
            ->where('order_status', 'Sudah')
            ->where('payment_status', 'Paid')
            ->selectRaw('
                COUNT(*) as order_count,
                COALESCE(SUM(subtotal), 0) as gross_sales,
                COALESCE(SUM(discount_amount), 0) as manual_discounts,
                COALESCE(SUM(voucher_discount_amount), 0) as voucher_discounts,
                COALESCE(SUM(tax_amount), 0) as tax_collected,
                COALESCE(SUM(platform_commission_amount), 0) as platform_commission,
                COALESCE(SUM(total_amount), 0) as gross_receipts_incl_tax
            ')
            ->first();

        $orderCount = (int) ($txAgg->order_count ?? 0);
        $grossSales = (float) ($txAgg->gross_sales ?? 0);
        $discounts = (float) ($txAgg->manual_discounts ?? 0) + (float) ($txAgg->voucher_discounts ?? 0);
        $netSales = max(0.0, $grossSales - $discounts);
        $taxCollected = (float) ($txAgg->tax_collected ?? 0);
        $platformCommission = (float) ($txAgg->platform_commission ?? 0);
        $grossReceiptsInclTax = (float) ($txAgg->gross_receipts_incl_tax ?? 0);

        // COGS using snapshotted cost_price, variation cost_modifier, and addon cost_price
        $cogs = 0.0;
        if ($orderCount > 0) {
            $items = TransactionItem::with(['variations', 'addons'])
                ->whereHas('transaction', function ($q) use ($startDate, $endDate) {
                    $q->whereBetween('created_at', [$startDate, $endDate])
                      ->where('order_status', 'Sudah')
                      ->where('payment_status', 'Paid');
                })
                ->get();

            $cogs = (float) $items->sum(fn (TransactionItem $item) => $item->getItemCogs());
        }

        // Single-query wastage loss using snapshotted wastages.unit_cost (zero N+1)
        $wastageLoss = (float) (Wastage::whereBetween('wastage_date', [$startDate->toDateString(), $endDate->toDateString()])
            ->selectRaw('COALESCE(SUM(quantity * unit_cost), 0) as total_loss')
            ->value('total_loss') ?? 0);

        $grossProfit = $netSales - $cogs - $wastageLoss;

        $restockCategoryIds = ExpenseCategory::where('is_restock', true)->pluck('id');
        $operatingExpensesQuery = Expense::whereBetween('expense_date', [$startDate->toDateString(), $endDate->toDateString()]);
        if ($restockCategoryIds->isNotEmpty()) {
            $operatingExpensesQuery->whereNotIn('expense_category_id', $restockCategoryIds);
        }

        $totalOperatingExpenses = (float) $operatingExpensesQuery->sum('amount');
        $netProfit = $grossProfit - $totalOperatingExpenses;

        return [
            'order_count' => $orderCount,
            'gross_sales' => round($grossSales, 2),
            'discounts' => round($discounts, 2),
            'net_sales' => round($netSales, 2),
            'tax_collected' => round($taxCollected, 2),
            'platform_commission' => round($platformCommission, 2),
            'gross_receipts_incl_tax' => round($grossReceiptsInclTax, 2),
            'cogs' => round($cogs, 2),
            'wastage_loss' => round($wastageLoss, 2),
            'gross_profit' => round($grossProfit, 2),
            'operating_expenses' => round($totalOperatingExpenses, 2),
            'net_profit' => round($netProfit, 2),
            'average_order_value' => $orderCount > 0 ? round($netSales / $orderCount, 2) : 0.0,
        ];
    }

    /**
     * Aggregated daily revenue (Net Sales) vs cash-out expenses (all categories) in 2 queries.
     */
    public function dailySeries(Carbon $startDate, Carbon $endDate): array
    {
        $revenueByDate = Transaction::whereBetween('created_at', [$startDate, $endDate])
            ->where('order_status', 'Sudah')
            ->where('payment_status', 'Paid')
            ->selectRaw('DATE(created_at) as d, COALESCE(SUM(subtotal - discount_amount - voucher_discount_amount), 0) as total')
            ->groupBy('d')
            ->pluck('total', 'd');

        $expenseByDate = Expense::whereBetween('expense_date', [$startDate->toDateString(), $endDate->toDateString()])
            ->selectRaw('DATE(expense_date) as d, COALESCE(SUM(amount), 0) as total')
            ->groupBy('d')
            ->pluck('total', 'd');

        $days = [];
        $revenueData = [];
        $expenseData = [];

        $cursor = $startDate->copy()->startOfDay();
        $end = $endDate->copy()->startOfDay();
        while ($cursor->lte($end)) {
            $key = $cursor->toDateString();
            $days[] = $cursor->format('d M');
            $revenueData[] = round((float) ($revenueByDate[$key] ?? 0), 2);
            $expenseData[] = round((float) ($expenseByDate[$key] ?? 0), 2);
            $cursor->addDay();
        }

        return compact('days', 'revenueData', 'expenseData');
    }

    /**
     * Portable hourly order pattern (avoids MySQL-only HOUR() SQL function).
     *
     * @return array<int, int>
     */
    public function hourlyPattern(Carbon $day): array
    {
        $pattern = array_fill(0, 24, 0);

        $timestamps = Transaction::whereBetween('created_at', [$day->copy()->startOfDay(), $day->copy()->endOfDay()])
            ->where('order_status', 'Sudah')
            ->where('payment_status', 'Paid')
            ->pluck('created_at');

        foreach ($timestamps as $ts) {
            $hour = (int) Carbon::parse($ts)->hour;
            $pattern[$hour]++;
        }

        return $pattern;
    }

    /**
     * Payment method split (Cash vs QRIS) based on Net Sales (non-tax) or total_amount as specified.
     */
    public function paymentSplit(Carbon $startDate, Carbon $endDate): array
    {
        return Transaction::whereBetween('created_at', [$startDate, $endDate])
            ->where('order_status', 'Sudah')
            ->where('payment_status', 'Paid')
            ->select('payment_method', DB::raw('COALESCE(SUM(total_amount), 0) as total'))
            ->groupBy('payment_method')
            ->pluck('total', 'payment_method')
            ->map(fn ($v) => round((float) $v, 2))
            ->toArray();
    }

    /**
     * Operating expenses grouped by category (excludes restock).
     */
    public function operatingExpensesByCategory(Carbon $startDate, Carbon $endDate)
    {
        $restockCategoryIds = ExpenseCategory::where('is_restock', true)->pluck('id');
        $query = Expense::with('category')
            ->whereBetween('expense_date', [$startDate->toDateString(), $endDate->toDateString()])
            ->select('expense_category_id', DB::raw('SUM(amount) as total'))
            ->groupBy('expense_category_id');

        if ($restockCategoryIds->isNotEmpty()) {
            $query->whereNotIn('expense_category_id', $restockCategoryIds);
        }

        return $query->get();
    }
}
