<?php

namespace App\Services;

use App\Models\CashMovement;
use App\Models\Expense;
use App\Models\ExpenseCategory;
use App\Models\ExpenseRestockItem;
use App\Models\RawMaterial;
use App\Models\Wastage;
use Illuminate\Http\UploadedFile;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Storage;
use RuntimeException;

class ExpenseService
{
    public function __construct(
        private readonly InventoryService $inventory,
        private readonly ShiftService $shifts,
        private readonly AuditLogService $audit
    ) {
    }

    /**
     * Create an expense (with optional restock items & CashMovement sync).
     */
    public function create(array $data, int $branchId, int $userId, ?UploadedFile $receipt = null): Expense
    {
        return DB::transaction(function () use ($data, $branchId, $userId, $receipt) {
            $category = ExpenseCategory::findOrFail($data['expense_category_id']);
            $restockItems = $this->normalizeRestockItems($category, $data['restock_items'] ?? []);

            $amount = (float) ($data['amount'] ?? 0);
            if ($category->is_restock && !empty($restockItems)) {
                $amount = $this->sumRestockTotal($restockItems);
            }

            $payload = [
                'branch_id' => $branchId,
                'expense_category_id' => $category->id,
                'user_id' => $userId,
                'description' => $data['description'],
                'amount' => round($amount, 2),
                'expense_date' => $data['expense_date'],
                'payment_method' => $data['payment_method'],
                'notes' => $data['notes'] ?? null,
            ];

            if ($receipt) {
                $payload['receipt_image'] = $receipt->store('receipts', 'public');
            }

            $expense = Expense::create($payload);

            // Restock items -> Weighted Average Cost + stock_movements + HPP sync
            foreach ($restockItems as $item) {
                ExpenseRestockItem::create([
                    'expense_id' => $expense->id,
                    'raw_material_id' => $item['raw_material_id'],
                    'quantity' => $item['quantity'],
                    'unit_cost' => $item['unit_cost'],
                ]);

                $this->inventory->restock(
                    rawMaterialId: $item['raw_material_id'],
                    quantity: $item['quantity'],
                    incomingUnitCost: $item['unit_cost'],
                    branchId: $branchId,
                    referenceType: Expense::class,
                    referenceId: (int) $expense->id,
                    userId: $userId,
                    notes: 'Restock: ' . $expense->description
                );
            }

            // Cash movement sync
            if ($expense->payment_method === 'Cash') {
                $activeShift = $this->shifts->getActiveShift($branchId);
                if ($activeShift) {
                    CashMovement::create([
                        'cash_register_id' => $activeShift->id,
                        'user_id' => $userId,
                        'expense_id' => $expense->id,
                        'type' => 'out',
                        'amount' => $expense->amount,
                        'reason' => 'Pengeluaran: ' . $expense->description,
                    ]);
                }
            }

            $this->audit->log('expense.created', $expense, null, [
                'amount' => (float) $expense->amount,
                'payment_method' => $expense->payment_method,
                'is_restock' => (bool) $category->is_restock,
            ], $branchId, $userId);

            return $expense->fresh(['category', 'restockItems.rawMaterial']);
        });
    }

