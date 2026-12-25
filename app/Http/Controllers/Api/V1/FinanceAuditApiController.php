<?php

namespace App\Http\Controllers\Api\V1;

use App\Http\Resources\Api\V1\AuditLogResource;
use App\Http\Resources\Api\V1\ExpenseResource;
use App\Models\AuditLog;
use App\Models\Expense;
use App\Models\ExpenseCategory;
use App\Models\RawMaterial;
use App\Models\Transaction;
use App\Models\Wastage;
use App\Services\ExpenseService;
use App\Services\FinanceReportService;
use Carbon\Carbon;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Symfony\Component\HttpFoundation\StreamedResponse;

class FinanceAuditApiController extends ApiController
{
    public function dashboardSummary(Request $request, FinanceReportService $reports): JsonResponse
    {
        $today = Carbon::today();
        $todaySummary = $reports->summarize($today->copy()->startOfDay(), $today->copy()->endOfDay());
        $monthSummary = $reports->summarize(Carbon::now()->startOfMonth(), Carbon::now()->endOfDay());

        $pendingOrdersToday = Transaction::whereBetween('created_at', [$today->copy()->startOfDay(), $today->copy()->endOfDay()])
            ->where('order_status', 'Belum')
            ->where('payment_status', '!=', 'Voided')
            ->count();

        $lowStockCount = RawMaterial::whereColumn('stock', '<=', 'low_stock_threshold')->count();

        return $this->ok([
            'today' => $todaySummary,
            'this_month' => $monthSummary,
            'pending_orders_today' => $pendingOrdersToday,
            'low_stock_materials_count' => $lowStockCount,
            'payment_split_today' => $reports->paymentSplit($today->copy()->startOfDay(), $today->copy()->endOfDay()),
            'hourly_pattern_today' => $reports->hourlyPattern($today),
            'last_7_days' => $reports->dailySeries(Carbon::today()->subDays(6), Carbon::today()),
        ]);
    }

    public function financeOverview(Request $request, FinanceReportService $reports): JsonResponse
    {
        $period = (string) $request->query('period', 'this_month');
        [$startDate, $endDate] = $reports->resolvePeriod($period, $request->query('date_from'), $request->query('date_to'));

        $summary = $reports->summarize($startDate, $endDate);
        $restockExpenses = $reports->restockExpenses($startDate, $endDate);
        $expensesByCategory = $reports->operatingExpensesByCategory($startDate, $endDate)
            ->map(fn ($e) => [
                'category_id' => (int) $e->expense_category_id,
                'category_name' => $e->category->name ?? 'Lain-lain',
                'total' => round((float) $e->total, 2),
            ])
            ->sortByDesc('total')
            ->values();

        $prevRange = $reports->resolvePreviousPeriod($period, $startDate, $endDate);
        $previousPeriod = $prevRange ? [
            'start_date' => $prevRange[0]->toDateString(),
            'end_date' => $prevRange[1]->toDateString(),
            'summary' => $reports->summarize($prevRange[0], $prevRange[1]),
        ] : null;

        return $this->ok([
            'period' => $period,
            'start_date' => $startDate->copy()->setTimezone('Asia/Jakarta')->toIso8601String(),
            'end_date' => $endDate->copy()->setTimezone('Asia/Jakarta')->toIso8601String(),
            'start_date_local' => $startDate->toDateString(),
            'end_date_local' => $endDate->toDateString(),
            'summary' => $summary,
            'restock_expenses' => $restockExpenses,
            'total_cash_out' => round($summary['operating_expenses'] + $restockExpenses, 2),
            'previous_period' => $previousPeriod,
            'payment_split' => $reports->paymentSplit($startDate, $endDate),
            'payment_split_detailed' => $reports->paymentSplitDetailed($startDate, $endDate),
            'channel_split' => $reports->channelSplit($startDate, $endDate),
            'top_products' => $reports->topProducts($startDate, $endDate, 8),
            'expenses_by_category' => $expensesByCategory,
            'trend_series' => $reports->trendSeries($startDate, $endDate),
            'daily_series' => $startDate->diffInDays($endDate) <= 31 ? $reports->dailySeries($startDate, $endDate) : null,
        ]);
    }

