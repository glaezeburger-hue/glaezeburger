<?php

namespace App\Http\Controllers;

use App\Models\Expense;
use App\Models\ExpenseCategory;
use App\Services\FinanceReportService;
use Illuminate\Http\Request;

class FinanceController extends Controller
{
    public function __construct(private readonly FinanceReportService $reports)
    {
    }

    public function dashboard(Request $request)
    {
        $period = (string) $request->get('period', 'this_month');
        [$startDate, $endDate] = $this->reports->resolvePeriod(
            $period,
            $request->input('date_from'),
            $request->input('date_to')
        );

        $summary = $this->reports->summarize($startDate, $endDate);

        // Keep view variable names backward-compatible while using canonical Net Sales (non-tax)
        $grossRevenue = $summary['net_sales'];
        $cogs = $summary['cogs'];
        $wastageLoss = $summary['wastage_loss'];
        $grossProfit = $summary['gross_profit'];
        $totalOperatingExpenses = $summary['operating_expenses'];
        $netProfit = $summary['net_profit'];

        $revenueByMethod = collect($this->reports->paymentSplit($startDate, $endDate));

        $expensesByCategory = $this->reports->operatingExpensesByCategory($startDate, $endDate)
            ->mapWithKeys(fn ($exp) => [($exp->category->name ?? 'Lain-lain') => $exp->total]);

        $restockCategoryIds = ExpenseCategory::where('is_restock', true)->pluck('id');
        $topExpensesQuery = Expense::with('category')
            ->whereBetween('expense_date', [$startDate->toDateString(), $endDate->toDateString()])
            ->orderByDesc('amount')
            ->limit(5);
        if ($restockCategoryIds->isNotEmpty()) {
            $topExpensesQuery->whereNotIn('expense_category_id', $restockCategoryIds);
        }
        $topExpenses = $topExpensesQuery->get();

        $days = [];
        $revenueData = [];
        $expenseData = [];
        if ($startDate->diffInDays($endDate) <= 31) {
            $series = $this->reports->dailySeries($startDate, $endDate);
            $days = $series['days'];
            $revenueData = $series['revenueData'];
            $expenseData = $series['expenseData'];
        }

        return view('finance.dashboard', compact(
            'grossRevenue', 'cogs', 'wastageLoss', 'grossProfit',
            'totalOperatingExpenses', 'netProfit',
            'revenueByMethod', 'expensesByCategory', 'topExpenses',
            'days', 'revenueData', 'expenseData', 'period'
        ));
    }

    public function profitLoss(Request $request)
    {
        $period = (string) $request->get('period', 'this_month');
        [$startDate, $endDate] = $this->reports->resolvePeriod(
            $period,
            $request->input('date_from'),
            $request->input('date_to')
        );

        $summary = $this->reports->summarize($startDate, $endDate);

        $grossSales = $summary['gross_sales'];
        $discounts = $summary['discounts'];
        $netSales = $summary['net_sales'];
        $cogs = $summary['cogs'];
        $wastageLoss = $summary['wastage_loss'];
        $grossProfit = $summary['gross_profit'];
        $totalOperatingExpenses = $summary['operating_expenses'];
        $taxCollected = $summary['tax_collected'];
        $netProfit = $summary['net_profit'];

        $operatingExpenses = $this->reports->operatingExpensesByCategory($startDate, $endDate);

        return view('finance.profit-loss', compact(
            'startDate', 'endDate', 'period',
            'grossSales', 'discounts', 'netSales',
            'cogs', 'wastageLoss', 'grossProfit',
            'operatingExpenses', 'totalOperatingExpenses',
            'taxCollected', 'netProfit'
        ));
    }
}
