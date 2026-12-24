<?php

namespace App\Console\Commands;

use Illuminate\Console\Command;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;

class DataReconcileCommand extends Command
{
    protected $signature = 'data:reconcile
                            {--json : Output checksum dalam format JSON}
                            {--output= : Simpan snapshot JSON langsung ke file (UTF-8 tanpa BOM)}
                            {--compare= : Path ke file JSON baseline untuk dibandingkan (exit 1 jika ada selisih)}';

    protected $description = 'Hitung checksum rekonsiliasi data inti lintas cabang untuk memastikan zero data loss sebelum/sesudah migrasi';

    public function handle(): int
    {
        $snapshot = $this->buildSnapshot();
        $comparePath = $this->option('compare');

        if ($comparePath) {
            if (!is_file($comparePath)) {
                $this->error("File baseline tidak ditemukan: {$comparePath}");
                return self::FAILURE;
            }

            $rawJson = (string) file_get_contents($comparePath);
            // Strip UTF-8 BOM if file was generated via Windows PowerShell redirection
            $rawJson = preg_replace('/^\xEF\xBB\xBF/', '', $rawJson) ?? $rawJson;
            $before = json_decode($rawJson, true);
            if (!is_array($before) || !isset($before['metrics'])) {
                $this->error("Format file baseline tidak valid: {$comparePath}");
                return self::FAILURE;
            }

            $diffs = $this->diffMetrics($before['metrics'], $snapshot['metrics']);

            if ($this->option('json')) {
                $this->line(json_encode([
                    'status' => empty($diffs) ? 'PASS' : 'FAIL',
                    'diff_count' => count($diffs),
                    'diffs' => $diffs,
                    'after' => $snapshot,
                ], JSON_PRETTY_PRINT | JSON_UNESCAPED_UNICODE));
            } else {
                $this->info('=== REKONSILIASI CHECKSUM (BEFORE vs AFTER) ===');
                if (empty($diffs)) {
                    $this->info('PASS: Seluruh metrik rekonsiliasi identik (selisih = Rp 0 / 0 baris).');
                } else {
                    $this->error('FAIL: Ditemukan selisih pada ' . count($diffs) . ' metrik:');
                    $this->table(
                        ['Metric Key', 'Before', 'After'],
                        array_map(fn ($d) => [$d['key'], $d['before'], $d['after']], $diffs)
                    );
                }
            }

            return empty($diffs) ? self::SUCCESS : self::FAILURE;
        }

        $outputPath = $this->option('output');
        if ($outputPath) {
            $encoded = json_encode($snapshot, JSON_PRETTY_PRINT | JSON_UNESCAPED_UNICODE) . PHP_EOL;
            if (file_put_contents($outputPath, $encoded) === false) {
                $this->error("Gagal menulis file snapshot: {$outputPath}");
                return self::FAILURE;
            }
            $this->info("Snapshot baseline tersimpan (UTF-8 tanpa BOM): {$outputPath}");
            return self::SUCCESS;
        }

        if ($this->option('json')) {
            $this->line(json_encode($snapshot, JSON_PRETTY_PRINT | JSON_UNESCAPED_UNICODE));
            return self::SUCCESS;
        }

        $this->info("=== DATA RECONCILE CHECKSUM (DB: {$snapshot['database']}) ===");
        $rows = [];
        foreach ($snapshot['metrics'] as $key => $value) {
            $rows[] = [$key, is_scalar($value) || $value === null ? (string) $value : json_encode($value)];
        }
        $this->table(['Metric', 'Value'], $rows);

        return self::SUCCESS;
    }

