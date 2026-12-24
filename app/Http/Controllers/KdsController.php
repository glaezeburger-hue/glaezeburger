<?php

namespace App\Http\Controllers;

use App\Models\Transaction;
use Illuminate\Http\Request;

class KdsController extends Controller
{
    public function __construct()
    {
        $this->middleware(function ($request, $next) {
            if (!session('current_branch_id')) {
                if ($request->expectsJson()) {
                    return response()->json(['success' => false, 'message' => 'Harap pilih cabang spesifik.'], 403);
                }
                return redirect()->route('dashboard')->with('error', 'Akses Ditolak: Anda harus memilih cabang spesifik di menu atas untuk menggunakan KDS, bukan "Semua Cabang".');
            }
            return $next($request);
        });
    }
    /**
     * Display the Kitchen Display System (KDS) view.
     */
    public function index()
    {
        if (!session('current_branch_id')) {
            return redirect()->route('dashboard')->with('error', 'Akses Ditolak: Anda harus memilih cabang spesifik di menu atas untuk menggunakan KDS, bukan "Semua Cabang".');
        }
        return view('kds.index');
    }

    /**
     * Get all pending orders ('order_status' = 'Belum').
     */
    public function getPendingOrders()
    {
        $orders = Transaction::with(['items.product', 'items.variations', 'items.addons'])
            ->where('order_status', '!=', 'Sudah')
            ->orderBy('created_at', 'asc') // FIFO
            ->get()
            ->map(function ($transaction) {
                return [
                    'id' => $transaction->id,
                    'invoice_number' => $transaction->invoice_number,
                    'customer_name' => $transaction->customer_name,
                    'payment_status' => $transaction->payment_status,
                    'created_at' => $transaction->created_at->toIso8601String(),
                    'items' => $transaction->items->map(function ($item) {
                        return [
                            'id' => $item->id,
                            'name' => $item->product->name ?? 'Unknown',
                            'quantity' => $item->quantity,
                            'notes' => $item->notes,
                            'variations' => $item->variations->map(fn($v) => [
                                'name' => $v->option_name,
                                'price_modifier' => $v->price_modifier
                            ])->toArray(),
                            'addons' => $item->addons->map(fn($a) => ['name' => $a->addon_name, 'quantity' => $a->quantity])->toArray(),
                        ];
                    }),
                ];
            });

        return response()->json($orders);
    }

    /**
     * Mark a transaction as completed ('order_status' = 'Sudah').
     */
    public function markAsComplete(Transaction $transaction, \App\Services\CheckoutService $checkout)
    {
        try {
            $checkout->markOrderComplete($transaction, (int) auth()->id());

            return response()->json([
                'success' => true,
                'message' => 'Order marked as complete.',
            ]);
        } catch (\RuntimeException $e) {
            return response()->json([
                'success' => false,
                'message' => $e->getMessage(),
            ], 422);
        }
    }
}
