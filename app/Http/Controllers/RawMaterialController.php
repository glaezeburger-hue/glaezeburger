<?php

namespace App\Http\Controllers;

use App\Models\RawMaterial;
use Illuminate\Http\Request;
use Illuminate\Validation\Rule;

class RawMaterialController extends Controller
{
    public function __construct()
    {
        $this->middleware(function ($request, $next) {
            // Block data mutation if no specific branch is selected
            if (in_array($request->method(), ['POST', 'PUT', 'PATCH', 'DELETE']) && !session('current_branch_id')) {
                return back()->with('error', 'Harap pilih cabang spesifik sebelum melakukan perubahan data.');
            }
            return $next($request);
        })->only(['store', 'update', 'destroy']);
    }

    /**
     * Display a listing of the resource.
     */
    public function index(Request $request)
    {
        $query = RawMaterial::query();

        if ($request->filled('search')) {
            $search = $request->search;
            $query->where(function ($q) use ($search) {
                $q->where('name', 'like', '%' . $search . '%')
                  ->orWhere('sku', 'like', '%' . $search . '%');
            });
        }

        $rawMaterials = $query->latest()->paginate(10)->withQueryString();

        return view('raw-materials.index', compact('rawMaterials'));
    }

    /**
     * Store a newly created resource in storage.
     */
    public function store(Request $request)
    {
        $validated = $request->validate([
            'name' => 'required|string|max:255',
            'sku' => [
                'required', 
                'string', 
                Rule::unique('raw_materials')->where('branch_id', session('current_branch_id'))->whereNull('deleted_at')
            ],
            'unit' => 'required|string|max:50',
            'stock' => 'required|numeric|min:0',
            'low_stock_threshold' => 'required|numeric|min:0',
            'cost_per_unit' => 'required|numeric|min:0',
        ]);

        try {
            RawMaterial::create($validated);
            return redirect()->route('raw-materials.index')->with('success', 'Raw material added successfully.');
        } catch (\Exception $e) {
            return back()->with('error', $e->getMessage())->withInput();
        }
    }

    /**
     * Update the specified resource in storage.
     */
    public function update(Request $request, RawMaterial $rawMaterial)
    {
        $validated = $request->validate([
            'name' => 'required|string|max:255',
            'sku' => [
                'required', 
                'string', 
                Rule::unique('raw_materials')
                    ->where('branch_id', session('current_branch_id'))
                    ->whereNull('deleted_at')
                    ->ignore($rawMaterial->id)
            ],
            'unit' => 'required|string|max:50',
            'stock' => 'required|numeric|min:0',
            'low_stock_threshold' => 'required|numeric|min:0',
            'cost_per_unit' => 'required|numeric|min:0',
        ]);

        $costChanged = (float) $rawMaterial->cost_per_unit !== (float) $validated['cost_per_unit'];
        $rawMaterial->update($validated);

        if ($costChanged) {
            app(\App\Services\HppCalculationService::class)->syncCostsForBranch(
                (int) $rawMaterial->branch_id,
                (int) $rawMaterial->id
            );
        }

        return redirect()->route('raw-materials.index')->with('success', 'Raw material updated successfully.');
    }

    /**
     * Remove the specified resource from storage.
     */
    public function destroy(Request $request, RawMaterial $rawMaterial)
    {
        // Prevent deleting raw materials still referenced by active recipes, add-ons, or variations
        $activeProducts = $rawMaterial->products()
            ->withoutGlobalScopes()
            ->whereNull('products.deleted_at')
            ->pluck('products.name')
            ->all();

        $activeAddons = \App\Models\Addon::whereNull('deleted_at')
            ->whereHas('rawMaterials', fn ($q) => $q->withoutGlobalScopes()->where('raw_materials.id', $rawMaterial->id))
            ->pluck('name')
            ->all();

        $variationOptions = \App\Models\VariationOption::whereHas(
            'excludedIngredients',
            fn ($q) => $q->withoutGlobalScopes()->where('raw_materials.id', $rawMaterial->id)
        )->pluck('name')->all();

        $references = [];
        if (!empty($activeProducts)) {
            $references[] = 'Produk: ' . implode(', ', array_slice($activeProducts, 0, 5));
        }
        if (!empty($activeAddons)) {
            $references[] = 'Add-on: ' . implode(', ', array_slice($activeAddons, 0, 5));
        }
        if (!empty($variationOptions)) {
            $references[] = 'Variasi: ' . implode(', ', array_slice($variationOptions, 0, 5));
        }

        if (!empty($references)) {
            $msg = "Bahan baku '{$rawMaterial->name}' tidak dapat dihapus karena masih digunakan oleh " . implode('; ', $references) . '.';
            if ($request->expectsJson()) {
                return response()->json(['success' => false, 'message' => $msg], 422);
            }
            return redirect()->route('raw-materials.index')->with('error', $msg);
        }

        $rawMaterial->delete();

        if ($request->expectsJson()) {
            return response()->json(['success' => true, 'message' => 'Raw material deleted successfully.']);
        }

        return redirect()->route('raw-materials.index')->with('success', 'Raw material deleted successfully.');
    }
}
