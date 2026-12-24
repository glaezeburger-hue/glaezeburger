<?php

namespace App\Models;

use App\Traits\BranchScope;
use Illuminate\Database\Eloquent\Model;

class StockMovement extends Model
{
    use BranchScope;

    public const UPDATED_AT = null;

    protected $fillable = [
        'branch_id',
        'raw_material_id',
        'product_id',
        'user_id',
        'type',
        'quantity_change',
        'balance_before',
        'balance_after',
        'unit_cost',
        'reference_type',
        'reference_id',
        'notes',
        'created_at',
    ];

    protected $casts = [
        'quantity_change' => 'decimal:2',
        'balance_before' => 'decimal:2',
        'balance_after' => 'decimal:2',
        'unit_cost' => 'decimal:2',
        'created_at' => 'datetime',
    ];

    public function rawMaterial()
    {
        return $this->belongsTo(RawMaterial::class)->withoutGlobalScopes();
    }

    public function product()
    {
        return $this->belongsTo(Product::class)->withoutGlobalScopes();
    }

    public function user()
    {
        return $this->belongsTo(User::class)->withTrashed();
    }
}