    public function profitLoss(Request $request, FinanceReportService $reports): JsonResponse
    {
        $period = (string) $request->query('period', 'this_month');
        [$startDate, $endDate] = $reports->resolvePeriod($period, $request->query('date_from'), $request->query('date_to'));

        $summary = $reports->summarize($startDate, $endDate);
        $restockExpenses = $reports->restockExpenses($startDate, $endDate);
        $operatingExpenses = $reports->operatingExpensesByCategory($startDate, $endDate)
            ->map(fn ($e) => [
                'category_id' => (int) $e->expense_category_id,
                'category_name' => $e->category->name ?? 'Lain-lain',
                'total' => round((float) $e->total, 2),
            ])
            ->sortByDesc('total')
            ->values();

        $netSales = (float) $summary['net_sales'];
        $pct = fn (float $val) => $netSales > 0 ? round(($val / $netSales) * 100, 1) : 0.0;

        $prevRange = $reports->resolvePreviousPeriod($period, $startDate, $endDate);
        $prevSummary = $prevRange ? $reports->summarize($prevRange[0], $prevRange[1]) : null;
        $previousPeriod = $prevRange ? [
            'start_date' => $prevRange[0]->toDateString(),
            'end_date' => $prevRange[1]->toDateString(),
            'order_count' => $prevSummary['order_count'],
            'gross_sales' => $prevSummary['gross_sales'],
            'discounts' => $prevSummary['discounts'],
            'net_sales' => $prevSummary['net_sales'],
            'cogs' => $prevSummary['cogs'],
            'wastage_loss' => $prevSummary['wastage_loss'],
            'gross_profit' => $prevSummary['gross_profit'],
            'operating_expenses' => $prevSummary['operating_expenses'],
            'net_profit' => $prevSummary['net_profit'],
        ] : null;

        return $this->ok([
            'period' => $period,
            'start_date' => $startDate->toDateString(),
            'end_date' => $endDate->toDateString(),
            'order_count' => $summary['order_count'],
            'average_order_value' => $summary['average_order_value'],
            'gross_sales' => $summary['gross_sales'],
            'discounts' => $summary['discounts'],
            'net_sales' => $summary['net_sales'],
            'tax_collected' => $summary['tax_collected'],
            'platform_commission' => $summary['platform_commission'],
            'gross_receipts_incl_tax' => $summary['gross_receipts_incl_tax'],
            'cogs' => $summary['cogs'],
            'wastage_loss' => $summary['wastage_loss'],
            'gross_profit' => $summary['gross_profit'],
            'operating_expenses' => $operatingExpenses,
            'total_operating_expenses' => $summary['operating_expenses'],
            'restock_expenses' => $restockExpenses,
            'net_profit' => $summary['net_profit'],
            'cogs_pct' => $pct((float) $summary['cogs']),
            'opex_pct' => $pct((float) $summary['operating_expenses']),
            'gross_margin_pct' => $pct((float) $summary['gross_profit']),
            'net_margin_pct' => $pct((float) $summary['net_profit']),
            'previous_period' => $previousPeriod,
            'channel_split' => $reports->channelSplit($startDate, $endDate),
            'wastage_by_reason' => $reports->wastageByReason($startDate, $endDate),
        ]);
    }

    public function expenseCategories(): JsonResponse
    {
        $categories = ExpenseCategory::orderBy('name')->get(['id', 'name', 'icon', 'is_restock']);
        return $this->ok($categories);
    }

    public function storeExpenseCategory(Request $request): JsonResponse
    {
        $validated = $request->validate([
            'name' => 'required|string|max:100|unique:expense_categories,name',
            'icon' => 'nullable|string|max:50',
            'is_restock' => 'boolean',
        ]);

        $category = ExpenseCategory::create([
            'name' => $validated['name'],
            'icon' => $validated['icon'] ?? 'receipt',
            'is_restock' => $request->boolean('is_restock'),
        ]);

        return $this->ok([
            'id' => (int) $category->id,
            'name' => $category->name,
            'icon' => $category->icon,
            'is_restock' => (bool) $category->is_restock,
        ], 'Kategori pengeluaran berhasil ditambahkan.', null, 201);
    }