    private function buildSnapshot(): array
    {
        $metrics = [];

        // Transactions global
        if (Schema::hasTable('transactions')) {
            $tx = DB::table('transactions')->selectRaw('
                COUNT(*) as cnt,
                COALESCE(SUM(subtotal), 0) as subtotal,
                COALESCE(SUM(discount_amount), 0) as discount_amount,
                COALESCE(SUM(voucher_discount_amount), 0) as voucher_discount_amount,
                COALESCE(SUM(net_sales), 0) as net_sales,
                COALESCE(SUM(tax_amount), 0) as tax_amount,
                COALESCE(SUM(total_amount), 0) as total_amount
            ')->first();

            $metrics['transactions.count'] = (int) $tx->cnt;
            $metrics['transactions.sum_subtotal'] = $this->fmt($tx->subtotal);
            $metrics['transactions.sum_discount_amount'] = $this->fmt($tx->discount_amount);
            $metrics['transactions.sum_voucher_discount_amount'] = $this->fmt($tx->voucher_discount_amount);
            $metrics['transactions.sum_net_sales'] = $this->fmt($tx->net_sales);
            $metrics['transactions.sum_tax_amount'] = $this->fmt($tx->tax_amount);
            $metrics['transactions.sum_total_amount'] = $this->fmt($tx->total_amount);

            // Per branch
            $byBranch = DB::table('transactions')
                ->selectRaw('branch_id, COUNT(*) as cnt, COALESCE(SUM(total_amount), 0) as total')
                ->groupBy('branch_id')
                ->orderBy('branch_id')
                ->get();
            foreach ($byBranch as $row) {
                $metrics["transactions.branch_{$row->branch_id}.count"] = (int) $row->cnt;
                $metrics["transactions.branch_{$row->branch_id}.sum_total"] = $this->fmt($row->total);
            }

            // Per month
            $byMonth = DB::table('transactions')
                ->selectRaw("DATE_FORMAT(created_at, '%Y-%m') as ym, COUNT(*) as cnt, COALESCE(SUM(total_amount), 0) as total")
                ->groupBy('ym')
                ->orderBy('ym')
                ->get();
            foreach ($byMonth as $row) {
                $ym = $row->ym ?? 'null';
                $metrics["transactions.month_{$ym}.count"] = (int) $row->cnt;
                $metrics["transactions.month_{$ym}.sum_total"] = $this->fmt($row->total);
            }
        }

        // Transaction items
        if (Schema::hasTable('transaction_items')) {
            $ti = DB::table('transaction_items')->selectRaw('
                COUNT(*) as cnt,
                COALESCE(SUM(quantity), 0) as qty,
                COALESCE(SUM(subtotal), 0) as subtotal,
                COALESCE(SUM(cost_price * quantity), 0) as total_cost
            ')->first();
            $metrics['transaction_items.count'] = (int) $ti->cnt;
            $metrics['transaction_items.sum_quantity'] = (int) $ti->qty;
            $metrics['transaction_items.sum_subtotal'] = $this->fmt($ti->subtotal);
            $metrics['transaction_items.sum_cost_x_qty'] = $this->fmt($ti->total_cost);
        }

        foreach (['transaction_item_variations', 'transaction_item_addons', 'profit_sharings', 'branches', 'users', 'categories', 'products', 'variation_groups', 'variation_options', 'addons', 'vouchers'] as $table) {
            if (Schema::hasTable($table)) {
                $metrics["{$table}.count"] = (int) DB::table($table)->count();
            }
        }

        // Cash registers
        if (Schema::hasTable('cash_registers')) {
            $cr = DB::table('cash_registers')->selectRaw("
                COUNT(*) as cnt,
                SUM(CASE WHEN status = 'open' THEN 1 ELSE 0 END) as open_cnt,
                SUM(CASE WHEN status = 'closed' THEN 1 ELSE 0 END) as closed_cnt,
                COALESCE(SUM(opening_balance), 0) as opening,
                COALESCE(SUM(total_cash_sales), 0) as cash_sales,
                COALESCE(SUM(total_qris_sales), 0) as qris_sales
            ")->first();
            $metrics['cash_registers.count'] = (int) $cr->cnt;
            $metrics['cash_registers.open_count'] = (int) ($cr->open_cnt ?? 0);
            $metrics['cash_registers.closed_count'] = (int) ($cr->closed_cnt ?? 0);
            $metrics['cash_registers.sum_opening_balance'] = $this->fmt($cr->opening);
            $metrics['cash_registers.sum_total_cash_sales'] = $this->fmt($cr->cash_sales);
            $metrics['cash_registers.sum_total_qris_sales'] = $this->fmt($cr->qris_sales);
        }

        // Cash movements
        if (Schema::hasTable('cash_movements')) {
            $cm = DB::table('cash_movements')->selectRaw('COUNT(*) as cnt, COALESCE(SUM(amount), 0) as total')->first();
            $metrics['cash_movements.count'] = (int) $cm->cnt;
            $metrics['cash_movements.sum_amount'] = $this->fmt($cm->total);
        }

        // Expenses
        if (Schema::hasTable('expenses')) {
            $exp = DB::table('expenses')->selectRaw('COUNT(*) as cnt, COALESCE(SUM(amount), 0) as total')->first();
            $metrics['expenses.count'] = (int) $exp->cnt;
            $metrics['expenses.sum_amount'] = $this->fmt($exp->total);
        }

        // Wastages
        if (Schema::hasTable('wastages')) {
            $w = DB::table('wastages')->selectRaw('COUNT(*) as cnt, COALESCE(SUM(quantity), 0) as qty')->first();
            $metrics['wastages.count'] = (int) $w->cnt;
            $metrics['wastages.sum_quantity'] = $this->fmt($w->qty);
        }

        // Raw materials
        if (Schema::hasTable('raw_materials')) {
            $rm = DB::table('raw_materials')->selectRaw('COUNT(*) as cnt, COALESCE(SUM(stock), 0) as total_stock')->first();
            $metrics['raw_materials.count'] = (int) $rm->cnt;
            $metrics['raw_materials.sum_stock'] = $this->fmt($rm->total_stock);

            $rmByBranch = DB::table('raw_materials')
                ->selectRaw('branch_id, COUNT(*) as cnt, COALESCE(SUM(stock), 0) as total_stock')
                ->groupBy('branch_id')
                ->orderBy('branch_id')
                ->get();
            foreach ($rmByBranch as $row) {
                $metrics["raw_materials.branch_{$row->branch_id}.count"] = (int) $row->cnt;
                $metrics["raw_materials.branch_{$row->branch_id}.sum_stock"] = $this->fmt($row->total_stock);
            }
        }

        ksort($metrics);

        return [
            'generated_at' => now()->toIso8601String(),
            'database' => DB::connection()->getDatabaseName(),
            'metrics' => $metrics,
        ];
    }

    private function fmt(mixed $val): string
    {
        return number_format((float) $val, 2, '.', '');
    }

    private function diffMetrics(array $before, array $after): array
    {
        $allKeys = array_unique(array_merge(array_keys($before), array_keys($after)));
        sort($allKeys);

        $diffs = [];
        foreach ($allKeys as $key) {
            $b = $before[$key] ?? '<MISSING>';
            $a = $after[$key] ?? '<MISSING>';
            if ((string) $b !== (string) $a) {
                $diffs[] = ['key' => $key, 'before' => $b, 'after' => $a];
            }
        }

        return $diffs;
    }
}
