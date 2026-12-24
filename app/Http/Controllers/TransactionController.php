<?php

namespace App\Http\Controllers;

use App\Exceptions\IdempotencyConflictException;
use App\Models\Product;
use App\Models\Transaction;
use App\Services\CheckoutService;
use App\Services\ReceiptService;
use Illuminate\Http\Request;

class TransactionController extends Controller
{
    public function __construct(
        private readonly CheckoutService $checkout,
        private readonly ReceiptService $receipts
    ) {
    }

    public function index(Request $request)
    {
        $query = Transaction::with(['items.product', 'items.addons', 'user', 'voucher', 'branch']);

        if ($request->filled('search')) {
            $search = $request->search;
            $query->where(function ($q) use ($search) {
                $q->where('invoice_number', 'like', '%' . $search . '%')
                  ->orWhere('customer_name', 'like', '%' . $search . '%');
            });
        }

        if ($request->filled('payment_method')) {
            $query->where('payment_method', $request->payment_method);
        }

        if ($request->filled('status')) {
            $query->where('order_status', $request->status);
        }

        if ($request->filled('source')) {
            if ($request->source === 'POS') {
                $query->where('is_imported', false);
            } elseif ($request->source === 'Imported') {
                $query->where('is_imported', true);
            }
        }

        if ($request->filled('date_from')) {
            $query->where('created_at', '>=', $request->date_from . ' 00:00:00');
        }
        if ($request->filled('date_to')) {
            $query->where('created_at', '<=', $request->date_to . ' 23:59:59');
        }

        if ($request->filled('period')) {
            $now = now();
            match ($request->period) {
                'today' => $query->whereBetween('created_at', [$now->copy()->startOfDay(), $now->copy()->endOfDay()]),
                '7days' => $query->where('created_at', '>=', $now->copy()->subDays(7)->startOfDay()),
                '30days' => $query->where('created_at', '>=', $now->copy()->subDays(30)->startOfDay()),
                default => null,
            };
        }

        $summaryRevenue = (clone $query)->sum('total_amount');
        $summaryCount = (clone $query)->count();
        $summaryAvg = $summaryCount > 0 ? $summaryRevenue / $summaryCount : 0;

        $transactions = $query->latest()->paginate(15)->withQueryString();

        return view('transactions.index', compact(
            'transactions',
            'summaryRevenue',
            'summaryCount',
            'summaryAvg'
        ));
    }

    public function show(Transaction $transaction)
    {
        $transaction->load(['items.product', 'items.variations', 'items.addons', 'user', 'voucher']);

        return response()->json([
            'id' => $transaction->id,
            'invoice_number' => $transaction->invoice_number,
            'customer_name' => $transaction->customer_name,
            'created_at' => $transaction->created_at->format('d M Y, H:i'),
            'cashier' => $transaction->user->name ?? '-',
            'order_channel' => $transaction->order_channel ?? 'pos',
            'payment_method' => $transaction->payment_method,
            'payment_status' => $transaction->payment_status,
            'order_status' => $transaction->order_status,
            'is_imported' => $transaction->is_imported,
            'subtotal' => $transaction->subtotal,
            'discount_type' => $transaction->discount_type,
            'discount_value' => $transaction->discount_value,
            'discount_amount' => $transaction->discount_amount,
            'voucher_code' => $transaction->voucher->code ?? null,
            'voucher_discount_amount' => $transaction->voucher_discount_amount,
            'net_sales' => $transaction->net_sales,
            'tax_rate' => $transaction->tax_rate,
            'tax_amount' => $transaction->tax_amount,
            'total_amount' => $transaction->total_amount,
            'cash_received' => $transaction->cash_received,
            'change_amount' => $transaction->change_amount,
            'items' => $transaction->items->map(fn ($item) => [
                'product_name' => $item->product->name ?? 'Deleted Product',
                'quantity' => $item->quantity,
                'price' => $item->price,
                'cost_price' => $item->cost_price,
                'subtotal' => $item->subtotal,
                'notes' => $item->notes,
                'variations' => $item->variations->map(fn ($var) => [
                    'group' => $var->variation_name,
                    'option' => $var->option_name,
                    'cost_modifier' => $var->cost_modifier,
                ]),
                'addons' => $item->addons->map(fn ($addon) => [
                    'name' => $addon->addon_name,
                    'price' => $addon->selling_price,
                    'quantity' => $addon->quantity,
                ]),
            ]),
        ]);
    }

    public function updateStatus(Transaction $transaction)
    {
        try {
            $this->checkout->markOrderComplete($transaction, (int) auth()->id());
            return back()->with('success', "Order {$transaction->invoice_number} marked as Completed.");
        } catch (\RuntimeException $e) {
            return back()->with('error', $e->getMessage());
        }
    }

    public function confirmPayment(Request $request, Transaction $transaction)
    {
        $request->validate([
            'payment_reference' => 'nullable|string|max:120',
        ]);

        try {
            $this->checkout->confirmPayment($transaction, $request->input('payment_reference'), (int) auth()->id());
            return response()->json([
                'success' => true,
                'message' => "Payment for {$transaction->invoice_number} confirmed.",
            ]);
        } catch (\RuntimeException $e) {
            return response()->json([
                'success' => false,
                'message' => $e->getMessage(),
            ], 422);
        }
    }

