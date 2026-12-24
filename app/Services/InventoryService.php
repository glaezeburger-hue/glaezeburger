<?php

namespace App\Services;

use App\Models\Product;
use App\Models\RawMaterial;
use App\Models\StockMovement;
use App\Support\BranchMaterialResolver;
use Illuminate\Support\Facades\DB;
use RuntimeException;

class InventoryService
{
    public function __construct(private readonly HppCalculationService $hppService)
    {
    }

    /**
     * Deduct raw material stock atomically with lockForUpdate and record stock_movements ledger entry.
     */
    public function deductRawMaterial(
        RawMaterial $templateMaterial,
        float $quantity,
        int $branchId,
        string $type = 'sale',
        ?string $referenceType = null,
        ?int $referenceId = null,
        ?int $userId = null,
        ?string $notes = null,
        bool $allowNegative = false
    ): StockMovement {
        if ($quantity <= 0) {
            throw new RuntimeException('Jumlah pengurangan stok harus lebih besar dari 0.');
        }

        $material = BranchMaterialResolver::resolve($templateMaterial, $branchId, true);
        $before = (float) $material->stock;

        if (!$allowNegative && $before < $quantity) {
            throw new RuntimeException("Stok '{$material->name}' tidak mencukupi (Sisa: {$before}).");
        }

        $after = round($before - $quantity, 2);
        $material->update(['stock' => $after]);

        return $this->recordMovement(
            branchId: $branchId,
            rawMaterialId: (int) $material->id,
            productId: null,
            userId: $userId,
            type: $type,
            quantityChange: -abs($quantity),
            balanceBefore: $before,
            balanceAfter: $after,
            unitCost: (float) $material->cost_per_unit,
            referenceType: $referenceType,
            referenceId: $referenceId,
            notes: $notes
        );
    }

    /**
     * Restore raw material stock (e.g., void order / delete wastage) and log stock_movements entry.
     */
    public function restoreRawMaterial(
        RawMaterial $templateMaterial,
        float $quantity,
        int $branchId,
        string $type = 'void_restore',
        ?string $referenceType = null,
        ?int $referenceId = null,
        ?int $userId = null,
        ?string $notes = null
    ): StockMovement {
        if ($quantity <= 0) {
            throw new RuntimeException('Jumlah pengembalian stok harus lebih besar dari 0.');
        }

        $material = BranchMaterialResolver::resolve($templateMaterial, $branchId, true, true);
        $before = (float) $material->stock;
        $after = round($before + $quantity, 2);
        $material->update(['stock' => $after]);

        return $this->recordMovement(
            branchId: $branchId,
            rawMaterialId: (int) $material->id,
            productId: null,
            userId: $userId,
            type: $type,
            quantityChange: abs($quantity),
            balanceBefore: $before,
            balanceAfter: $after,
            unitCost: (float) $material->cost_per_unit,
            referenceType: $referenceType,
            referenceId: $referenceId,
            notes: $notes
        );
    }

    /**
     * Deduct direct (non-recipe) product stock atomically and log stock_movements.
     */
    public function deductProduct(
        int $productId,
        float $quantity,
        int $branchId,
        string $type = 'sale',
        ?string $referenceType = null,
        ?int $referenceId = null,
        ?int $userId = null,
        ?string $notes = null
    ): StockMovement {
        $product = Product::withoutGlobalScopes()
            ->where('branch_id', $branchId)
            ->whereKey($productId)
            ->lockForUpdate()
            ->firstOrFail();

        $before = (float) $product->stock;
        if ($before < $quantity) {
            throw new RuntimeException("Stok untuk {$product->name} tidak mencukupi (Sisa: {$before}).");
        }

        $after = round($before - $quantity, 2);
        $product->update(['stock' => (int) $after]);

        return $this->recordMovement(
            branchId: $branchId,
            rawMaterialId: null,
            productId: (int) $product->id,
            userId: $userId,
            type: $type,
            quantityChange: -abs($quantity),
            balanceBefore: $before,
            balanceAfter: $after,
            unitCost: (float) $product->cost_price,
            referenceType: $referenceType,
            referenceId: $referenceId,
            notes: $notes
        );
    }

    /**
     * Restore direct (non-recipe) product stock atomically and log stock_movements.
     */
    public function restoreProduct(
        int $productId,
        float $quantity,
        int $branchId,
        string $type = 'void_restore',
        ?string $referenceType = null,
        ?int $referenceId = null,
        ?int $userId = null,
        ?string $notes = null
    ): StockMovement {
        $product = Product::withoutGlobalScopes()
            ->withTrashed()
            ->where('branch_id', $branchId)
            ->whereKey($productId)
            ->lockForUpdate()
            ->firstOrFail();

        $before = (float) $product->stock;
        $after = round($before + $quantity, 2);
        $product->update(['stock' => (int) $after]);

        return $this->recordMovement(
            branchId: $branchId,
            rawMaterialId: null,
            productId: (int) $product->id,
            userId: $userId,
            type: $type,
            quantityChange: abs($quantity),
            balanceBefore: $before,
            balanceAfter: $after,
            unitCost: (float) $product->cost_price,
            referenceType: $referenceType,
            referenceId: $referenceId,
            notes: $notes
        );
    }

