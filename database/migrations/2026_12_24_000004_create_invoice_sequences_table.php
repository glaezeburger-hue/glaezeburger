<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        if (!Schema::hasTable('invoice_sequences')) {
            Schema::create('invoice_sequences', function (Blueprint $table) {
                $table->id();
                $table->unsignedBigInteger('branch_id');
                $table->string('prefix', 16);
                $table->date('sequence_date');
                $table->unsignedInteger('last_number')->default(0);
                $table->timestamps();

                $table->foreign('branch_id')->references('id')->on('branches')->restrictOnDelete();
                $table->unique(['branch_id', 'prefix', 'sequence_date'], 'invoice_sequences_branch_prefix_date_unique');
            });
        }

        // Backfill highest sequence number from historical transactions
        $rows = DB::table('transactions')
            ->select('branch_id', 'invoice_number')
            ->orderBy('id')
            ->get();

        $sequences = [];
        foreach ($rows as $row) {
            if (preg_match('/^([A-Za-z0-9]+)-(\d{4})(\d{2})(\d{2})-(\d+)$/', (string) $row->invoice_number, $m)) {
                $prefix = strtoupper($m[1]);
                $date = "{$m[2]}-{$m[3]}-{$m[4]}";
                $num = (int) $m[5];
                $key = "{$row->branch_id}|{$prefix}|{$date}";

                if (!isset($sequences[$key]) || $num > $sequences[$key]['last_number']) {
                    $sequences[$key] = [
                        'branch_id' => $row->branch_id,
                        'prefix' => $prefix,
                        'sequence_date' => $date,
                        'last_number' => $num,
                    ];
                }
            }
        }

        $now = now();
        foreach ($sequences as $seq) {
            $existing = DB::table('invoice_sequences')
                ->where('branch_id', $seq['branch_id'])
                ->where('prefix', $seq['prefix'])
                ->where('sequence_date', $seq['sequence_date'])
                ->first();

            if (!$existing) {
                DB::table('invoice_sequences')->insert([
                    'branch_id' => $seq['branch_id'],
                    'prefix' => $seq['prefix'],
                    'sequence_date' => $seq['sequence_date'],
                    'last_number' => $seq['last_number'],
                    'created_at' => $now,
                    'updated_at' => $now,
                ]);
            } elseif ($seq['last_number'] > $existing->last_number) {
                DB::table('invoice_sequences')
                    ->where('id', $existing->id)
                    ->update([
                        'last_number' => $seq['last_number'],
                        'updated_at' => $now,
                    ]);
            }
        }
    }

    public function down(): void
    {
        Schema::dropIfExists('invoice_sequences');
    }
};