    public function expenses(Request $request): JsonResponse
    {
        $query = Expense::with(['category', 'user', 'restockItems.rawMaterial']);

        if ($request->filled('category_id')) {
            $query->where('expense_category_id', (int) $request->category_id);
        }

        if ($request->filled('date_from') || $request->filled('date_to')) {
            $from = $request->filled('date_from') ? $request->date_from : '2000-01-01';
            $to = $request->filled('date_to') ? $request->date_to : now()->toDateString();
            $query->whereBetween('expense_date', [$from, $to]);
        }

        return $this->paginated($query->latest('expense_date')->latest('id')->paginate($this->perPage($request)), ExpenseResource::class);
    }

    public function storeExpense(Request $request, ExpenseService $service): JsonResponse
    {
        $branchId = $this->resolveBranchId($request);
        if (!$branchId) {
            return $this->fail('Pilih cabang spesifik untuk mencatat pengeluaran.', 422);
        }

        $validated = $request->validate([
            'expense_category_id' => 'required|exists:expense_categories,id',
            'description' => 'required|string|max:255',
            'amount' => 'required|numeric|min:0',
            'expense_date' => 'required|date',
            'payment_method' => 'required|in:Cash,Transfer,QRIS',
            'notes' => 'nullable|string',
            'restock_items' => 'nullable|array',
            'restock_items.*.raw_material_id' => 'nullable|exists:raw_materials,id',
            'restock_items.*.quantity' => 'nullable|numeric|min:0.01',
            'restock_items.*.unit_cost' => 'nullable|numeric|min:0',
        ]);

        try {
            $expense = $service->create($validated, $branchId, (int) $request->user()->id, $request->file('receipt'));
            return $this->ok((new ExpenseResource($expense))->resolve(), 'Pengeluaran berhasil dicatat.', null, 201);
        } catch (\RuntimeException $e) {
            return $this->fail($e->getMessage(), 422);
        }
    }

    public function updateExpense(Request $request, Expense $expense, ExpenseService $service): JsonResponse
    {
        $validated = $request->validate([
            'expense_category_id' => 'required|exists:expense_categories,id',
            'description' => 'required|string|max:255',
            'amount' => 'required|numeric|min:0',
            'expense_date' => 'required|date',
            'payment_method' => 'required|in:Cash,Transfer,QRIS',
            'notes' => 'nullable|string',
            'restock_items' => 'nullable|array',
            'restock_items.*.raw_material_id' => 'nullable|exists:raw_materials,id',
            'restock_items.*.quantity' => 'nullable|numeric|min:0.01',
            'restock_items.*.unit_cost' => 'nullable|numeric|min:0',
        ]);

        try {
            $updated = $service->update($expense, $validated, (int) $request->user()->id, $request->file('receipt'));
            return $this->ok((new ExpenseResource($updated))->resolve(), 'Pengeluaran berhasil diperbarui.');
        } catch (\RuntimeException $e) {
            return $this->fail($e->getMessage(), 422);
        }
    }

    public function destroyExpense(Request $request, Expense $expense, ExpenseService $service): JsonResponse
    {
        $service->delete($expense, (int) $request->user()->id);
        return $this->ok(null, 'Pengeluaran berhasil dihapus.');
    }

    public function wastages(Request $request): JsonResponse
    {
        $query = Wastage::with(['rawMaterial', 'user']);

        if ($request->filled('date_from') || $request->filled('date_to')) {
            $from = $request->filled('date_from') ? $request->date_from : '2000-01-01';
            $to = $request->filled('date_to') ? $request->date_to : now()->toDateString();
            $query->whereBetween('wastage_date', [$from, $to]);
        }

        $paginator = $query->latest('wastage_date')->latest('id')->paginate($this->perPage($request));
        $data = collect($paginator->items())->map(fn (Wastage $w) => [
            'id' => (int) $w->id,
            'branch_id' => (int) $w->branch_id,
            'raw_material_id' => (int) $w->raw_material_id,
            'raw_material_name' => $w->rawMaterial?->name,
            'user_name' => $w->user?->name,
            'quantity' => (float) $w->quantity,
            'unit_cost' => (float) $w->unit_cost,
            'total_loss' => round((float) $w->quantity * (float) $w->unit_cost, 2),
            'reason' => $w->reason,
            'description' => $w->description,
            'wastage_date' => $w->wastage_date?->toDateString(),
            'created_at' => $w->created_at?->copy()->setTimezone('Asia/Jakarta')->toIso8601String(),
        ])->all();

        return $this->ok($data, 'OK', [
            'current_page' => $paginator->currentPage(),
            'last_page' => $paginator->lastPage(),
            'per_page' => $paginator->perPage(),
            'total' => $paginator->total(),
            'from' => $paginator->firstItem(),
            'to' => $paginator->lastItem(),
        ]);
    }

