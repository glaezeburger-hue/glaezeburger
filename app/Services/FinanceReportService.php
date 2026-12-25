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
     * Supported presets:
     *   today, yesterday, 7_days, 30_days, this_month, last_month, this_year, all, custom
     *
     * @return array{0: Carbon, 1: Carbon}
     */
    public function resolvePeriod(string $period, ?string $dateFrom = null, ?string $dateTo = null): array
    {
        $now = now()->setTimezone('Asia/Jakarta');

        if ($period === 'all') {
            $minTx = Transaction::min('created_at');
            $minExp = Expense::min('expense_date');
            $minWaste = Wastage::min('wastage_date');

            $candidates = array_filter([$minTx, $minExp, $minWaste]);
            if (empty($candidates)) {
                return [$now->copy()->startOfDay(), $now->copy()->endOfDay()];
            }

            $earliest = collect($candidates)
                ->map(fn ($d) => Carbon::parse($d, 'Asia/Jakarta')->startOfDay())
                ->sort()
                ->first();

            return [$earliest, $now->copy()->endOfDay()];
        }

        $startDate = match ($period) {
            'today' => $now->copy()->startOfDay(),
            'yesterday' => $now->copy()->subDay()->startOfDay(),
            '7_days' => $now->copy()->subDays(6)->startOfDay(),
            '30_days' => $now->copy()->subDays(29)->startOfDay(),
            'last_month' => $now->copy()->subMonthNoOverflow()->startOfMonth(),
            'this_year' => $now->copy()->startOfYear(),
            'custom' => $dateFrom ? Carbon::parse($dateFrom, 'Asia/Jakarta')->startOfDay() : $now->copy()->startOfMonth(),
            default => $now->copy()->startOfMonth(),
        };

        $endDate = match ($period) {
            'yesterday' => $now->copy()->subDay()->endOfDay(),
            'last_month' => $now->copy()->subMonthNoOverflow()->endOfMonth(),
            'this_year' => $now->copy()->endOfYear(),
            'custom' => $dateTo ? Carbon::parse($dateTo, 'Asia/Jakarta')->endOfDay() : $now->copy()->endOfDay(),
            default => $now->copy()->endOfDay(),
        };

        if ($startDate->gt($endDate)) {
            [$startDate, $endDate] = [$endDate->copy()->startOfDay(), $startDate->copy()->endOfDay()];
        }

        return [$startDate, $endDate];
    }

    /**
     * Resolve the equivalent previous period for delta comparison (null for 'all').
     *
     * @return array{0: Carbon, 1: Carbon}|null
     */
    public function resolvePreviousPeriod(string $period, Carbon $startDate, Carbon $endDate): ?array
    {
        if ($period === 'all') {
            return null;
        }

        if ($period === 'last_month') {
            $prevStart = $startDate->copy()->subMonthNoOverflow()->startOfMonth();
            return [$prevStart, $prevStart->copy()->endOfMonth()];
        }

        if ($period === 'this_month') {
            $daysElapsed = (int) round($startDate->copy()->startOfDay()->diffInDays($endDate->copy()->startOfDay()));
            $prevStart = $startDate->copy()->subMonthNoOverflow()->startOfMonth();
            $prevEnd = $prevStart->copy()->addDays($daysElapsed)->endOfDay();
            $prevMonthEnd = $prevStart->copy()->endOfMonth();
            if ($prevEnd->gt($prevMonthEnd)) {
                $prevEnd = $prevMonthEnd;
            }
            return [$prevStart, $prevEnd];
        }

        if ($period === 'this_year') {
            return [
                $startDate->copy()->subYear()->startOfYear(),
                $endDate->copy()->subYear()->endOfYear(),
            ];
        }

        $spanDays = (int) round($startDate->copy()->startOfDay()->diffInDays($endDate->copy()->startOfDay())) + 1;
        $prevEnd = $startDate->copy()->subDay()->endOfDay();
        $prevStart = $prevEnd->copy()->subDays($spanDays - 1)->startOfDay();

        return [$prevStart, $prevEnd];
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

        // COGS using snapshotted cost_price, variation cost_modifier, and addon cost_price.
        // Chunked to keep memory usage flat even on long ("all") ranges in low-RAM containers.
        $cogs = 0.0;
        if ($orderCount > 0) {
            TransactionItem::with(['variations', 'addons'])
                ->whereHas('transaction', function ($q) use ($startDate, $endDate) {
                    $q->whereBetween('created_at', [$startDate, $endDate])
                      ->where('order_status', 'Sudah')
                      ->where('payment_status', 'Paid');
                })
                ->chunkById(500, function ($items) use (&$cogs) {
                    foreach ($items as $item) {
                        $cogs += (float) $item->getItemCogs();
                    }
                });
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

    /**
     * Total restock cash-out expenses (excluded from operating expenses in P&L).
     */
    public function restockExpenses(Carbon $startDate, Carbon $endDate): float
    {
        $restockCategoryIds = ExpenseCategory::where('is_restock', true)->pluck('id');
        if ($restockCategoryIds->isEmpty()) {
            return 0.0;
        }

        return round((float) Expense::whereBetween('expense_date', [$startDate->toDateString(), $endDate->toDateString()])
            ->whereIn('expense_category_id', $restockCategoryIds)
            ->sum('amount'), 2);
    }

    /**
     * Smart trend series that adapts granularity to date span:
     *   1 day     -> hourly
     *   <=62 days -> daily
     *   >62 days  -> monthly
     *
     * Uses portable DATE() SQL + PHP rollup so MySQL, TiDB, and SQLite all work identically.
     */
    public function trendSeries(Carbon $startDate, Carbon $endDate): array
    {
        $spanDays = (int) round($startDate->copy()->startOfDay()->diffInDays($endDate->copy()->startOfDay())) + 1;
        $restockCategoryIds = ExpenseCategory::where('is_restock', true)->pluck('id')->all();

        if ($spanDays === 1) {
            $txRows = Transaction::whereBetween('created_at', [$startDate, $endDate])
                ->where('order_status', 'Sudah')
                ->where('payment_status', 'Paid')
                ->get(['created_at', 'subtotal', 'discount_amount', 'voucher_discount_amount']);

            $revByHour = array_fill(0, 24, 0.0);
            $ordByHour = array_fill(0, 24, 0);
            foreach ($txRows as $tx) {
                $h = (int) Carbon::parse($tx->created_at)->setTimezone('Asia/Jakarta')->hour;
                $revByHour[$h] += max(0.0, (float) $tx->subtotal - (float) $tx->discount_amount - (float) $tx->voucher_discount_amount);
                $ordByHour[$h]++;
            }

            $totalOpex = (float) Expense::whereBetween('expense_date', [$startDate->toDateString(), $endDate->toDateString()])
                ->when(!empty($restockCategoryIds), fn ($q) => $q->whereNotIn('expense_category_id', $restockCategoryIds))
                ->sum('amount');
            $totalRestock = !empty($restockCategoryIds)
                ? (float) Expense::whereBetween('expense_date', [$startDate->toDateString(), $endDate->toDateString()])
                    ->whereIn('expense_category_id', $restockCategoryIds)
                    ->sum('amount')
                : 0.0;

            $activeHours = array_keys(array_filter($ordByHour, fn ($c) => $c > 0));
            $minHour = !empty($activeHours) ? max(0, min($activeHours) - 1) : 9;
            $maxHour = !empty($activeHours) ? min(23, max($activeHours) + 1) : 22;

            $labels = [];
            $revenue = [];
            $expenses = [];
            $operatingExpenses = [];
            $restockExpenses = [];
            $orders = [];

            for ($h = $minHour; $h <= $maxHour; $h++) {
                $labels[] = sprintf('%02d:00', $h);
                $revenue[] = round($revByHour[$h], 2);
                $expenses[] = 0.0;
                $operatingExpenses[] = 0.0;
                $restockExpenses[] = 0.0;
                $orders[] = $ordByHour[$h];
            }

            return [
                'granularity' => 'hour',
                'labels' => $labels,
                'revenue' => $revenue,
                'expenses' => $expenses,
                'operating_expenses' => $operatingExpenses,
                'restock_expenses' => $restockExpenses,
                'orders' => $orders,
                'daily_totals_note' => [
                    'operating_expenses' => round($totalOpex, 2),
                    'restock_expenses' => round($totalRestock, 2),
                ],
            ];
        }

        $txByDate = Transaction::whereBetween('created_at', [$startDate, $endDate])
            ->where('order_status', 'Sudah')
            ->where('payment_status', 'Paid')
            ->selectRaw('DATE(created_at) as d, COALESCE(SUM(subtotal - discount_amount - voucher_discount_amount), 0) as rev, COUNT(*) as cnt')
            ->groupBy('d')
            ->get()
            ->keyBy('d');

        $opexByDate = Expense::whereBetween('expense_date', [$startDate->toDateString(), $endDate->toDateString()])
            ->when(!empty($restockCategoryIds), fn ($q) => $q->whereNotIn('expense_category_id', $restockCategoryIds))
            ->selectRaw('DATE(expense_date) as d, COALESCE(SUM(amount), 0) as total')
            ->groupBy('d')
            ->pluck('total', 'd');

        $restockByDate = !empty($restockCategoryIds)
            ? Expense::whereBetween('expense_date', [$startDate->toDateString(), $endDate->toDateString()])
                ->whereIn('expense_category_id', $restockCategoryIds)
                ->selectRaw('DATE(expense_date) as d, COALESCE(SUM(amount), 0) as total')
                ->groupBy('d')
                ->pluck('total', 'd')
            : collect();

        if ($spanDays <= 62) {
            $labels = [];
            $revenue = [];
            $expenses = [];
            $operatingExpenses = [];
            $restockExpenses = [];
            $orders = [];

            $cursor = $startDate->copy()->startOfDay();
            $end = $endDate->copy()->startOfDay();
            while ($cursor->lte($end)) {
                $key = $cursor->toDateString();
                $txRow = $txByDate->get($key);
                $opex = round((float) ($opexByDate[$key] ?? 0), 2);
                $restock = round((float) ($restockByDate[$key] ?? 0), 2);

                $labels[] = $cursor->format('d M');
                $revenue[] = round(max(0.0, (float) ($txRow->rev ?? 0)), 2);
                $operatingExpenses[] = $opex;
                $restockExpenses[] = $restock;
                $expenses[] = round($opex + $restock, 2);
                $orders[] = (int) ($txRow->cnt ?? 0);
                $cursor->addDay();
            }

            return [
                'granularity' => 'day',
                'labels' => $labels,
                'revenue' => $revenue,
                'expenses' => $expenses,
                'operating_expenses' => $operatingExpenses,
                'restock_expenses' => $restockExpenses,
                'orders' => $orders,
            ];
        }

        // Monthly rollup (> 62 days, e.g. this_year, custom multi-month, all)
        $monthlyRev = [];
        $monthlyOrd = [];
        foreach ($txByDate as $d => $row) {
            $ym = substr((string) $d, 0, 7);
            $monthlyRev[$ym] = ($monthlyRev[$ym] ?? 0.0) + max(0.0, (float) $row->rev);
            $monthlyOrd[$ym] = ($monthlyOrd[$ym] ?? 0) + (int) $row->cnt;
        }

        $monthlyOpex = [];
        foreach ($opexByDate as $d => $total) {
            $ym = substr((string) $d, 0, 7);
            $monthlyOpex[$ym] = ($monthlyOpex[$ym] ?? 0.0) + (float) $total;
        }

        $monthlyRestock = [];
        foreach ($restockByDate as $d => $total) {
            $ym = substr((string) $d, 0, 7);
            $monthlyRestock[$ym] = ($monthlyRestock[$ym] ?? 0.0) + (float) $total;
        }

        $labels = [];
        $revenue = [];
        $expenses = [];
        $operatingExpenses = [];
        $restockExpenses = [];
        $orders = [];

        $cursor = $startDate->copy()->startOfMonth();
        $endMonth = $endDate->copy()->startOfMonth();
        while ($cursor->lte($endMonth)) {
            $ym = $cursor->format('Y-m');
            $opex = round((float) ($monthlyOpex[$ym] ?? 0), 2);
            $restock = round((float) ($monthlyRestock[$ym] ?? 0), 2);

            $labels[] = $cursor->locale('id')->translatedFormat('M Y');
            $revenue[] = round((float) ($monthlyRev[$ym] ?? 0), 2);
            $operatingExpenses[] = $opex;
            $restockExpenses[] = $restock;
            $expenses[] = round($opex + $restock, 2);
            $orders[] = (int) ($monthlyOrd[$ym] ?? 0);
            $cursor->addMonth();
        }

        return [
            'granularity' => 'month',
            'labels' => $labels,
            'revenue' => $revenue,
            'expenses' => $expenses,
            'operating_expenses' => $operatingExpenses,
            'restock_expenses' => $restockExpenses,
            'orders' => $orders,
        ];
    }

    /**
     * Payment method split with order counts and net sales.
     */
    public function paymentSplitDetailed(Carbon $startDate, Carbon $endDate): array
    {
        return Transaction::whereBetween('created_at', [$startDate, $endDate])
            ->where('order_status', 'Sudah')
            ->where('payment_status', 'Paid')
            ->selectRaw('
                payment_method,
                COUNT(*) as orders,
                COALESCE(SUM(subtotal - discount_amount - voucher_discount_amount), 0) as net_sales,
                COALESCE(SUM(total_amount), 0) as total_amount
            ')
            ->groupBy('payment_method')
            ->orderByDesc('total_amount')
            ->get()
            ->map(fn ($r) => [
                'method' => (string) ($r->payment_method ?: 'Lainnya'),
                'orders' => (int) $r->orders,
                'net_sales' => round(max(0.0, (float) $r->net_sales), 2),
                'total_amount' => round((float) $r->total_amount, 2),
            ])
            ->values()
            ->all();
    }

    /**
     * Order channel split (Takeaway, Dine-in, GoFood, GrabFood, ShopeeFood, POS).
     */
    public function channelSplit(Carbon $startDate, Carbon $endDate): array
    {
        return Transaction::whereBetween('created_at', [$startDate, $endDate])
            ->where('order_status', 'Sudah')
            ->where('payment_status', 'Paid')
            ->selectRaw('
                COALESCE(NULLIF(order_channel, \'\'), \'pos\') as channel,
                COUNT(*) as orders,
                COALESCE(SUM(subtotal - discount_amount - voucher_discount_amount), 0) as net_sales,
                COALESCE(SUM(total_amount), 0) as total_amount,
                COALESCE(SUM(platform_commission_amount), 0) as commission
            ')
            ->groupBy('channel')
            ->orderByDesc('net_sales')
            ->get()
            ->map(fn ($r) => [
                'channel' => (string) $r->channel,
                'orders' => (int) $r->orders,
                'net_sales' => round(max(0.0, (float) $r->net_sales), 2),
                'total_amount' => round((float) $r->total_amount, 2),
                'commission' => round((float) $r->commission, 2),
            ])
            ->values()
            ->all();
    }

    /**
     * Top selling products by revenue with snapshotted COGS & gross profit.
     */
    public function topProducts(Carbon $startDate, Carbon $endDate, int $limit = 8): array
    {
        $agg = [];

        TransactionItem::with(['product:id,name', 'variations', 'addons'])
            ->whereHas('transaction', function ($q) use ($startDate, $endDate) {
                $q->whereBetween('created_at', [$startDate, $endDate])
                  ->where('order_status', 'Sudah')
                  ->where('payment_status', 'Paid');
            })
            ->chunkById(500, function ($items) use (&$agg) {
                foreach ($items as $item) {
                    $pid = (int) $item->product_id;
                    if (!isset($agg[$pid])) {
                        $agg[$pid] = [
                            'product_id' => $pid,
                            'product_name' => $item->product?->name ?? "Produk #{$pid}",
                            'quantity' => 0,
                            'revenue' => 0.0,
                            'cogs' => 0.0,
                        ];
                    }
                    $agg[$pid]['quantity'] += (int) $item->quantity;
                    $agg[$pid]['revenue'] += (float) $item->subtotal;
                    $agg[$pid]['cogs'] += (float) $item->getItemCogs();
                }
            });

        return collect($agg)
            ->map(function ($row) {
                $rev = round($row['revenue'], 2);
                $cogs = round($row['cogs'], 2);
                $gp = round($rev - $cogs, 2);
                return [
                    'product_id' => $row['product_id'],
                    'product_name' => $row['product_name'],
                    'quantity' => $row['quantity'],
                    'revenue' => $rev,
                    'cogs' => $cogs,
                    'gross_profit' => $gp,
                    'margin_pct' => $rev > 0 ? round(($gp / $rev) * 100, 1) : 0.0,
                ];
            })
            ->sortByDesc('revenue')
            ->take($limit)
            ->values()
            ->all();
    }

    /**
     * Wastage losses grouped by reason.
     */
    public function wastageByReason(Carbon $startDate, Carbon $endDate): array
    {
        return Wastage::whereBetween('wastage_date', [$startDate->toDateString(), $endDate->toDateString()])
            ->selectRaw('reason, COUNT(*) as cnt, COALESCE(SUM(quantity * unit_cost), 0) as total_loss')
            ->groupBy('reason')
            ->orderByDesc('total_loss')
            ->get()
            ->map(fn ($r) => [
                'reason' => (string) $r->reason,
                'count' => (int) $r->cnt,
                'total_loss' => round((float) $r->total_loss, 2),
            ])
            ->values()
            ->all();
    }
}
