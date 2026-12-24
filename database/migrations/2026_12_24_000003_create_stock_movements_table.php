<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        if (!Schema::hasTable('stock_movements')) {
            Schema::create('stock_movements', function (Blueprint $table) {
                $table->id();
                $table->unsignedBigInteger('branch_id');
                $table->unsignedBigInteger('raw_material_id')->nullable();
                $table->unsignedBigInteger('product_id')->nullable();
                $table->unsignedBigInteger('user_id')->nullable();
                $table->string('type', 30); // sale, restock, wastage, void_restore, opname, adjustment, manual_edit
                $table->decimal('quantity_change', 12, 2);
                $table->decimal('balance_before', 12, 2);
                $table->decimal('balance_after', 12, 2);
                $table->decimal('unit_cost', 15, 2)->default(0);
                $table->string('reference_type', 80)->nullable();
                $table->unsignedBigInteger('reference_id')->nullable();
                $table->string('notes', 255)->nullable();
                $table->timestamp('created_at')->useCurrent();

                $table->foreign('branch_id')->references('id')->on('branches')->restrictOnDelete();
                $table->foreign('raw_material_id')->references('id')->on('raw_materials')->nullOnDelete();
                $table->foreign('product_id')->references('id')->on('products')->nullOnDelete();
                $table->foreign('user_id')->references('id')->on('users')->nullOnDelete();

                $table->index(['branch_id', 'raw_material_id', 'created_at'], 'sm_branch_material_created_idx');
                $table->index(['branch_id', 'product_id', 'created_at'], 'sm_branch_product_created_idx');
                $table->index(['branch_id', 'type', 'created_at'], 'sm_branch_type_created_idx');
                $table->index(['reference_type', 'reference_id'], 'sm_reference_idx');
            });
        }
    }

    public function down(): void
    {
        Schema::dropIfExists('stock_movements');
    }
};
