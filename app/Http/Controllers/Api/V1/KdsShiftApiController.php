<?php

namespace App\Http\Controllers\Api\V1;

use App\Http\Resources\Api\V1\KdsOrderResource;
use App\Http\Resources\Api\V1\ShiftResource;
use App\Models\CashMovement;
use App\Models\CashRegister;
use App\Models\Transaction;
use App\Services\CheckoutService;
use App\Services\SettingService;
use App\Services\ShiftService;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;

class KdsShiftApiController extends ApiController
{
    public function kdsOrders(Request $request, SettingService $settings): JsonResponse
    {
        $branchId = $this->resolveBranchId($request);
        if (!$branchId) {
            return $this->fail('Pilih cabang spesifik (header X-Branch-Id) untuk KDS.', 422);
        }

        $showWaiting = (bool) $settings->get('kds_show_waiting_payment', true, $branchId);

        $query = Transaction::with(['items.product', 'items.variations', 'items.addons'])
            ->where('order_status', 'Belum')
            ->where('payment_status', '!=', 'Voided');

        if (!$showWaiting) {
            $query->where('payment_status', 'Paid');
        }

        $orders = $query->orderBy('created_at', 'asc')->get();

        return $this->ok(KdsOrderResource::collection($orders)->resolve(), 'OK', [
            'sync_timestamp' => now()->setTimezone('Asia/Jakarta')->toIso8601String(),
            'active_count' => $orders->count(),
            'show_waiting_payment' => $showWaiting,
        ]);
    }

    public function kdsComplete(Request $request, Transaction $transaction, CheckoutService $checkout): JsonResponse
    {
        try {
            $updated = $checkout->markOrderComplete($transaction, (int) $request->user()->id);
            return $this->ok(['id' => $updated->id, 'order_status' => $updated->order_status], 'Pesanan selesai.');
        } catch (\RuntimeException $e) {
            return $this->fail($e->getMessage(), 422);
        }
    }

    public function activeShift(Request $request, ShiftService $shifts): JsonResponse
    {
        $branchId = $this->resolveBranchId($request);
        if (!$branchId) {
            return $this->fail('Pilih cabang spesifik (header X-Branch-Id) untuk shift.', 422);
        }

        $shift = $shifts->getActiveShift($branchId);
        return $this->ok($shift ? (new ShiftResource($shift->load('user')))->resolve() : null);
    }

    public function openShift(Request $request, ShiftService $shifts): JsonResponse
    {
        $branchId = $this->resolveBranchId($request);
        if (!$branchId) {
            return $this->fail('Pilih cabang spesifik untuk membuka shift.', 422);
        }

        $validated = $request->validate([
            'opening_balance' => 'required|numeric|min:0',
        ]);

        try {
            $shift = $shifts->openShift($branchId, (int) $request->user()->id, (float) $validated['opening_balance']);
            return $this->ok((new ShiftResource($shift->load('user')))->resolve(), 'Shift berhasil dibuka.', null, 201);
        } catch (\RuntimeException $e) {
            return $this->fail($e->getMessage(), 422);
        }
    }

    public function shiftSummary(Request $request, ShiftService $shifts): JsonResponse
    {
        $branchId = $this->resolveBranchId($request);
        if (!$branchId) {
            return $this->fail('Pilih cabang spesifik.', 422);
        }

        $shift = $shifts->getActiveShift($branchId);
        if (!$shift) {
            return $this->fail('Tidak ada shift aktif.', 404);
        }

        return $this->ok([
            'shift' => (new ShiftResource($shift->load('user')))->resolve(),
            'summary' => $shifts->calculateSummary($shift),
        ]);
    }

    public function addMovement(Request $request, ShiftService $shifts): JsonResponse
    {
        $branchId = $this->resolveBranchId($request);
        if (!$branchId) {
            return $this->fail('Pilih cabang spesifik.', 422);
        }

        $validated = $request->validate([
            'type' => 'required|in:in,out',
            'amount' => 'required|numeric|min:0.01',
            'reason' => 'required|string|max:255',
        ]);

        $shift = $shifts->getActiveShift($branchId);
        if (!$shift) {
            return $this->fail('Tidak ada shift aktif.', 404);
        }

        $movement = CashMovement::create([
            'cash_register_id' => $shift->id,
            'user_id' => $request->user()->id,
            'type' => $validated['type'],
            'amount' => round((float) $validated['amount'], 2),
            'reason' => $validated['reason'],
        ]);

        return $this->ok([
            'id' => (int) $movement->id,
            'type' => $movement->type,
            'amount' => (float) $movement->amount,
            'reason' => $movement->reason,
            'created_at' => $movement->created_at?->copy()->setTimezone('Asia/Jakarta')->toIso8601String(),
        ], 'Mutasi kas tercatat.', null, 201);
    }

    public function closeShift(Request $request, ShiftService $shifts): JsonResponse
    {
        $branchId = $this->resolveBranchId($request);
        if (!$branchId) {
            return $this->fail('Pilih cabang spesifik.', 422);
        }

        $validated = $request->validate([
            'closing_balance' => 'required|numeric|min:0',
            'notes' => 'nullable|string|max:1000',
        ]);

        try {
            $shift = $shifts->closeShift($branchId, (float) $validated['closing_balance'], $validated['notes'] ?? null, (int) $request->user()->id);
            return $this->ok((new ShiftResource($shift->load('user')))->resolve(), 'Shift berhasil ditutup.');
        } catch (\RuntimeException $e) {
            return $this->fail($e->getMessage(), 422);
        }
    }

    public function shiftHistory(Request $request): JsonResponse
    {
        $paginator = CashRegister::with('user')
            ->where('status', 'closed')
            ->latest('closed_at')
            ->paginate($this->perPage($request, 10));

        return $this->paginated($paginator, ShiftResource::class);
    }

    public function showShift(CashRegister $shift, ShiftService $shifts): JsonResponse
    {
        $shift->load(['user', 'cashMovements']);
        return $this->ok([
            'shift' => (new ShiftResource($shift))->resolve(),
            'summary' => $shifts->calculateSummary($shift),
        ]);
    }
}
