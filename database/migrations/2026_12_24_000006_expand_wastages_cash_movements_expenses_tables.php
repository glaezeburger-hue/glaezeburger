<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        // 1. Wastages: snapshot unit_cost so historical wastage loss stays immutable
        Schema::table('wastages', function (Blueprint $table) {
            if (!Schema::hasColumn('wastages', 'unit_cost')) {
                $table->decimal('unit_cost', 15, 2)->default(0)->after('quantity');
            }
        });

        // Safe backfill from latest restock price, falling back to raw_materials.cost_per_unit
        if (Schema::hasColumn('wastages', 'unit_cost')) {
            $wastages = DB::table('wastages')->where('unit_cost', 0)->get(['id', 'raw_material_id', 'wastage_date']);
            foreach ($wastages as $w) {
                $restock = DB::table('expense_restock_items')
                    ->join('expenses', 'expenses.id', '=', 'expense_restock_items.expense_id')
                    ->where('expense_restock_items.raw_material_id', $w->raw_material_id)
                    ->where('expenses.expense_date', '<=', $w->wastage_date)
                    ->orderByDesc('expenses.expense_date')
                    ->orderByDesc('expense_restock_items.id')
                    ->value('expense_restock_items.unit_cost');

                $unitCost = $restock ?? DB::table('raw_materials')
                    ->where('id', $w->raw_material_id)
                    ->value('cost_per_unit') ?? 0;

                if ((float) $unitCost > 0) {
                    DB::table('wastages')->where('id', $w->id)->update(['unit_cost' => $unitCost]);
                }
            }
        }

        // 2. Cash Movements: link optional expense_id for clean edit/delete sync
        Schema::table('cash_movements', function (Blueprint $table) {
            if (!Schema::hasColumn('cash_movements', 'expense_id')) {
                $table->unsignedBigInteger('expense_id')->nullable()->after('user_id');
            }
        });

        Schema::table('cash_movements', function (Blueprint $table) {
            if (!$this->hasForeignKey('cash_movements', 'cash_movements_expense_id_foreign')) {
                $table->foreign('expense_id', 'cash_movements_expense_id_foreign')
                    ->references('id')->on('expenses')->nullOnDelete();
            }
            if (!$this->hasIndex('cash_movements', 'cash_movements_expense_id_index')) {
                $table->index('expense_id', 'cash_movements_expense_id_index');
            }
        });

        // 3. Performance indexes on expenses & raw_materials
        Schema::table('expenses', function (Blueprint $table) {
            if (!$this->hasIndex('expenses', 'expenses_branch_date_index')) {
                $table->index(['branch_id', 'expense_date'], 'expenses_branch_date_index');
            }
        });

        Schema::table('raw_materials', function (Blueprint $table) {
            if (!$this->hasIndex('raw_materials', 'raw_materials_branch_stock_index')) {
                $table->index(['branch_id', 'stock'], 'raw_materials_branch_stock_index');
            }
        });
    }

    public function down(): void
    {
        Schema::table('raw_materials', function (Blueprint $table) {
            if ($this->hasIndex('raw_materials', 'raw_materials_branch_stock_index')) {
                $table->dropIndex('raw_materials_branch_stock_index');
            }
        });

        Schema::table('expenses', function (Blueprint $table) {
            if ($this->hasIndex('expenses', 'expenses_branch_date_index')) {
                $table->dropIndex('expenses_branch_date_index');
            }
        });

        Schema::table('cash_movements', function (Blueprint $table) {
            if ($this->hasForeignKey('cash_movements', 'cash_movements_expense_id_foreign')) {
                $table->dropForeign('cash_movements_expense_id_foreign');
            }
            if ($this->hasIndex('cash_movements', 'cash_movements_expense_id_index')) {
                $table->dropIndex('cash_movements_expense_id_index');
            }
            if (Schema::hasColumn('cash_movements', 'expense_id')) {
                $table->dropColumn('expense_id');
            }
        });

        Schema::table('wastages', function (Blueprint $table) {
            if (Schema::hasColumn('wastages', 'unit_cost')) {
                $table->dropColumn('unit_cost');
            }
        });
    }

    private function isMysql(): bool
    {
        return DB::getDriverName() === 'mysql';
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