    /**
     * Restock a raw material using Weighted Average Cost (or latest cost from settings)
     * and record a stock_movements ledger entry.
     */
    public function restock(
        int $rawMaterialId,
        float $quantity,
        float $incomingUnitCost,
        int $branchId,
        ?string $referenceType = null,
        ?int $referenceId = null,
        ?int $userId = null,
        ?string $notes = null,
        bool $syncHpp = true
    ): array {
        if ($quantity <= 0) {
            throw new RuntimeException('Jumlah restock harus lebih besar dari 0.');
        }

        $material = RawMaterial::withoutGlobalScopes()
            ->where('branch_id', $branchId)
            ->whereNull('deleted_at')
            ->whereKey($rawMaterialId)
            ->lockForUpdate()
            ->firstOrFail();

        $before = (float) $material->stock;
        $oldCost = (float) $material->cost_per_unit;
        $newCost = $this->hppService->calculateRestockUnitCost(
            currentStock: $before,
            currentUnitCost: $oldCost,
            incomingQty: $quantity,
            incomingUnitCost: $incomingUnitCost,
            branchId: $branchId
        );

        $after = round($before + $quantity, 2);
        $material->update([
            'stock' => $after,
            'cost_per_unit' => $newCost,
        ]);

        $movement = $this->recordMovement(
            branchId: $branchId,
            rawMaterialId: (int) $material->id,
            productId: null,
            userId: $userId,
            type: 'restock',
            quantityChange: $quantity,
            balanceBefore: $before,
            balanceAfter: $after,
            unitCost: $incomingUnitCost,
            referenceType: $referenceType,
            referenceId: $referenceId,
            notes: $notes
        );

        $syncResult = ['products_updated' => 0, 'addons_updated' => 0];
        if ($syncHpp) {
            $syncResult = $this->hppService->syncCostsForBranch($branchId, (int) $material->id);
        }

        return [
            'material' => $material->fresh(),
            'movement' => $movement,
            'old_cost_per_unit' => $oldCost,
            'new_cost_per_unit' => $newCost,
            'hpp_sync' => $syncResult,
        ];
    }

    /**
     * Adjust raw material stock manually (opname / correction) with ledger record.
     */
    public function adjustStock(
        int $rawMaterialId,
        float $newBalance,
        int $branchId,
        string $type = 'opname',
        ?int $userId = null,
        ?string $notes = null
    ): StockMovement {
        if ($newBalance < 0) {
            throw new RuntimeException('Saldo stok tidak boleh negatif.');
        }

        return DB::transaction(function () use ($rawMaterialId, $newBalance, $branchId, $type, $userId, $notes) {
            $material = RawMaterial::withoutGlobalScopes()
                ->where('branch_id', $branchId)
                ->whereKey($rawMaterialId)
                ->lockForUpdate()
                ->firstOrFail();

            $before = (float) $material->stock;
            $delta = round($newBalance - $before, 2);
            $material->update(['stock' => round($newBalance, 2)]);

            return $this->recordMovement(
                branchId: $branchId,
                rawMaterialId: (int) $material->id,
                productId: null,
                userId: $userId,
                type: $type,
                quantityChange: $delta,
                balanceBefore: $before,
                balanceAfter: round($newBalance, 2),
                unitCost: (float) $material->cost_per_unit,
                referenceType: RawMaterial::class,
                referenceId: (int) $material->id,
                notes: $notes
            );
        });
    }

    /**
     * Deduct raw material stock for a wastage event and return snapshot unit_cost.
     */
    public function recordWastage(
        int $rawMaterialId,
        float $quantity,
        int $branchId,
        ?int $referenceId = null,
        ?int $userId = null,
        ?string $notes = null
    ): array {
        $material = RawMaterial::withoutGlobalScopes()
            ->where('branch_id', $branchId)
            ->whereNull('deleted_at')
            ->whereKey($rawMaterialId)
            ->lockForUpdate()
            ->firstOrFail();

        $before = (float) $material->stock;
        $after = round($before - $quantity, 2);
        $unitCost = (float) $material->cost_per_unit;

        $material->update(['stock' => $after]);

        $movement = $this->recordMovement(
            branchId: $branchId,
            rawMaterialId: (int) $material->id,
            productId: null,
            userId: $userId,
            type: 'wastage',
            quantityChange: -abs($quantity),
            balanceBefore: $before,
            balanceAfter: $after,
            unitCost: $unitCost,
            referenceType: \App\Models\Wastage::class,
            referenceId: $referenceId,
            notes: $notes
        );

        return [
            'unit_cost' => $unitCost,
            'movement' => $movement,
        ];
    }

    private function recordMovement(
        int $branchId,
        ?int $rawMaterialId,
        ?int $productId,
        ?int $userId,
        string $type,
        float $quantityChange,
        float $balanceBefore,
        float $balanceAfter,
        float $unitCost,
        ?string $referenceType,
        ?int $referenceId,
        ?string $notes
    ): StockMovement {
        return StockMovement::create([
            'branch_id' => $branchId,
            'raw_material_id' => $rawMaterialId,
            'product_id' => $productId,
            'user_id' => $userId ?? (auth()->hasUser() ? (int) auth()->id() : null),
            'type' => $type,
            'quantity_change' => round($quantityChange, 2),
            'balance_before' => round($balanceBefore, 2),
            'balance_after' => round($balanceAfter, 2),
            'unit_cost' => round($unitCost, 2),
            'reference_type' => $referenceType,
            'reference_id' => $referenceId,
            'notes' => $notes,
            'created_at' => now(),
        ]);
    }
}
