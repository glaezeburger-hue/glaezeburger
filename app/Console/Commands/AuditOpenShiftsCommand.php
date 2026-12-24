<?php

namespace App\Console\Commands;

use Illuminate\Console\Command;
use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\DB;

class AuditOpenShiftsCommand extends Command
{
    protected $signature = 'shifts:audit
                            {--hours=24 : Threshold jam untuk menandai shift open sebagai lama (stale)}
                            {--json : Output laporan dalam format JSON}';

    protected $description = 'Audit read-only shift berstatus open ganda atau terlalu lama per cabang (tidak menutup shift otomatis)';

    public function handle(): int
    {
        $staleHours = max(1, (int) $this->option('hours'));
        $now = Carbon::now();

        $branches = DB::table('branches')->pluck('name', 'id');

        $openShifts = DB::table('cash_registers')
            ->leftJoin('users', 'users.id', '=', 'cash_registers.user_id')
            ->where('cash_registers.status', 'open')
            ->orderBy('cash_registers.branch_id')
            ->orderBy('cash_registers.opened_at')
            ->get([
                'cash_registers.id',
                'cash_registers.branch_id',
                'cash_registers.user_id',
                'users.name as user_name',
                'cash_registers.opening_balance',
                'cash_registers.opened_at',
            ]);

        $countByBranch = $openShifts->groupBy('branch_id')->map->count();
        $rows = [];
        $hasWarnings = false;

        foreach ($openShifts as $shift) {
            $openedAt = $shift->opened_at ? Carbon::parse($shift->opened_at) : null;
            $ageHours = $openedAt ? round($openedAt->diffInMinutes($now) / 60, 1) : null;

            $txSummary = DB::table('transactions')
                ->where('cash_register_id', $shift->id)
                ->selectRaw("
                    COUNT(*) as tx_count,
                    COALESCE(SUM(CASE WHEN payment_method = 'Cash' AND payment_status = 'Paid' THEN total_amount ELSE 0 END), 0) as cash_paid,
                    COALESCE(SUM(CASE WHEN payment_method = 'QRIS' AND payment_status = 'Paid' THEN total_amount ELSE 0 END), 0) as qris_paid,
                    SUM(CASE WHEN payment_status = 'Pending' THEN 1 ELSE 0 END) as pending_count
                ")
                ->first();

            $flags = [];
            if (($countByBranch[$shift->branch_id] ?? 0) > 1) {
                $flags[] = 'DUPLICATE_OPEN';
            }
            if ($ageHours !== null && $ageHours >= $staleHours) {
                $flags[] = 'STALE_OPEN';
            }
            if (((int) ($txSummary->pending_count ?? 0)) > 0) {
                $flags[] = 'HAS_PENDING_TX';
            }

            if (!empty($flags)) {
                $hasWarnings = true;
            }

            $rows[] = [
                'shift_id' => (int) $shift->id,
                'branch_id' => (int) $shift->branch_id,
                'branch_name' => $branches[$shift->branch_id] ?? "Branch #{$shift->branch_id}",
                'opened_by' => $shift->user_name ?? "User #{$shift->user_id}",
                'opened_at' => $shift->opened_at,
                'age_hours' => $ageHours,
                'opening_balance' => number_format((float) $shift->opening_balance, 2, '.', ''),
                'tx_count' => (int) ($txSummary->tx_count ?? 0),
                'cash_paid' => number_format((float) ($txSummary->cash_paid ?? 0), 2, '.', ''),
                'qris_paid' => number_format((float) ($txSummary->qris_paid ?? 0), 2, '.', ''),
                'pending_tx_count' => (int) ($txSummary->pending_count ?? 0),
                'flags' => $flags,
            ];
        }

        $duplicateBranches = $countByBranch
            ->filter(fn (int $cnt) => $cnt > 1)
            ->map(fn (int $cnt, int $branchId) => [
                'branch_id' => $branchId,
                'branch_name' => $branches[$branchId] ?? "Branch #{$branchId}",
                'open_count' => $cnt,
            ])
            ->values()
            ->all();

        $payload = [
            'generated_at' => $now->toIso8601String(),
            'mode' => 'READ_ONLY',
            'stale_threshold_hours' => $staleHours,
            'total_open_shifts' => count($rows),
            'duplicate_branches' => $duplicateBranches,
            'has_warnings' => $hasWarnings,
            'shifts' => $rows,
        ];

        if ($this->option('json')) {
            $this->line(json_encode($payload, JSON_PRETTY_PRINT | JSON_UNESCAPED_UNICODE));
            return self::SUCCESS;
        }

        $this->info('=== AUDIT SHIFT OPEN (READ-ONLY) ===');
        $this->line("Waktu audit: {$payload['generated_at']} | Batas stale: {$staleHours} jam");

        if (empty($rows)) {
            $this->info('Tidak ada shift berstatus open saat ini.');
            return self::SUCCESS;
        }

        $tableRows = array_map(fn (array $r) => [
            $r['shift_id'],
            "{$r['branch_name']} (#{$r['branch_id']})",
            $r['opened_by'],
            $r['opened_at'],
            $r['age_hours'] !== null ? "{$r['age_hours']} jam" : '-',
            $r['tx_count'],
            $r['cash_paid'],
            $r['qris_paid'],
            $r['pending_tx_count'],
            empty($r['flags']) ? 'OK' : implode(', ', $r['flags']),
        ], $rows);

        $this->table(
            ['ID', 'Cabang', 'User', 'Dibuka Pada', 'Usia', 'Tx', 'Cash Paid', 'QRIS Paid', 'Pending', 'Flags'],
            $tableRows
        );

        if (!empty($duplicateBranches)) {
            $this->warn('PERINGATAN: Ditemukan cabang dengan > 1 shift open sekaligus:');
            foreach ($duplicateBranches as $db) {
                $this->warn("  - {$db['branch_name']} (#{$db['branch_id']}): {$db['open_count']} shift open");
            }
            $this->line('Tindakan: Tinjau bersama owner sebelum menutup shift lama dan mengunci aturan 1 shift aktif per cabang.');
        }

        return self::SUCCESS;
    }
}