    public function store(Request $request)
    {
        $validated = $request->validate([
            'payment_method' => 'required|in:Cash,QRIS',
            'idempotency_key' => 'nullable|string|max:64',
            'cash_received' => 'nullable|numeric|min:0',
            'order_channel' => 'nullable|string|in:pos,dine_in,takeaway,gofood,grabfood,shopeefood',
            'platform_commission_amount' => 'nullable|numeric|min:0',
            'cart' => 'required|array|min:1',
            'cart.*.id' => 'required|integer',
            'cart.*.quantity' => 'required|integer|min:1',
            'cart.*.notes' => 'nullable|string|max:255',
            'cart.*.variations' => 'nullable|array',
            'cart.*.addons' => 'nullable|array',
            'cart.*.addons.*.id' => 'required_with:cart.*.addons|integer',
            'cart.*.addons.*.quantity' => 'required_with:cart.*.addons|integer|min:1',
            'apply_tax' => 'boolean',
            'discount_type' => 'nullable|in:percentage,nominal',
            'discount_value' => 'nullable|numeric|min:0',
            'voucher_code' => 'nullable|string|max:64',
            'customer_name' => 'nullable|string|max:20',
        ]);

        // Also accept Idempotency-Key HTTP header
        if (empty($validated['idempotency_key']) && $request->hasHeader('Idempotency-Key')) {
            $validated['idempotency_key'] = substr((string) $request->header('Idempotency-Key'), 0, 64);
        }

        $branchId = (int) session('current_branch_id');
        if ($branchId <= 0) {
            return response()->json([
                'success' => false,
                'message' => 'Harap pilih cabang spesifik sebelum melakukan transaksi.',
            ], 403);
        }

        try {
            $result = $this->checkout->checkout($validated, $branchId, (int) auth()->id());
            $transaction = $result['transaction'];

            return response()->json([
                'success' => true,
                'replayed' => $result['replayed'],
                'message' => $result['replayed']
                    ? 'Transaksi duplikat dicegah (idempotency replay).'
                    : 'Transaction completed successfully.',
                'data' => [
                    'transaction_id' => $transaction->id,
                    'invoice_number' => $transaction->invoice_number,
                    'total_amount' => (float) $transaction->total_amount,
                    'cash_received' => $transaction->cash_received !== null ? (float) $transaction->cash_received : null,
                    'change_amount' => $transaction->change_amount !== null ? (float) $transaction->change_amount : null,
                    'payment_method' => $transaction->payment_method,
                    'payment_status' => $transaction->payment_status,
                ],
            ]);
        } catch (IdempotencyConflictException $e) {
            return response()->json([
                'success' => false,
                'message' => $e->getMessage(),
            ], 409);
        } catch (\Throwable $e) {
            \Log::error('Transaction Error: ' . $e->getMessage(), [
                'branch_id' => $branchId,
                'user_id' => auth()->id(),
            ]);

            return response()->json([
                'success' => false,
                'message' => $e->getMessage(),
            ], 422);
        }
    }

    public function showReceipt(Transaction $transaction)
    {
        $transaction->load(['items.product', 'items.variations', 'items.addons', 'user', 'branch']);
        return view('pos.receipt', compact('transaction'));
    }

    public function receiptData(Transaction $transaction)
    {
        return response()->json($this->receipts->buildPayload($transaction));
    }

    public function importForm()
    {
        $products = Product::orderBy('name')->get();
        return view('transactions.import', compact('products'));
    }

    public function importStore(Request $request)
    {
        $validated = $request->validate([
            'transaction_date' => 'required|date|before_or_equal:today',
            'payment_method' => 'required|in:Cash,QRIS',
            'order_channel' => 'nullable|string|in:pos,dine_in,takeaway,gofood,grabfood,shopeefood',
            'platform_commission_amount' => 'nullable|numeric|min:0',
            'cart' => 'required|array|min:1',
            'cart.*.id' => 'required|integer',
            'cart.*.quantity' => 'required|integer|min:1',
            'cart.*.custom_price' => 'required|numeric|min:0',
            'cart.*.notes' => 'nullable|string|max:255',
            'apply_tax' => 'boolean',
            'discount_type' => 'nullable|in:percentage,nominal',
            'discount_value' => 'nullable|numeric|min:0',
            'notes' => 'nullable|string|max:1000',
        ]);

        $branchId = (int) session('current_branch_id');
        if ($branchId <= 0) {
            return response()->json([
                'success' => false,
                'message' => 'Harap pilih cabang spesifik sebelum mengimpor transaksi.',
            ], 403);
        }

        try {
            $transaction = $this->checkout->importHistorical($validated, $branchId, (int) auth()->id());

            return response()->json([
                'success' => true,
                'message' => 'Historical transaction imported successfully.',
                'invoice_number' => $transaction->invoice_number,
                'transaction_id' => $transaction->id,
            ]);
        } catch (\Throwable $e) {
            return response()->json([
                'success' => false,
                'message' => $e->getMessage(),
            ], 400);
        }
    }

    public function destroy(Request $request, Transaction $transaction)
    {
        $reason = trim((string) $request->input('reason', 'Dihapus/void oleh Owner melalui Riwayat Transaksi'));

        try {
            $voided = $this->checkout->voidTransaction($transaction, $reason, (int) auth()->id());

            return response()->json([
                'success' => true,
                'message' => "Transaction {$voided->invoice_number} voided and stock restored.",
            ]);
        } catch (\Throwable $e) {
            return response()->json([
                'success' => false,
                'message' => $e->getMessage(),
            ], 422);
        }
    }
}
