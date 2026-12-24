<?php

use App\Http\Controllers\Api\V1\AuthController;
use App\Http\Controllers\Api\V1\CatalogInventoryApiController;
use App\Http\Controllers\Api\V1\FinanceAuditApiController;
use App\Http\Controllers\Api\V1\KdsShiftApiController;
use App\Http\Controllers\Api\V1\PosApiController;
use App\Http\Controllers\Api\V1\TransactionApiController;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Route;

/*
|--------------------------------------------------------------------------
| API Routes
|--------------------------------------------------------------------------
*/

Route::middleware('auth:sanctum')->get('/user', function (Request $request) {
    return $request->user();
});

Route::prefix('v1')->name('api.v1.')->group(function () {
    // Public auth & payment gateway webhook endpoints
    Route::post('auth/login', [AuthController::class, 'login'])
        ->middleware('throttle:api-login')
        ->name('auth.login');

    Route::post('webhooks/payments/{provider}', [PosApiController::class, 'paymentWebhook'])
        ->name('webhooks.payments');

    // Authenticated API (Sanctum Bearer Token or optional session cookie)
    Route::middleware(['auth:sanctum', 'api.active', 'api.branch'])->group(function () {
        // Auth & Context
        Route::post('auth/logout', [AuthController::class, 'logout'])->name('auth.logout');
        Route::get('me', [AuthController::class, 'me'])->name('me');
        Route::post('branches/switch', [AuthController::class, 'switchBranch'])->name('branches.switch');
        Route::get('settings', [AuthController::class, 'settings'])->name('settings.index');

        // Operational routes (owner, super_owner, cashier, legacy kitchen)
        Route::middleware('role:owner,cashier,kitchen')->group(function () {
            // POS (Offline-first ready)
            Route::get('pos/bootstrap', [PosApiController::class, 'bootstrap'])->name('pos.bootstrap');
            Route::get('pos/stock', [PosApiController::class, 'stock'])->name('pos.stock');
            Route::post('pos/checkout', [PosApiController::class, 'checkout'])
                ->middleware('throttle:api-checkout')
                ->name('pos.checkout');
            Route::post('pos/vouchers/validate', [PosApiController::class, 'validateVoucher'])
                ->middleware('throttle:api-voucher')
                ->name('pos.vouchers.validate');
            Route::post('pos/qris/generate', [PosApiController::class, 'generateQris'])->name('pos.qris.generate');

            // Transactions (Read, Receipt, Confirm Payment)
            Route::get('transactions', [TransactionApiController::class, 'index'])->name('transactions.index');
            Route::get('transactions/{transaction}', [TransactionApiController::class, 'show'])->name('transactions.show');
            Route::get('transactions/{transaction}/receipt-data', [TransactionApiController::class, 'receiptData'])->name('transactions.receipt-data');
            Route::patch('transactions/{transaction}/confirm-payment', [TransactionApiController::class, 'confirmPayment'])->name('transactions.confirm-payment');

            // KDS
            Route::get('kds/orders', [KdsShiftApiController::class, 'kdsOrders'])->name('kds.orders');
            Route::post('kds/orders/{transaction}/complete', [KdsShiftApiController::class, 'kdsComplete'])->name('kds.complete');

            // Shifts (note: static paths before {shift})
            Route::get('shifts/active', [KdsShiftApiController::class, 'activeShift'])->name('shifts.active');
            Route::post('shifts/open', [KdsShiftApiController::class, 'openShift'])->name('shifts.open');
            Route::get('shifts/summary', [KdsShiftApiController::class, 'shiftSummary'])->name('shifts.summary');
            Route::post('shifts/movements', [KdsShiftApiController::class, 'addMovement'])->name('shifts.movements');
            Route::post('shifts/close', [KdsShiftApiController::class, 'closeShift'])->name('shifts.close');
            Route::get('shifts/history', [KdsShiftApiController::class, 'shiftHistory'])->name('shifts.history');
            Route::get('shifts/{shift}', [KdsShiftApiController::class, 'showShift'])->name('shifts.show');

            // Catalog & Inventory (Read-only for staff)
            Route::get('products', [CatalogInventoryApiController::class, 'products'])->name('products.index');
            Route::get('categories', [CatalogInventoryApiController::class, 'categories'])->name('categories.index');
            Route::get('variations', [CatalogInventoryApiController::class, 'variations'])->name('variations.index');
            Route::get('addons', [CatalogInventoryApiController::class, 'addons'])->name('addons.index');
            Route::get('raw-materials', [CatalogInventoryApiController::class, 'rawMaterials'])->name('raw-materials.index');
            Route::get('vouchers', [CatalogInventoryApiController::class, 'vouchers'])->name('vouchers.index');
        });

        // Owner & Super Owner only routes
        Route::middleware('role:owner')->group(function () {
            Route::put('settings', [AuthController::class, 'updateSettings'])->name('settings.update');

            // Transaction management
            Route::post('transactions/{transaction}/void', [TransactionApiController::class, 'void'])->name('transactions.void');
            Route::post('transactions/import', [TransactionApiController::class, 'import'])->name('transactions.import');

            // Voucher mutations (strictly owner / super_owner)
            Route::post('vouchers', [CatalogInventoryApiController::class, 'storeVoucher'])->name('vouchers.store');
            Route::put('vouchers/{voucher}', [CatalogInventoryApiController::class, 'updateVoucher'])->name('vouchers.update');
            Route::delete('vouchers/{voucher}', [CatalogInventoryApiController::class, 'destroyVoucher'])->name('vouchers.destroy');

            // Stock Ledger & Audit Logs
            Route::get('stock-movements', [CatalogInventoryApiController::class, 'stockMovements'])->name('stock-movements.index');
            Route::get('audit-logs', [FinanceAuditApiController::class, 'auditLogs'])->name('audit-logs.index');

            // Finance & Reports
            Route::get('dashboard/summary', [FinanceAuditApiController::class, 'dashboardSummary'])->name('dashboard.summary');
            Route::get('finance/overview', [FinanceAuditApiController::class, 'financeOverview'])->name('finance.overview');
            Route::get('finance/profit-loss', [FinanceAuditApiController::class, 'profitLoss'])->name('finance.profit-loss');
            Route::get('reports/export', [FinanceAuditApiController::class, 'export'])->name('reports.export');

            // Expenses & Wastages
            Route::get('expenses', [FinanceAuditApiController::class, 'expenses'])->name('expenses.index');
            Route::post('expenses', [FinanceAuditApiController::class, 'storeExpense'])->name('expenses.store');
            Route::put('expenses/{expense}', [FinanceAuditApiController::class, 'updateExpense'])->name('expenses.update');
            Route::delete('expenses/{expense}', [FinanceAuditApiController::class, 'destroyExpense'])->name('expenses.destroy');

            Route::get('wastages', [FinanceAuditApiController::class, 'wastages'])->name('wastages.index');
            Route::post('wastages', [FinanceAuditApiController::class, 'storeWastage'])->name('wastages.store');
            Route::delete('wastages/{wastage}', [FinanceAuditApiController::class, 'destroyWastage'])->name('wastages.destroy');
        });
    });
});
