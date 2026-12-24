<?php

namespace App\Models;

use App\Traits\BranchScope;
use Illuminate\Database\Eloquent\Model;

class Wastage extends Model
{
    use BranchScope;

    protected $fillable = [
        'raw_material_id',
        'user_id',
        'branch_id',
        'quantity',
        'unit_cost',
        'reason',
        'description',
        'wastage_date',
    ];

    protected $casts = [
        'wastage_date' => 'date',
        'quantity' => 'decimal:2',
        'unit_cost' => 'decimal:2',
    ];

    public function rawMaterial()
    {
        return $this->belongsTo(RawMaterial::class)->withoutGlobalScopes();
    }

    public function user()
    {
        return $this->belongsTo(User::class)->withTrashed();
    }
}
