<?php

namespace App\Http\Controllers;

use App\Models\RawMaterial;
use App\Models\Transaction;
use App\Models\TransactionItem;
use App\Services\FinanceReportService;
use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\DB;

class DashboardController extends Controller
{
    public function __construct(private readonly FinanceReportService $reports)
    {
    }

    public function index()
    {
        $today = Carbon::today();
        $todayStart = $today->copy()->startOfDay();
        $todayEnd = $today->copy()->endOfDay();
        $monthStart = Carbon::now()->startOfMonth();
        $monthEnd = Carbon::now()->endOfDay();

        // Single Source of Truth via FinanceReportService (PB1 excluded from Net Sales & Net Profit)
        $todaySummary = $this->reports->summarize($todayStart, $todayEnd);
        $monthlySummary = $this->reports->summarize($monthStart, $monthEnd);

        $todayRevenue = $todaySummary['net_sales'];
        $totalOrdersToday = $todaySummary['order_count'];
        $todayExpenses = $todaySummary['operating_expenses'];
        $todayNetProfit = $todaySummary['net_profit'];

        $pendingOrdersToday = Transaction::whereBetween('created_at', [$todayStart, $todayEnd])
            ->where('order_status', 'Belum')
            ->where('payment_status', '!=', 'Voided')
            ->count();

        $monthlyRevenue = $monthlySummary['net_sales'];
        $monthlyOrdersCount = $monthlySummary['order_count'];
        $monthlyExpenses = $monthlySummary['operating_expenses'];
        $monthlyNetProfit = $monthlySummary['net_profit'];
        $averageOrderValue = $monthlySummary['average_order_value'];

        // Burgers sold metrics
        $burgerCategorySlugs = ['burger', 'combo'];

        $todayBurgersSold = TransactionItem::whereHas('transaction', function ($q) use ($todayStart, $todayEnd) {
                $q->whereBetween('created_at', [$todayStart, $todayEnd])
                  ->where('order_status', 'Sudah')
                  ->where('payment_status', 'Paid');
            })
            ->whereHas('product.category', fn ($q) => $q->whereIn('slug', $burgerCategorySlugs))
            ->sum('quantity') ?: 0;

        $monthlyBurgersSold = TransactionItem::whereHas('transaction', function ($q) use ($monthStart, $monthEnd) {
                $q->whereBetween('created_at', [$monthStart, $monthEnd])
                  ->where('order_status', 'Sudah')
                  ->where('payment_status', 'Paid');
            })
            ->whereHas('product.category', fn ($q) => $q->whereIn('slug', $burgerCategorySlugs))
            ->sum('quantity') ?: 0;

        $daysPassed = Carbon::now()->day;
        $averageBurgersPerDay = $daysPassed > 0 ? $monthlyBurgersSold / $daysPassed : 0;

        // Payment Split & Hourly Pattern (portable, no MySQL-only HOUR())
        $paymentSplit = $this->reports->paymentSplit($todayStart, $todayEnd);
        $hourlyPattern = $this->reports->hourlyPattern($today);

        // Sales by Category (Monthly)
        $salesByCategory = TransactionItem::select('categories.name', DB::raw('SUM(transaction_items.subtotal) as total'))
            ->join('products', 'transaction_items.product_id', '=', 'products.id')
            ->join('categories', 'products.category_id', '=', 'categories.id')
            ->join('transactions', 'transaction_items.transaction_id', '=', 'transactions.id')
            ->whereNull('transactions.deleted_at')
            ->whereBetween('transactions.created_at', [$monthStart, $monthEnd])
            ->where('transactions.order_status', 'Sudah')
            ->where('transactions.payment_status', 'Paid')
            ->groupBy('categories.name')
            ->get();

        // Recent Transactions
        $recentTransactions = Transaction::with(['user', 'branch'])
            ->latest()
            ->limit(5)
            ->get();

        // Best Selling Products (Current Month, Top 5)
        $bestSellers = TransactionItem::select(
                'product_id',
                DB::raw('SUM(quantity) as total_sold'),
                DB::raw('SUM(subtotal) as total_revenue')
            )
            ->whereHas('transaction', function ($q) use ($monthStart, $monthEnd) {
                $q->whereBetween('created_at', [$monthStart, $monthEnd])
                  ->where('order_status', 'Sudah')
                  ->where('payment_status', 'Paid');
            })
            ->groupBy('product_id')
            ->orderByDesc('total_sold')
            ->limit(5)
            ->with(['product:id,name,selling_price,image_path'])
            ->get();

        // Low Stock Raw Materials
        $lowStockMaterials = RawMaterial::with('branch')
            ->whereColumn('stock', '<=', 'low_stock_threshold')
            ->orderBy('stock', 'asc')
            ->get(['id', 'name', 'stock', 'sku', 'unit', 'low_stock_threshold', 'branch_id']);

        // Revenue vs Expenses (Last 7 Days, 2 aggregated queries)
        $series = $this->reports->dailySeries(Carbon::today()->subDays(6), Carbon::today());
        $chartLabels = $series['days'];
        $revenueChartData = $series['revenueData'];
        $expenseChartData = $series['expenseData'];

        return view('dashboard', compact(
            'todayRevenue', 'totalOrdersToday', 'todayNetProfit', 'todayExpenses', 'pendingOrdersToday',
            'monthlyRevenue', 'monthlyOrdersCount', 'monthlyNetProfit', 'monthlyExpenses', 'averageOrderValue',
            'paymentSplit', 'salesByCategory', 'hourlyPattern', 'recentTransactions',
            'bestSellers', 'lowStockMaterials', 'chartLabels', 'revenueChartData', 'expenseChartData',
            'todayBurgersSold', 'monthlyBurgersSold', 'averageBurgersPerDay'
        ));
    }
}
