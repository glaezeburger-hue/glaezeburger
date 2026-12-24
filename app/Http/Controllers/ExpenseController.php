<?php

namespace App\Http\Controllers;

use App\Models\Expense;
use App\Models\ExpenseCategory;
use App\Models\RawMaterial;
use App\Models\Wastage;
use App\Services\ExpenseService;
use Illuminate\Http\Request;

class ExpenseController extends Controller
{
    public function __construct(private readonly ExpenseService $expenses)
    {
        $this->middleware(function ($request, $next) {
            if (in_array($request->method(), ['POST', 'PUT', 'PATCH', 'DELETE']) && !session('current_branch_id')) {
                if ($request->ajax() || $request->wantsJson()) {
                    return response()->json(['message' => 'Harap pilih cabang spesifik sebelum melakukan perubahan data.'], 403);
                }
                return back()->with('error', 'Harap pilih cabang spesifik sebelum melakukan perubahan data.');
            }
            return $next($request);
        })->only(['store', 'update', 'destroy', 'storeWastage', 'destroyWastage', 'storeCategory']);
    }

    public function index(Request $request)
    {
        $query = Expense::with(['category', 'user', 'restockItems.rawMaterial']);

        if ($request->filled('category_id')) {
            $query->where('expense_category_id', $request->category_id);
        }

        if ($request->filled('date_from')) {
            $query->where('expense_date', '>=', $request->date_from);
        }

        if ($request->filled('date_to')) {
            $query->where('expense_date', '<=', $request->date_to);
        }

        if ($request->filled('search')) {
            $query->where('description', 'like', '%' . $request->search . '%');
        }

        $totalPeriod = (clone $query)->sum('amount');
        $expenses = $query->latest('expense_date')->latest()->paginate(15)->withQueryString();
        $categories = ExpenseCategory::orderBy('name')->get();
        $rawMaterials = RawMaterial::orderBy('name')->get();

        $monthStart = now()->startOfMonth()->toDateString();
        $monthEnd = now()->endOfMonth()->toDateString();
        $totalMonth = Expense::whereBetween('expense_date', [$monthStart, $monthEnd])->sum('amount');

        $restockCategoryIds = ExpenseCategory::where('is_restock', true)->pluck('id');
        $restockCurrentMonth = $restockCategoryIds->isEmpty()
            ? 0
            : Expense::whereIn('expense_category_id', $restockCategoryIds)
                ->whereBetween('expense_date', [$monthStart, $monthEnd])
                ->sum('amount');

        return view('expenses.index', compact(
            'expenses',
            'categories',
            'rawMaterials',
            'totalPeriod',
            'totalMonth',
            'restockCurrentMonth'
        ));
    }

    public function store(Request $request)
    {
        $validated = $request->validate([
            'expense_category_id' => 'required|exists:expense_categories,id',
            'description' => 'required|string|max:255',
            'amount' => 'required|numeric|min:0',
            'expense_date' => 'required|date',
            'payment_method' => 'required|in:Cash,Transfer,QRIS',
            'receipt' => 'nullable|image|max:2048',
            'notes' => 'nullable|string',
            'restock_items' => 'nullable|array',
            'restock_items.*.raw_material_id' => 'nullable|exists:raw_materials,id',
            'restock_items.*.quantity' => 'nullable|numeric|min:0.01',
            'restock_items.*.unit_cost' => 'nullable|numeric|min:0',
        ]);

        try {
            $this->expenses->create(
                $validated,
                (int) session('current_branch_id'),
                (int) auth()->id(),
                $request->file('receipt')
            );

            return redirect()->route('expenses.index')->with('success', 'Expense recorded successfully.');
        } catch (\Throwable $e) {
            return back()->with('error', 'Error recording expense: ' . $e->getMessage())->withInput();
        }
    }

    public function update(Request $request, Expense $expense)
    {
        $validated = $request->validate([
            'expense_category_id' => 'required|exists:expense_categories,id',
            'description' => 'required|string|max:255',
            'amount' => 'required|numeric|min:0',
            'expense_date' => 'required|date',
            'payment_method' => 'required|in:Cash,Transfer,QRIS',
            'receipt' => 'nullable|image|max:2048',
            'notes' => 'nullable|string',
            'restock_items' => 'nullable|array',
            'restock_items.*.raw_material_id' => 'nullable|exists:raw_materials,id',
            'restock_items.*.quantity' => 'nullable|numeric|min:0.01',
            'restock_items.*.unit_cost' => 'nullable|numeric|min:0',
        ]);

        try {
            $this->expenses->update(
                $expense,
                $validated,
                (int) auth()->id(),
                $request->file('receipt')
            );

            return redirect()->route('expenses.index')->with('success', 'Expense updated successfully.');
        } catch (\Throwable $e) {
            return back()->with('error', 'Error updating expense: ' . $e->getMessage())->withInput();
        }
    }

    public function destroy(Expense $expense)
    {
        try {
            $this->expenses->delete($expense, (int) auth()->id());
            return redirect()->route('expenses.index')->with('success', 'Expense deleted successfully.');
        } catch (\Throwable $e) {
            return back()->with('error', 'Error deleting expense: ' . $e->getMessage());
        }
    }

    public function wastageIndex(Request $request)
    {
        $query = Wastage::with(['rawMaterial', 'user']);

        if ($request->filled('date_from')) {
            $query->where('wastage_date', '>=', $request->date_from);
        }

        if ($request->filled('date_to')) {
            $query->where('wastage_date', '<=', $request->date_to);
        }

        $wastages = $query->latest('wastage_date')->latest()->paginate(15)->withQueryString();
        $rawMaterials = RawMaterial::orderBy('name')->get();

        $monthStart = now()->startOfMonth()->toDateString();
        $monthEnd = now()->endOfMonth()->toDateString();
        $wastageCurrentMonth = Wastage::whereBetween('wastage_date', [$monthStart, $monthEnd])->count();

        return view('expenses.wastages', compact('wastages', 'rawMaterials', 'wastageCurrentMonth'));
    }

    public function storeWastage(Request $request)
    {
        $validated = $request->validate([
            'raw_material_id' => 'required|exists:raw_materials,id',
            'quantity' => 'required|numeric|min:0.01',
            'reason' => 'required|in:expired,damaged,spillage,other',
            'description' => 'nullable|string|max:255',
            'wastage_date' => 'required|date',
        ]);

        try {
            $this->expenses->createWastage($validated, (int) session('current_branch_id'), (int) auth()->id());
            return redirect()->route('wastages.index')->with('success', 'Wastage recorded successfully.');
        } catch (\Throwable $e) {
            return back()->with('error', 'Error recording wastage: ' . $e->getMessage())->withInput();
        }
    }

    public function destroyWastage(Wastage $wastage)
    {
        $this->expenses->deleteWastage($wastage, (int) auth()->id());
        return redirect()->route('wastages.index')->with('success', 'Wastage deleted successfully.');
    }

    public function categories()
    {
        return response()->json(ExpenseCategory::orderBy('name')->get());
    }

    public function storeCategory(Request $request)
    {
        $validated = $request->validate([
            'name' => 'required|string|unique:expense_categories,name',
            'icon' => 'nullable|string',
            'is_restock' => 'boolean',
        ]);

        $category = ExpenseCategory::create($validated);
        return response()->json([
            'success' => true,
            'category' => $category,
            'message' => 'Category added successfully.',
        ]);
    }
}