    /**
     * Update an existing expense — reverses old restock & syncs linked CashMovement cleanly.
     */
    public function update(Expense $expense, array $data, int $userId, ?UploadedFile $receipt = null): Expense
    {
        return DB::transaction(function () use ($expense, $data, $userId, $receipt) {
            $expense = Expense::withoutGlobalScopes()->whereKey($expense->id)->lockForUpdate()->firstOrFail();
            $branchId = (int) $expense->branch_id;
            $oldValues = $expense->only(['expense_category_id', 'description', 'amount', 'expense_date', 'payment_method', 'notes']);

            $category = ExpenseCategory::findOrFail($data['expense_category_id']);
            $restockItems = $this->normalizeRestockItems($category, $data['restock_items'] ?? []);

            // Reverse previous restock items if any
            $existingRestock = $expense->restockItems()->get();
            foreach ($existingRestock as $oldItem) {
                $mat = RawMaterial::withoutGlobalScopes()->withTrashed()->find($oldItem->raw_material_id);
                if ($mat) {
                    $this->inventory->deductRawMaterial(
                        templateMaterial: $mat,
                        quantity: (float) $oldItem->quantity,
                        branchId: $branchId,
                        type: 'adjustment',
                        referenceType: Expense::class,
                        referenceId: (int) $expense->id,
                        userId: $userId,
                        notes: 'Reversal edit restock: ' . $expense->description,
                        allowNegative: true
                    );
                }
                $oldItem->delete();
            }

            $amount = (float) ($data['amount'] ?? 0);
            if ($category->is_restock && !empty($restockItems)) {
                $amount = $this->sumRestockTotal($restockItems);
            }

            $updates = [
                'expense_category_id' => $category->id,
                'description' => $data['description'],
                'amount' => round($amount, 2),
                'expense_date' => $data['expense_date'],
                'payment_method' => $data['payment_method'],
                'notes' => $data['notes'] ?? null,
            ];

            if ($receipt) {
                if ($expense->receipt_image) {
                    Storage::disk('public')->delete($expense->receipt_image);
                }
                $updates['receipt_image'] = $receipt->store('receipts', 'public');
            }

            $expense->update($updates);

            // Apply new restock items
            foreach ($restockItems as $item) {
                ExpenseRestockItem::create([
                    'expense_id' => $expense->id,
                    'raw_material_id' => $item['raw_material_id'],
                    'quantity' => $item['quantity'],
                    'unit_cost' => $item['unit_cost'],
                ]);

                $this->inventory->restock(
                    rawMaterialId: $item['raw_material_id'],
                    quantity: $item['quantity'],
                    incomingUnitCost: $item['unit_cost'],
                    branchId: $branchId,
                    referenceType: Expense::class,
                    referenceId: (int) $expense->id,
                    userId: $userId,
                    notes: 'Restock (edit): ' . $expense->description
                );
            }

            // Sync linked CashMovement
            $linkedMovement = CashMovement::where('expense_id', $expense->id)->first();
            if ($expense->payment_method === 'Cash') {
                if ($linkedMovement) {
                    $linkedMovement->update([
                        'amount' => $expense->amount,
                        'reason' => 'Pengeluaran: ' . $expense->description,
                    ]);
                } else {
                    $activeShift = $this->shifts->getActiveShift($branchId);
                    if ($activeShift) {
                        CashMovement::create([
                            'cash_register_id' => $activeShift->id,
                            'user_id' => $userId,
                            'expense_id' => $expense->id,
                            'type' => 'out',
                            'amount' => $expense->amount,
                            'reason' => 'Pengeluaran: ' . $expense->description,
                        ]);
                    }
                }
            } elseif ($linkedMovement) {
                $linkedMovement->delete();
            }

            $this->audit->log('expense.updated', $expense, $oldValues, $expense->only(['expense_category_id', 'description', 'amount', 'expense_date', 'payment_method', 'notes']), $branchId, $userId);

            return $expense->fresh(['category', 'restockItems.rawMaterial']);
        });
    }

    /**
     * Delete an expense — restores restock stock & removes linked CashMovement.
     */
    public function delete(Expense $expense, int $userId): void
    {
        DB::transaction(function () use ($expense, $userId) {
            $expense = Expense::withoutGlobalScopes()->whereKey($expense->id)->lockForUpdate()->firstOrFail();
            $branchId = (int) $expense->branch_id;
            $snapshot = $expense->only(['description', 'amount', 'payment_method', 'expense_date']);

            // Reverse restock items via InventoryService (records stock_movements)
            foreach ($expense->restockItems()->get() as $item) {
                $mat = RawMaterial::withoutGlobalScopes()->withTrashed()->find($item->raw_material_id);
                if ($mat) {
                    $this->inventory->deductRawMaterial(
                        templateMaterial: $mat,
                        quantity: (float) $item->quantity,
                        branchId: $branchId,
                        type: 'adjustment',
                        referenceType: Expense::class,
                        referenceId: (int) $expense->id,
                        userId: $userId,
                        notes: 'Hapus expense restock: ' . $expense->description,
                        allowNegative: true
                    );
                }
            }

            // Delete linked CashMovement so drawer balance stays accurate
            CashMovement::where('expense_id', $expense->id)->delete();

            if ($expense->receipt_image) {
                Storage::disk('public')->delete($expense->receipt_image);
            }

            $expense->delete();

            $this->audit->log('expense.deleted', $expense, $snapshot, null, $branchId, $userId);
        });
    }