    public function storeWastage(Request $request, ExpenseService $service): JsonResponse
    {
        $branchId = $this->resolveBranchId($request);
        if (!$branchId) {
            return $this->fail('Pilih cabang spesifik untuk mencatat wastage.', 422);
        }

        $validated = $request->validate([
            'raw_material_id' => 'required|exists:raw_materials,id',
            'quantity' => 'required|numeric|min:0.01',
            'reason' => 'required|in:expired,damaged,spillage,other',
            'description' => 'nullable|string|max:255',
            'wastage_date' => 'required|date',
        ]);

        $wastage = $service->createWastage($validated, $branchId, (int) $request->user()->id);
        return $this->ok(['id' => (int) $wastage->id, 'unit_cost' => (float) $wastage->unit_cost], 'Wastage berhasil dicatat.', null, 201);
    }

    public function destroyWastage(Request $request, Wastage $wastage, ExpenseService $service): JsonResponse
    {
        $service->deleteWastage($wastage, (int) $request->user()->id);
        return $this->ok(null, 'Wastage berhasil dihapus.');
    }

    public function auditLogs(Request $request): JsonResponse
    {
        $branchId = $this->resolveBranchId($request);
        $query = AuditLog::with('user');

        if ($branchId !== null) {
            $query->where('branch_id', $branchId);
        }

        if ($request->filled('action')) {
            $query->where('action', 'like', '%' . $request->action . '%');
        }

        if ($request->filled('search')) {
            $term = trim((string) $request->search);
            $query->where(function ($q) use ($term) {
                $q->where('action', 'like', "%{$term}%")
                  ->orWhere('auditable_type', 'like', "%{$term}%")
                  ->orWhereHas('user', fn ($uq) => $uq->where('name', 'like', "%{$term}%"));
            });
        }

        if ($request->filled('date_from') || $request->filled('date_to')) {
            $from = $request->filled('date_from') ? Carbon::parse($request->date_from)->startOfDay() : Carbon::createFromTimestamp(0);
            $to = $request->filled('date_to') ? Carbon::parse($request->date_to)->endOfDay() : now()->endOfDay();
            $query->whereBetween('created_at', [$from, $to]);
        }

        return $this->paginated($query->latest('created_at')->latest('id')->paginate($this->perPage($request, 20)), AuditLogResource::class);
    }

    public function export(Request $request, FinanceReportService $reports): StreamedResponse
    {
        $period = (string) $request->query('period', ($request->filled('date_from') || $request->filled('date_to')) ? 'custom' : 'this_month');
        [$from, $to] = $reports->resolvePeriod($period, $request->query('date_from'), $request->query('date_to'));

        $rows = Transaction::whereBetween('created_at', [$from, $to])
            ->orderBy('created_at')
            ->get(['invoice_number', 'created_at', 'order_channel', 'payment_method', 'payment_status', 'order_status', 'subtotal', 'discount_amount', 'voucher_discount_amount', 'net_sales', 'tax_amount', 'total_amount']);

        $filename = 'glaeze_transactions_' . $from->format('Ymd') . '_' . $to->format('Ymd') . '.csv';

        return response()->streamDownload(function () use ($rows) {
            $out = fopen('php://output', 'w');
            fputcsv($out, ['invoice_number', 'created_at', 'order_channel', 'payment_method', 'payment_status', 'order_status', 'subtotal', 'discount_amount', 'voucher_discount_amount', 'net_sales', 'tax_amount', 'total_amount']);
            foreach ($rows as $row) {
                fputcsv($out, [
                    $row->invoice_number,
                    $row->created_at?->copy()->setTimezone('Asia/Jakarta')->toIso8601String(),
                    $row->order_channel,
                    $row->payment_method,
                    $row->payment_status,
                    $row->order_status,
                    $row->subtotal,
                    $row->discount_amount,
                    $row->voucher_discount_amount,
                    $row->net_sales,
                    $row->tax_amount,
                    $row->total_amount,
                ]);
            }
            fclose($out);
        }, $filename, ['Content-Type' => 'text/csv; charset=UTF-8']);
    }
}
