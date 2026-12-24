<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        // 1. Convert ENUM status columns to VARCHAR(30) safely (avoids rigid ALTER ENUM locks/limits)
        if ($this->isMysql()) {
            if ($this->getColumnType('transactions', 'payment_status') === 'enum') {
                DB::statement("ALTER TABLE transactions MODIFY COLUMN payment_status VARCHAR(30) NOT NULL DEFAULT 'Paid'");
            }
            if ($this->getColumnType('transactions', 'order_status') === 'enum') {
                DB::statement("ALTER TABLE transactions MODIFY COLUMN order_status VARCHAR(30) NOT NULL DEFAULT 'Belum'");
            }
        }

        // 2. Add expand-only nullable/default columns
        Schema::table('transactions', function (Blueprint $table) {
            if (!Schema::hasColumn('transactions', 'cash_received')) {
                $table->decimal('cash_received', 15, 2)->nullable()->after('total_amount');
            }
            if (!Schema::hasColumn('transactions', 'change_amount')) {
                $table->decimal('change_amount', 15, 2)->nullable()->after('cash_received');
            }
            if (!Schema::hasColumn('transactions', 'tax_rate')) {
                $table->decimal('tax_rate', 5, 2)->default(0)->after('net_sales');
            }
            if (!Schema::hasColumn('transactions', 'order_channel')) {
                $table->string('order_channel', 30)->default('pos')->after('order_status');
            }
            if (!Schema::hasColumn('transactions', 'platform_commission_amount')) {
                $table->decimal('platform_commission_amount', 15, 2)->default(0)->after('order_channel');
            }
            if (!Schema::hasColumn('transactions', 'payment_provider')) {
                $table->string('payment_provider', 30)->nullable()->after('payment_method');
            }
            if (!Schema::hasColumn('transactions', 'external_payment_id')) {
                $table->string('external_payment_id', 120)->nullable()->after('payment_reference');
            }
            if (!Schema::hasColumn('transactions', 'payment_expires_at')) {
                $table->timestamp('payment_expires_at')->nullable()->after('external_payment_id');
            }
            if (!Schema::hasColumn('transactions', 'payment_confirmed_at')) {
                $table->timestamp('payment_confirmed_at')->nullable()->after('payment_expires_at');
            }
            if (!Schema::hasColumn('transactions', 'payment_confirmed_by')) {
                $table->unsignedBigInteger('payment_confirmed_by')->nullable()->after('payment_confirmed_at');
            }
            if (!Schema::hasColumn('transactions', 'completed_at')) {
                $table->timestamp('completed_at')->nullable()->after('order_status');
            }
            if (!Schema::hasColumn('transactions', 'voided_at')) {
                $table->timestamp('voided_at')->nullable()->after('completed_at');
            }
            if (!Schema::hasColumn('transactions', 'voided_by')) {
                $table->unsignedBigInteger('voided_by')->nullable()->after('voided_at');
            }
            if (!Schema::hasColumn('transactions', 'void_reason')) {
                $table->string('void_reason', 255)->nullable()->after('voided_by');
            }
            if (!Schema::hasColumn('transactions', 'idempotency_key')) {
                $table->string('idempotency_key', 64)->nullable()->after('invoice_number');
            }
            if (!Schema::hasColumn('transactions', 'deleted_at')) {
                $table->softDeletes();
            }
        });

        // 3. Add foreign keys & indexes idempotently
        Schema::table('transactions', function (Blueprint $table) {
            if (!$this->hasForeignKey('transactions', 'transactions_payment_confirmed_by_foreign')) {
                $table->foreign('payment_confirmed_by', 'transactions_payment_confirmed_by_foreign')
                    ->references('id')->on('users')->nullOnDelete();
            }
            if (!$this->hasForeignKey('transactions', 'transactions_voided_by_foreign')) {
                $table->foreign('voided_by', 'transactions_voided_by_foreign')
                    ->references('id')->on('users')->nullOnDelete();
            }
            if (!$this->hasIndex('transactions', 'transactions_branch_idempotency_unique')) {
                $table->unique(['branch_id', 'idempotency_key'], 'transactions_branch_idempotency_unique');
            }
            if (!$this->hasIndex('transactions', 'transactions_external_payment_id_index')) {
                $table->index('external_payment_id', 'transactions_external_payment_id_index');
            }
            if (!$this->hasIndex('transactions', 'transactions_branch_created_at_index')) {
                $table->index(['branch_id', 'created_at'], 'transactions_branch_created_at_index');
            }
            if (!$this->hasIndex('transactions', 'transactions_branch_status_index')) {
                $table->index(['branch_id', 'order_status', 'payment_status'], 'transactions_branch_status_index');
            }
        });

        // 4. Safe non-destructive metadata backfill for existing historical rows
        DB::table('transactions')
            ->where('tax_amount', '>', 0)
            ->where('tax_rate', 0)
            ->update(['tax_rate' => 10.00]);

        DB::table('transactions')
            ->whereNull('payment_provider')
            ->where('payment_method', 'QRIS')
            ->update(['payment_provider' => 'static_qris']);

        DB::table('transactions')
            ->whereNull('payment_provider')
            ->where('payment_method', 'Cash')
            ->update(['payment_provider' => 'cash']);
    }

    public function down(): void
    {
        Schema::table('transactions', function (Blueprint $table) {
            if ($this->hasIndex('transactions', 'transactions_branch_status_index')) {
                $table->dropIndex('transactions_branch_status_index');
            }
            if ($this->hasIndex('transactions', 'transactions_branch_created_at_index')) {
                $table->dropIndex('transactions_branch_created_at_index');
            }
            if ($this->hasIndex('transactions', 'transactions_external_payment_id_index')) {
                $table->dropIndex('transactions_external_payment_id_index');
            }
            if ($this->hasIndex('transactions', 'transactions_branch_idempotency_unique')) {
                $table->dropUnique('transactions_branch_idempotency_unique');
            }
            if ($this->hasForeignKey('transactions', 'transactions_voided_by_foreign')) {
                $table->dropForeign('transactions_voided_by_foreign');
            }
            if ($this->hasForeignKey('transactions', 'transactions_payment_confirmed_by_foreign')) {
                $table->dropForeign('transactions_payment_confirmed_by_foreign');
            }

            $columnsToDrop = array_filter([
                'cash_received',
                'change_amount',
                'tax_rate',
                'order_channel',
                'platform_commission_amount',
                'payment_provider',
                'external_payment_id',
                'payment_expires_at',
                'payment_confirmed_at',
                'payment_confirmed_by',
                'completed_at',
                'voided_at',
                'voided_by',
                'void_reason',
                'idempotency_key',
                'deleted_at',
            ], fn (string $col) => Schema::hasColumn('transactions', $col));

            if (!empty($columnsToDrop)) {
                $table->dropColumn($columnsToDrop);
            }
        });

        // Only revert VARCHAR -> ENUM if all existing values strictly match original ENUM set
        if ($this->isMysql()) {
            $invalidPayment = DB::table('transactions')
                ->whereNotIn('payment_status', ['Pending', 'Paid'])
                ->exists();
            if (!$invalidPayment) {
                DB::statement("ALTER TABLE transactions MODIFY COLUMN payment_status ENUM('Pending','Paid') NOT NULL DEFAULT 'Paid'");
            }

            $invalidOrder = DB::table('transactions')
                ->whereNotIn('order_status', ['Belum', 'Sudah'])
                ->exists();
            if (!$invalidOrder) {
                DB::statement("ALTER TABLE transactions MODIFY COLUMN order_status ENUM('Belum','Sudah') NOT NULL DEFAULT 'Belum'");
            }
        }
    }

    private function isMysql(): bool
    {
        return DB::getDriverName() === 'mysql';
    }

    private function getColumnType(string $table, string $column): ?string
    {
        $row = DB::selectOne(
            'SELECT DATA_TYPE FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = ? AND COLUMN_NAME = ?',
            [$table, $column]
        );
        return $row ? strtolower($row->DATA_TYPE) : null;
    }

    private function hasIndex(string $table, string $indexName): bool
    {
        if (!$this->isMysql()) {
            return false;
        }
        return !empty(DB::select("SHOW INDEX FROM `{$table}` WHERE Key_name = ?", [$indexName]));
    }

    private function hasForeignKey(string $table, string $fkName): bool
    {
        if (!$this->isMysql()) {
            return false;
        }
        return !empty(DB::select(
            'SELECT CONSTRAINT_NAME FROM information_schema.TABLE_CONSTRAINTS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = ? AND CONSTRAINT_NAME = ? AND CONSTRAINT_TYPE = ?',
            [$table, $fkName, 'FOREIGN KEY']
        ));
    }
};