    /**
     * Record wastage with snapshotted unit_cost and stock_movements ledger entry.
     */
    public function createWastage(array $data, int $branchId, int $userId): Wastage
    {
        return DB::transaction(function () use ($data, $branchId, $userId) {
            $wastage = Wastage::create([
                'branch_id' => $branchId,
                'raw_material_id' => (int) $data['raw_material_id'],
                'user_id' => $userId,
                'quantity' => (float) $data['quantity'],
                'unit_cost' => 0,
                'reason' => $data['reason'],
                'description' => $data['description'] ?? null,
                'wastage_date' => $data['wastage_date'],
            ]);

            $result = $this->inventory->recordWastage(
                rawMaterialId: (int) $data['raw_material_id'],
                quantity: (float) $data['quantity'],
                branchId: $branchId,
                referenceId: (int) $wastage->id,
                userId: $userId,
                notes: "Wastage ({$data['reason']}): " . ($data['description'] ?? '-')
            );

            $wastage->update(['unit_cost' => $result['unit_cost']]);

            return $wastage->fresh('rawMaterial');
        });
    }

    /**
     * Delete wastage and restore stock via InventoryService.
     */
    public function deleteWastage(Wastage $wastage, int $userId): void
    {
        DB::transaction(function () use ($wastage, $userId) {
            $wastage = Wastage::withoutGlobalScopes()->whereKey($wastage->id)->lockForUpdate()->firstOrFail();
            $material = RawMaterial::withoutGlobalScopes()->withTrashed()->find($wastage->raw_material_id);

            if ($material) {
                $this->inventory->restoreRawMaterial(
                    templateMaterial: $material,
                    quantity: (float) $wastage->quantity,
                    branchId: (int) $wastage->branch_id,
                    type: 'void_restore',
                    referenceType: Wastage::class,
                    referenceId: (int) $wastage->id,
                    userId: $userId,
                    notes: 'Hapus wastage #' . $wastage->id
                );
            }

            $wastage->delete();
        });
    }

    /**
     * @return array<int, array{raw_material_id: int, quantity: float, unit_cost: float}>
     */
    private function normalizeRestockItems(ExpenseCategory $category, array $rawItems): array
    {
        if (!$category->is_restock) {
            return [];
        }

        $items = [];
        foreach ($rawItems as $row) {
            if (empty($row['raw_material_id']) && empty($row['quantity']) && empty($row['unit_cost'])) {
                continue;
            }
            if (empty($row['raw_material_id']) || !isset($row['quantity']) || (float) $row['quantity'] <= 0 || !isset($row['unit_cost']) || (float) $row['unit_cost'] < 0) {
                throw new RuntimeException('Setiap baris restock harus memiliki bahan baku, jumlah (> 0), dan harga satuan (>= 0) yang lengkap.');
            }
            $items[] = [
                'raw_material_id' => (int) $row['raw_material_id'],
                'quantity' => (float) $row['quantity'],
                'unit_cost' => (float) $row['unit_cost'],
            ];
        }

        if (empty($items)) {
            throw new RuntimeException('Kategori restock wajib menyertakan minimal 1 item bahan baku.');
        }

        return $items;
    }

    private function sumRestockTotal(array $restockItems): float
    {
        $total = 0.0;
        foreach ($restockItems as $item) {
            $total += $item['quantity'] * $item['unit_cost'];
        }
        return round($total, 2);
    }
}
