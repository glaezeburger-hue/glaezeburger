<?php

namespace App\Services;

use App\Models\Branch;
use App\Models\CashMovement;
use App\Models\CashRegister;
use App\Models\Transaction;
use Illuminate\Support\Facades\DB;
use RuntimeException;

class ShiftService
{
    public function __construct(
        private readonly AuditLogService $audit,
        private readonly ?SettingService $settings = null,
    ) {
    }

    /**
     * Get the latest active (open) shift for a specific branch.
     */
    public function getActiveShift(int $branchId): ?CashRegister
    {
        return CashRegister::withoutGlobalScopes()
            ->where('branch_id', $branchId)
            ->where('status', 'open')
            ->orderByDesc('opened_at')
            ->orderByDesc('id')
            ->first();
    }

    /**
     * Open a new shift atomically — enforces at most 1 open shift per branch.
     */
    public function openShift(int $branchId, int $userId, float $openingBalance): CashRegister
    {
        return DB::transaction(function () use ($branchId, $userId, $openingBalance) {
            // Lock branch row to serialize concurrent openShift calls on the same branch
            Branch::whereKey($branchId)->lockForUpdate()->firstOrFail();

            $existing = $this->getActiveShift($branchId);
            if ($existing) {
                throw new RuntimeException('Sudah ada shift aktif (open) di cabang ini. Tutup shift sebelumnya terlebih dahulu.');
            }

            $shift = CashRegister::create([
                'branch_id' => $branchId,
                'user_id' => $userId,
                'opening_balance' => round(max(0, $openingBalance), 2),
                'status' => 'open',
                'opened_at' => now(),
            ]);

            $this->audit->log('shift.opened', $shift, null, [
                'opening_balance' => (float) $shift->opening_balance,
            ], $branchId, $userId);

            return $shift;
        });
    }

    /**
     * Close the active shift for a branch with integer-rupiah difference rounding.
     */
    public function closeShift(int $branchId, float $closingBalance, ?string $notes = null, ?int $userId = null): CashRegister
    {
        return DB::transaction(function () use ($branchId, $closingBalance, $notes, $userId) {
            $shift = CashRegister::withoutGlobalScopes()
                ->where('branch_id', $branchId)
                ->where('status', 'open')
                ->orderByDesc('opened_at')
                ->orderByDesc('id')
                ->lockForUpdate()
                ->first();

            if (!$shift) {
                throw new RuntimeException('Tidak ada shift aktif yang ditemukan di cabang ini.');
            }

            $summary = $this->calculateSummary($shift);
            $closingRounded = round(max(0, $closingBalance));
            $expectedRounded = round($summary['expected_balance']);
            $difference = $closingRounded - $expectedRounded;

            $settingsService = $this->settings ?? app(SettingService::class);
            $tolerance = max(0.0, (float) $settingsService->get('shift_diff_tolerance', 0, $branchId));
            if (abs($difference) > $tolerance && trim((string) $notes) === '') {
                $tolFormatted = number_format($tolerance, 0, ',', '.');
                throw new RuntimeException(
                    $tolerance > 0
                        ? "Catatan wajib diisi ketika selisih kas melebihi toleransi (Rp {$tolFormatted})."
                        : 'Catatan wajib diisi ketika terdapat selisih kas.'
                );
            }

            $old = $shift->only(['status', 'closing_balance', 'expected_balance', 'difference']);

            $shift->update([
                'closing_balance' => $closingRounded,
                'expected_balance' => $expectedRounded,
                'total_cash_sales' => round($summary['total_cash_sales'], 2),
                'total_qris_sales' => round($summary['total_qris_sales'], 2),
                'difference' => $difference,
                'notes' => $notes,
                'status' => 'closed',
                'closed_at' => now(),
            ]);

            $this->audit->log('shift.closed', $shift, $old, [
                'status' => 'closed',
                'closing_balance' => $closingRounded,
                'expected_balance' => $expectedRounded,
                'difference' => $difference,
                'notes' => $notes,
            ], $branchId, $userId);

            return $shift->fresh();
        });
    }

    /**
     * Calculate real-time totals for any shift (open or closed).
     */
    public function calculateSummary(CashRegister $shift): array
    {
        $sales = Transaction::withoutGlobalScopes()
            ->whereNull('deleted_at')
            ->where('cash_register_id', $shift->id)
            ->where('payment_status', 'Paid')
            ->select('payment_method', DB::raw('SUM(total_amount) as total'))
            ->groupBy('payment_method')
            ->pluck('total', 'payment_method');

        $cashSales = (float) ($sales['Cash'] ?? 0);
        $qrisSales = (float) ($sales['QRIS'] ?? 0);

        $movements = CashMovement::where('cash_register_id', $shift->id)
            ->select('type', DB::raw('SUM(amount) as total'))
            ->groupBy('type')
            ->pluck('total', 'type');

        $cashIn = (float) ($movements['in'] ?? 0);
        $cashOut = (float) ($movements['out'] ?? 0);

        $opening = (float) $shift->opening_balance;
        $expected = $opening + $cashSales + $cashIn - $cashOut;

        return [
            'opening_balance' => round($opening, 2),
            'total_cash_sales' => round($cashSales, 2),
            'total_qris_sales' => round($qrisSales, 2),
            'total_cash_in' => round($cashIn, 2),
            'total_cash_out' => round($cashOut, 2),
            'expected_balance' => round($expected, 2),
        ];
    }

    /**
     * Audit log guard whenever a transaction tied to a closed shift is modified (e.g., confirm QRIS / void).
     */
    public function logIfClosedShiftMutated(Transaction $transaction, string $action, ?int $userId = null): void
    {
        if (!$transaction->cash_register_id) {
            return;
        }

        $shift = CashRegister::withoutGlobalScopes()->find($transaction->cash_register_id);
        if ($shift && $shift->status === 'closed') {
            $this->audit->log(
                "shift.closed_mutation.{$action}",
                $shift,
                [
                    'total_cash_sales' => (float) $shift->total_cash_sales,
                    'total_qris_sales' => (float) $shift->total_qris_sales,
                    'expected_balance' => (float) $shift->expected_balance,
                ],
                [
                    'transaction_id' => $transaction->id,
                    'invoice_number' => $transaction->invoice_number,
                    'payment_method' => $transaction->payment_method,
                    'total_amount' => (float) $transaction->total_amount,
                    'note' => 'Transaksi pada shift yang sudah ditutup dimodifikasi — tinjau rekonsiliasi shift.',
                ],
                (int) $shift->branch_id,
                $userId
            );
        }
    }
}
