<?php

namespace App\Services;

use App\Models\Branch;
use App\Models\InvoiceSequence;
use Carbon\CarbonInterface;
use Illuminate\Support\Facades\DB;

class InvoiceNumberService
{
    /**
     * Atomically allocate the next invoice number for a branch & date.
     * Format: {BRANCH_CODE}-{YYYYMMDD}-{0001}
     */
    public function next(?int $branchId = null, ?string $branchCode = null, ?CarbonInterface $date = null): string
    {
        $resolvedBranchId = $branchId
            ?? (app()->bound('session') && session()->isStarted() ? (int) session('current_branch_id') : 0);

        if ($resolvedBranchId <= 0) {
            throw new \InvalidArgumentException('Cabang harus ditentukan untuk menghasilkan nomor invoice.');
        }

        $prefix = $branchCode
            ?: (app()->bound('session') && session()->isStarted() ? session('current_branch_code') : null);

        if (!$prefix) {
            $prefix = Branch::whereKey($resolvedBranchId)->value('code') ?? 'GEN';
        }
        $prefix = strtoupper(preg_replace('/[^A-Za-z0-9]/', '', $prefix) ?: 'GEN');

        $targetDate = ($date ?? now())->toDateString();
        $dateCompact = str_replace('-', '', $targetDate);

        $allocate = function () use ($resolvedBranchId, $prefix, $targetDate, $dateCompact) {
            // Ensure sequence row exists (handle race condition safely with insertOrIgnore)
            DB::table('invoice_sequences')->insertOrIgnore([
                'branch_id' => $resolvedBranchId,
                'prefix' => $prefix,
                'sequence_date' => $targetDate,
                'last_number' => 0,
                'created_at' => now(),
                'updated_at' => now(),
            ]);

            $seq = InvoiceSequence::where('branch_id', $resolvedBranchId)
                ->where('prefix', $prefix)
                ->whereDate('sequence_date', $targetDate)
                ->lockForUpdate()
                ->firstOrFail();

            $nextNumber = $seq->last_number + 1;

            // Safety: check existing transactions in case historical data wasn't synced yet
            $candidate = "{$prefix}-{$dateCompact}-" . str_pad((string) $nextNumber, 4, '0', STR_PAD_LEFT);
            while (DB::table('transactions')->where('invoice_number', $candidate)->exists()) {
                $nextNumber++;
                $candidate = "{$prefix}-{$dateCompact}-" . str_pad((string) $nextNumber, 4, '0', STR_PAD_LEFT);
            }

            $seq->update(['last_number' => $nextNumber]);

            return $candidate;
        };

        return DB::transactionLevel() > 0 ? $allocate() : DB::transaction($allocate);
    }
}
