<?php

namespace App\Http\Controllers\Api\V1;

use App\Http\Resources\Api\V1\TransactionResource;
use App\Models\Transaction;
use App\Services\CheckoutService;
use App\Services\ReceiptService;
use Carbon\Carbon;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;

class TransactionApiController extends ApiController
{
    public function index(Request $request): JsonResponse
    {
        $query = Transaction::withTrashed()->with(['items.product', 'items.variations', 'items.addons', 'user', 'voidedBy', 'voucher']);

        if ($request->filled('search')) {
            $search = (string) $request->search;
            $query->where(function ($q) use ($search) {
                $q->where('invoice_number', 'like', '%' . $search . '%')
                  ->orWhere('customer_name', 'like', '%' . $search . '%');
            });
        }

        if ($request->filled('payment_method')) {
            $query->where('payment_method', $request->payment_method);
        }

        if ($request->filled('payment_status')) {
            $query->where('payment_status', $request->payment_status);
        }

        if ($request->filled('order_status')) {
            $query->where('order_status', $request->order_status);
        }

        if ($request->filled('order_channel')) {
            $query->where('order_channel', $request->order_channel);
        }

        if ($request->filled('date_from') || $request->filled('date_to')) {
            $from = $request->filled('date_from')
                ? Carbon::parse($request->date_from)->startOfDay()
                : Carbon::createFromTimestamp(0);
            $to = $request->filled('date_to')
                ? Carbon::parse($request->date_to)->endOfDay()
                : now()->endOfDay();
            $query->whereBetween('created_at', [$from, $to]);
        }

        $paginator = $query->latest()->paginate($this->perPage($request));

        return $this->paginated($paginator, TransactionResource::class);
    }

    public function show(int $transaction): JsonResponse
    {
        $tx = Transaction::withTrashed()
            ->with(['items.product', 'items.variations', 'items.addons', 'user', 'voidedBy', 'voucher'])
            ->findOrFail($transaction);

        return $this->ok((new TransactionResource($tx))->resolve());
    }

    public function receiptData(int $transaction, ReceiptService $receipts): JsonResponse
    {
        $tx = Transaction::withTrashed()->findOrFail($transaction);
        return $this->ok($receipts->buildPayload($tx));
    }

    public function confirmPayment(Request $request, Transaction $transaction, CheckoutService $checkout): JsonResponse
    {
        $validated = $request->validate([
            'payment_reference' => 'nullable|string|max:120',
        ]);

        try {
            $updated = $checkout->confirmPayment($transaction, $validated['payment_reference'] ?? null, (int) $request->user()->id);
            return $this->ok((new TransactionResource($updated))->resolve(), 'Pembayaran berhasil dikonfirmasi.');
        } catch (\RuntimeException $e) {
            return $this->fail($e->getMessage(), 422);
        }
    }

    public function void(Request $request, Transaction $transaction, CheckoutService $checkout): JsonResponse
    {
        $validated = $request->validate([
            'reason' => 'required|string|max:255',
        ]);

        try {
            $voided = $checkout->voidTransaction($transaction, $validated['reason'], (int) $request->user()->id);
            return $this->ok((new TransactionResource($voided))->resolve(), "Transaksi {$voided->invoice_number} berhasil di-void.");
        } catch (\RuntimeException $e) {
            return $this->fail($e->getMessage(), 422);
        }
    }

    public function import(Request $request, CheckoutService $checkout): JsonResponse
    {
        $branchId = $this->resolveBranchId($request);
        if (!$branchId) {
            return $this->fail('Pilih cabang spesifik untuk import transaksi historis.', 422);
        }

        $validated = $request->validate([
            'idempotency_key' => 'nullable|string|max:64',
            'transaction_date' => 'required|date|before_or_equal:today',
            'transaction_time' => 'nullable|date_format:H:i',
            'customer_name' => 'nullable|string|max:120',
            'payment_method' => 'required|in:Cash,QRIS',
            'order_channel' => 'nullable|string|in:pos,dine_in,takeaway,gofood,grabfood,shopeefood',
            'platform_commission_amount' => 'nullable|numeric|min:0',
            'deduct_stock' => 'boolean',
            'cart' => 'required|array|min:1',
            'cart.*.id' => 'required|integer',
            'cart.*.quantity' => 'required|integer|min:1',
            'cart.*.custom_price' => 'nullable|numeric|min:0',
            'cart.*.notes' => 'nullable|string|max:255',
            'cart.*.variations' => 'nullable|array',
            'cart.*.addons' => 'nullable|array',
            'cart.*.addons.*.id' => 'required_with:cart.*.addons|integer',
            'cart.*.addons.*.quantity' => 'required_with:cart.*.addons|integer|min:1',
            'apply_tax' => 'boolean',
            'discount_type' => 'nullable|in:percentage,nominal',
            'discount_value' => 'nullable|numeric|min:0',
        ]);

        try {
            $tx = $checkout->importHistorical($validated, $branchId, (int) $request->user()->id);
            return $this->ok((new TransactionResource($tx))->resolve(), 'Transaksi historis berhasil diimpor.', null, 201);
        } catch (\RuntimeException $e) {
            return $this->fail($e->getMessage(), 422);
        }
    }
}
