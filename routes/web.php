<?php

use Illuminate\Support\Facades\Route;
use App\Http\Controllers\DashboardController;
use App\Http\Controllers\ProductController;
use App\Http\Controllers\CategoryController;
use App\Http\Controllers\RawMaterialController;
use App\Http\Controllers\VoucherController;
use App\Http\Controllers\ExpenseController;
use App\Http\Controllers\FinanceController;
use App\Http\Controllers\PosController;
use App\Http\Controllers\TransactionController;
use App\Http\Controllers\KdsController;
use App\Http\Controllers\CashRegisterController;
use App\Http\Controllers\Admin\UserController;
use App\Http\Controllers\VariationController;
use App\Http\Controllers\BranchController;

/*
|--------------------------------------------------------------------------
| Web Routes
|--------------------------------------------------------------------------
|
| Here is where you can register web routes for your application. These
| routes are loaded by the RouteServiceProvider and all of them will
| be assigned to the "web" middleware group. Make something great!
|
*/

// Railway production healthcheck endpoint (public, lightweight DB ping)
Route::get('/up', function () {
    try {
        \Illuminate\Support\Facades\DB::connection()->getPdo();
        return response()->json([
            'status' => 'ok',
            'app' => config('app.name'),
            'timestamp' => now()->setTimezone('Asia/Jakarta')->toIso8601String(),
        ], 200);
    } catch (\Throwable $e) {
        return response()->json([
            'status' => 'error',
            'message' => 'Database connection failed.',
        ], 503);
    }
})->name('health.up');

// Primary entry point: redirect root directly to the new React 19 Offline-First SPA
Route::get('/', function () {
    return redirect('/pos');
})->name('home');

// Serve PWA service worker with root scope permission (fallback for non-Caddy environments)
Route::get('/sw.js', function () {
    $swPath = public_path('spa/sw.js');
    if (!is_file($swPath)) {
        abort(404);
    }
    return response()->file($swPath, [
        'Content-Type' => 'application/javascript; charset=UTF-8',
        'Service-Worker-Allowed' => '/',
        'Cache-Control' => 'no-cache, must-revalidate',
    ]);
})->name('spa.sw');

// Helper to serve the compiled React 19 SPA shell
$serveSpa = function () {
    $spaIndex = public_path('spa/index.html');
    if (!is_file($spaIndex)) {
        abort(404, 'SPA build belum tersedia. Jalankan npm --prefix frontend run build.');
    }
    return response()->file($spaIndex, [
        'Content-Type' => 'text/html; charset=UTF-8',
        'Cache-Control' => 'no-cache, must-revalidate',
    ]);
};

// Backwards-compatibility redirect for old /app/* bookmarks and PWA shortcuts
Route::get('/app/{any?}', function (\Illuminate\Http\Request $request, ?string $any = null) {
    $target = '/' . ltrim($any ?: 'pos', '/');
    $query = $request->getQueryString();
    return redirect($query ? "{$target}?{$query}" : $target, 301);
})->where('any', '.*')->name('spa.legacy-redirect');

// Primary React 19 SPA routes at root URL (no /app prefix)
Route::get('/{spaRoute}', $serveSpa)
    ->where('spaRoute', 'pos|kds|orders|shift|vouchers|products|variations|addons|inventory|expenses|reports|users|branches|import|settings')
    ->name('spa.page');

