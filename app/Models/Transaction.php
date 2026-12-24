<?php

namespace App\Models;

use App\Traits\BranchScope;
use Illuminate\Database\Eloquent\Factories\HasFactory;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\SoftDeletes;

class Transaction extends Model
{
    use HasFactory, SoftDeletes, BranchScope;

    protected $fillable = [
        'invoice_number',
        'idempotency_key',
        'customer_name',
        'user_id',
        'branch_id',
        'subtotal',
        'discount_type',
        'discount_value',
        'discount_amount',
        'net_sales',
        'tax_rate',
        'tax_amount',
        'total_amount',
        'cash_received',
        'change_amount',
        'voucher_id',
        'voucher_discount_amount',
        'payment_method',
        'payment_provider',
        'payment_status',
        'order_status',
        'order_channel',
        'platform_commission_amount',
        'completed_at',
        'voided_at',
        'voided_by',
        'void_reason',
        'is_imported',
        'payment_reference',
        'external_payment_id',
        'payment_expires_at',
        'payment_confirmed_at',
        'payment_confirmed_by',
        'cash_register_id',
    ];

    protected $casts = [
        'is_imported' => 'boolean',
        'subtotal' => 'decimal:2',
        'discount_value' => 'decimal:2',
        'discount_amount' => 'decimal:2',
        'voucher_discount_amount' => 'decimal:2',
        'net_sales' => 'decimal:2',
        'tax_rate' => 'decimal:2',
        'tax_amount' => 'decimal:2',
        'total_amount' => 'decimal:2',
        'cash_received' => 'decimal:2',
        'change_amount' => 'decimal:2',
        'platform_commission_amount' => 'decimal:2',
        'completed_at' => 'datetime',
        'voided_at' => 'datetime',
        'payment_expires_at' => 'datetime',
        'payment_confirmed_at' => 'datetime',
    ];

    public function items()
    {
        return $this->hasMany(TransactionItem::class);
    }

    public function transactionItems()
    {
        return $this->items();
    }

    public function user()
    {
        return $this->belongsTo(User::class)->withTrashed();
    }

    public function voucher()
    {
        return $this->belongsTo(Voucher::class);
    }

    public function cashRegister()
    {
        return $this->belongsTo(CashRegister::class);
    }

    public function confirmedBy()
    {
        return $this->belongsTo(User::class, 'payment_confirmed_by')->withTrashed();
    }

    public function voidedBy()
    {
        return $this->belongsTo(User::class, 'voided_by')->withTrashed();
    }

    /**
     * Generate a unique invoice number with branch code prefix via atomic InvoiceNumberService.
     */
    public static function generateInvoiceNumber(?string $branchCode = null, ?int $branchId = null, ?\Carbon\CarbonInterface $date = null): string
    {
        return app(\App\Services\InvoiceNumberService::class)->next($branchId, $branchCode, $date);
    }
}
