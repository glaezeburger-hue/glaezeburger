<?php

namespace App\Http\Controllers;

use App\Models\CashMovement;
use App\Models\CashRegister;
use App\Models\Transaction;
use App\Services\ShiftService;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;

class CashRegisterController extends Controller
{
    public function __construct(private readonly ShiftService $shifts)
    {
        $this->middleware(function ($request, $next) {
            if (!session('current_branch_id')) {
                if ($request->expectsJson()) {
                    return response()->json(['success' => false, 'message' => 'Harap pilih cabang spesifik.'], 403);
                }
                return redirect()->route('dashboard')->with('error', 'Akses Ditolak: Harap pilih cabang spesifik untuk mengelola Kasir.');
            }
            return $next($request);
        });
    }

    public function index()
    {
        $activeShift = $this->shifts->getActiveShift((int) session('current_branch_id'));
        $summary = null;

        if ($activeShift) {
            $summary = $this->shifts->calculateSummary($activeShift);
            $activeShift->load(['cashMovements.user']);
        }

        return view('pos.shift', compact('activeShift', 'summary'));
    }

    public function getActiveShift()
    {
        $shift = $this->shifts->getActiveShift((int) session('current_branch_id'));

        return response()->json([
            'success' => true,
            'shift' => $shift,
        ]);
    }

    public function openShift(Request $request)
    {
        $request->validate([
            'opening_balance' => 'required|numeric|min:0',
        ]);

        try {
            $shift = $this->shifts->openShift(
                (int) session('current_branch_id'),
                (int) auth()->id(),
                (float) $request->opening_balance
            );

            return response()->json([
                'success' => true,
                'message' => 'Shift opened successfully.',
                'shift' => $shift,
            ]);
        } catch (\RuntimeException $e) {
            return response()->json([
                'success' => false,
                'message' => $e->getMessage(),
            ], 422);
        }
    }

    public function getSummary()
    {
        $shift = $this->shifts->getActiveShift((int) session('current_branch_id'));

        if (!$shift) {
            return response()->json(['success' => false, 'message' => 'No active shift found.'], 404);
        }

        return response()->json([
            'success' => true,
            'summary' => $this->shifts->calculateSummary($shift),
        ]);
    }

    public function addCashMovement(Request $request)
    {
        $request->validate([
            'type' => 'required|in:in,out',
            'amount' => 'required|numeric|min:0.01',
            'reason' => 'required|string|max:255',
        ]);

        $shift = $this->shifts->getActiveShift((int) session('current_branch_id'));
        if (!$shift) {
            return response()->json(['success' => false, 'message' => 'No active shift found.'], 403);
        }

        $movement = CashMovement::create([
            'cash_register_id' => $shift->id,
            'user_id' => auth()->id(),
            'type' => $request->type,
            'amount' => round((float) $request->amount, 2),
            'reason' => $request->reason,
        ]);

        return response()->json([
            'success' => true,
            'message' => ucfirst($request->type) . ' movement recorded.',
            'movement' => $movement,
        ]);
    }

    public function history()
    {
        $shifts = CashRegister::with('user')
            ->where('status', 'closed')
            ->latest('closed_at')
            ->paginate(10);

        $stats = CashRegister::where('status', 'closed')
            ->select([
                DB::raw('COUNT(*) as total_shifts'),
                DB::raw('COALESCE(SUM(total_cash_sales), 0) as total_cash'),
                DB::raw('COALESCE(SUM(total_qris_sales), 0) as total_qris'),
                DB::raw('COALESCE(SUM(difference), 0) as total_diff'),
            ])
            ->first();

        return view('pos.shift-history', compact('shifts', 'stats'));
    }

    public function show(CashRegister $shift)
    {
        $summary = $this->shifts->calculateSummary($shift);

        $transactions = Transaction::with('user')
            ->where('cash_register_id', $shift->id)
            ->latest()
            ->get();

        $movements = CashMovement::with('user')
            ->where('cash_register_id', $shift->id)
            ->latest()
            ->get();

        return view('pos.shift-details', compact('shift', 'summary', 'transactions', 'movements'));
    }

    public function closeShift(Request $request)
    {
        $request->validate([
            'closing_balance' => 'required|numeric|min:0',
            'notes' => 'nullable|string|max:1000',
        ]);

        try {
            $shift = $this->shifts->closeShift(
                (int) session('current_branch_id'),
                (float) $request->closing_balance,
                $request->notes,
                (int) auth()->id()
            );

            return response()->json([
                'success' => true,
                'message' => 'Shift closed successfully.',
                'shift' => $shift,
            ]);
        } catch (\RuntimeException $e) {
            return response()->json([
                'success' => false,
                'message' => $e->getMessage(),
            ], 422);
        }
    }
}