Route::middleware(['auth', 'branch'])->group(function () {

    // Legacy Blade UI fallback routes under /legacy/*
    // Note: The 9 GET index routes overridden by the root React SPA keep their original
    // route names here so legacy controllers & Blade views never throw RouteNotFoundException.
    Route::prefix('legacy')->group(function () {
        Route::middleware('role:super_owner')->group(function () {
            Route::get('branches', [BranchController::class, 'index'])->name('branches.index');
        });

        Route::middleware('role:owner')->group(function () {
            Route::get('dashboard', [DashboardController::class, 'index'])->name('legacy.dashboard');
            Route::get('products', [ProductController::class, 'index'])->name('products.index');
            Route::get('products/create', [ProductController::class, 'create'])->name('legacy.products.create');
            Route::get('products/{product}', [ProductController::class, 'show'])->name('legacy.products.show');
            Route::get('products/{product}/edit', [ProductController::class, 'edit'])->name('legacy.products.edit');
            Route::get('categories', [CategoryController::class, 'index'])->name('legacy.categories.index');
            Route::get('variations', [VariationController::class, 'index'])->name('variations.index');
            Route::get('addons', [\App\Http\Controllers\AddonController::class, 'index'])->name('addons.index');
            Route::get('transactions/import', [TransactionController::class, 'importForm'])->name('legacy.transactions.import');
            Route::get('finance', [FinanceController::class, 'dashboard'])->name('legacy.finance.dashboard');
            Route::get('finance/profit-loss', [FinanceController::class, 'profitLoss'])->name('legacy.finance.profit-loss');
            Route::get('expenses', [ExpenseController::class, 'index'])->name('expenses.index');
            Route::get('wastages', [ExpenseController::class, 'wastageIndex'])->name('legacy.wastages.index');
            Route::get('users', [UserController::class, 'index'])->name('admin.users.index');
            Route::get('users/create', [UserController::class, 'create'])->name('legacy.users.create');
            Route::get('users/{user}/edit', [UserController::class, 'edit'])->name('legacy.users.edit');
            Route::get('vouchers/create', [VoucherController::class, 'create'])->name('legacy.vouchers.create');
            Route::get('vouchers/{voucher}/edit', [VoucherController::class, 'edit'])->name('legacy.vouchers.edit');
        });

        Route::middleware('role:owner,cashier,kitchen')->group(function () {
            Route::get('pos', [PosController::class, 'index'])->name('pos.index');
            Route::get('kds', [KdsController::class, 'index'])->name('kds.index');
            Route::get('transactions', [TransactionController::class, 'index'])->name('legacy.transactions.index');
            Route::get('raw-materials', [RawMaterialController::class, 'index'])->name('legacy.raw-materials.index');
            Route::get('vouchers', [VoucherController::class, 'index'])->name('vouchers.index');
            Route::get('pos/shift', [CashRegisterController::class, 'index'])->name('legacy.pos.shift.index');
        });
    });

    // ==========================================
    // SUPER OWNER ONLY ROUTES (Branch Management)
    // ==========================================
    Route::middleware('role:super_owner')->group(function () {
        Route::resource('branches', BranchController::class)->except(['index', 'show', 'edit']);
        Route::post('branches/{branch}/toggle', [BranchController::class, 'toggleActive'])->name('branches.toggle');
    });

    // ==========================================
    // OWNER ONLY ROUTES (Management)
    // ==========================================
    Route::middleware('role:owner')->group(function () {
        Route::get('/dashboard', [DashboardController::class, 'index'])->name('dashboard');
        
        // Products (GET /products served by React SPA; mutations & sub-pages kept)
        Route::resource('products', ProductController::class)->except(['index']);
        Route::post('products/{product}/toggle-active', [ProductController::class, 'toggleActive'])->name('products.toggle-active');
        Route::post('products/{product}/duplicate', [ProductController::class, 'duplicate'])->name('products.duplicate');
        
        // Categories
        Route::resource('categories', CategoryController::class)->only(['index', 'store']);
        
        // Variations (GET /variations served by React SPA)
        Route::resource('variations', VariationController::class)->except(['index', 'create', 'edit', 'show']);

        // Add-ons (GET /addons served by React SPA)
        Route::resource('addons', \App\Http\Controllers\AddonController::class)->except(['index', 'create', 'edit', 'show']);
        Route::post('addons/sync-costs', [\App\Http\Controllers\AddonController::class, 'syncAllCosts'])->name('addons.sync-costs');
        
        // Transaction Management (Delete & Import)
        Route::get('transactions/import', [TransactionController::class, 'importForm'])->name('transactions.import');
        Route::post('transactions/import', [TransactionController::class, 'importStore'])->name('transactions.import.store');
        Route::delete('transactions/{transaction}', [TransactionController::class, 'destroy'])->name('transactions.destroy');

        // Finance & Reporting
        Route::get('finance', [FinanceController::class, 'dashboard'])->name('finance.dashboard');
        Route::get('finance/profit-loss', [FinanceController::class, 'profitLoss'])->name('finance.profit-loss');

        // Expenses (GET /expenses served by React SPA)
        Route::resource('expenses', ExpenseController::class)->except(['index', 'show', 'create', 'edit']);

        // Wastages
        Route::get('wastages', [ExpenseController::class, 'wastageIndex'])->name('wastages.index');
        Route::post('wastages', [ExpenseController::class, 'storeWastage'])->name('wastages.store');
        Route::delete('wastages/{wastage}', [ExpenseController::class, 'destroyWastage'])->name('wastages.destroy');

        // Expense Categories API
        Route::get('expense-categories', [ExpenseController::class, 'categories'])->name('expense-categories.index');
        Route::post('expense-categories', [ExpenseController::class, 'storeCategory'])->name('expense-categories.store');

        // User Management (GET /users served by React SPA)
        Route::resource('users', UserController::class)->except(['index'])->names('admin.users');

        // Vouchers (Mutations: owner & super_owner only)
        Route::resource('vouchers', VoucherController::class)->only(['create', 'store', 'edit', 'update', 'destroy']);
    });

    // ==========================================
    // OWNER & STAFF ROUTES (Operations)
    // ==========================================
    Route::middleware('role:owner,cashier,kitchen')->group(function () {
        // Point of Sale (GET /pos served by React SPA)
        Route::post('pos/checkout', [TransactionController::class, 'store'])->name('pos.checkout');
        Route::post('pos/qris/generate', [PosController::class, 'generateQris'])->name('pos.qris.generate');
        Route::get('pos/refresh-stock', [PosController::class, 'refreshStock'])->name('pos.refresh-stock');
        Route::post('pos/vouchers/apply', [\App\Http\Controllers\VoucherController::class, 'validateVoucher'])->name('pos.vouchers.apply');
        Route::get('transactions/{transaction}/receipt', [TransactionController::class, 'showReceipt'])->name('transactions.receipt');
        Route::get('transactions/{transaction}/receipt-data', [TransactionController::class, 'receiptData'])->name('transactions.receipt-data');
        Route::patch('transactions/{transaction}/payment', [TransactionController::class, 'confirmPayment'])->name('transactions.payment.confirm');

        // Kitchen Display System (KDS) - Unified (GET /kds served by React SPA)
        Route::get('api/kds/orders', [KdsController::class, 'getPendingOrders']);
        Route::post('api/kds/orders/{transaction}/complete', [KdsController::class, 'markAsComplete']);

        // Order History (View only for Staff)
        Route::get('transactions', [TransactionController::class, 'index'])->name('transactions.index');
        Route::get('transactions/{transaction}', [TransactionController::class, 'show'])->name('transactions.show');
        Route::patch('transactions/{transaction}/status', [TransactionController::class, 'updateStatus'])->name('transactions.status');

        // Raw Materials (Staff can add/update stock)
        Route::resource('raw-materials', RawMaterialController::class)->except(['create', 'edit', 'show']);

        // Cash Register / Shift Management
        Route::get('pos/shift', [CashRegisterController::class, 'index'])->name('pos.shift.index');
        Route::get('pos/shift/history', [CashRegisterController::class, 'history'])->name('pos.shift.history');
        Route::get('pos/shift/open-form', [CashRegisterController::class, 'openForm'])->name('pos.shift.open-form');
        Route::post('pos/shift/open', [CashRegisterController::class, 'openShift'])->name('pos.shift.open');
        Route::get('pos/shift/summary', [CashRegisterController::class, 'getSummary'])->name('pos.shift.summary');
        Route::post('pos/shift/movement', [CashRegisterController::class, 'addCashMovement'])->name('pos.shift.movement');
        Route::post('pos/shift/close', [CashRegisterController::class, 'closeShift'])->name('pos.shift.close');
        Route::get('pos/shift/active', [CashRegisterController::class, 'getActiveShift'])->name('pos.shift.active');
        Route::get('pos/shift/{shift}', [CashRegisterController::class, 'show'])->name('pos.shift.show');
    });

});

require __DIR__.'/auth.php';

