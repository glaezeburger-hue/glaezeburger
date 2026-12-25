<?php

namespace App\Services;

use App\Models\Transaction;

class ReceiptService
{
    public function __construct(private readonly SettingService $settings)
    {
    }

    /**
     * Build canonical receipt JSON payload for both first print and reprint.
     */
    public function buildPayload(Transaction $transaction): array
    {
        $transaction->loadMissing([
            'items.product',
            'items.variations',
            'items.addons',
            'user',
            'voucher',
            'branch',
        ]);

        $branch = $transaction->branch;
        $branchId = (int) $transaction->branch_id;
        $logoUrl = (string) $this->settings->get('logo_url', '/images/glaeze-logo.png', $branchId);
        $brandName = (string) $this->settings->get('brand_name', 'GLÆZE Burger', $branchId);

        $receiptOptions = [
            'show_logo' => (bool) $this->settings->get('receipt_show_logo', true, $branchId),
            'show_notes' => (bool) $this->settings->get('receipt_show_notes', true, $branchId),
            'show_social' => (bool) $this->settings->get('receipt_show_social', true, $branchId),
            'show_cashier' => (bool) $this->settings->get('receipt_show_cashier', true, $branchId),
            'paper_width' => (string) $this->settings->get('receipt_paper_width', '58mm', $branchId),
            'copies' => max(1, min(3, (int) $this->settings->get('receipt_copies', 1, $branchId))),
            'auto_print' => (bool) $this->settings->get('receipt_auto_print', false, $branchId),
        ];

        return [
            'id' => $transaction->id,
            'invoice_number' => $transaction->invoice_number,
            'customer_name' => $transaction->customer_name,
            'created_at' => $transaction->created_at?->format('d/m/Y H:i'),
            'created_at_iso' => $transaction->created_at?->toIso8601String(),
            'cashier' => $transaction->user->name ?? 'N/A',
            'order_channel' => $transaction->order_channel ?? 'pos',
            'subtotal' => (float) $transaction->subtotal,
            'discount_amount' => (float) $transaction->discount_amount,
            'voucher_code' => $transaction->voucher->code ?? null,
            'voucher_discount_amount' => (float) $transaction->voucher_discount_amount,
            'net_sales' => (float) $transaction->net_sales,
            'tax_rate' => (float) ($transaction->tax_rate ?? 0),
            'tax_amount' => (float) $transaction->tax_amount,
            'total_amount' => (float) $transaction->total_amount,
            'payment_method' => $transaction->payment_method,
            'payment_status' => $transaction->payment_status,
            'payment_provider' => $transaction->payment_provider,
            'payment_reference' => $transaction->payment_reference,
            'cash_received' => $transaction->cash_received !== null ? (float) $transaction->cash_received : null,
            'change_amount' => $transaction->change_amount !== null ? (float) $transaction->change_amount : null,
            // Centralized brand logo URL (replaces mismatched localStorage keys)
            'brand_name' => $brandName,
            'logo_url' => $logoUrl,
            'receipt_options' => $receiptOptions,
            // Structured branch block for new SPA frontend
            'branch' => [
                'id' => $branch?->id,
                'name' => $branch?->name ?? $brandName,
                'code' => $branch?->code,
                'address' => $branch?->address ?? '',
                'city' => $branch?->city ?? '',
                'phone' => $branch?->phone,
                'receipt_header' => $branch?->receipt_header ?? 'Street Smash Burger',
                'receipt_footer' => $branch?->receipt_footer ?? 'Follow & Tag Us',
                'receipt_instagram' => $branch?->receipt_instagram ?? '@glaezeburger',
                'receipt_tiktok' => $branch?->receipt_tiktok ?? '@glaezeburger',
            ],
            // Backward-compatible flat keys for legacy bluetooth-printer.js
            'branch_name' => $branch?->name ?? $brandName,
            'branch_address' => $branch?->address ?? '',
            'branch_city' => $branch?->city ?? '',
            'receipt_header' => $branch?->receipt_header ?? 'Street Smash Burger',
            'receipt_footer' => $branch?->receipt_footer ?? 'Follow & Tag Us',
            'receipt_instagram' => $branch?->receipt_instagram ?? '@glaezeburger',
            'receipt_tiktok' => $branch?->receipt_tiktok ?? '@glaezeburger',
            'items' => $transaction->items->map(function ($item) {
                return [
                    'product_name' => $item->product->name ?? 'Deleted Product',
                    'quantity' => (int) $item->quantity,
                    'price' => (float) $item->price,
                    'cost_price' => (float) $item->cost_price,
                    'subtotal' => (float) $item->subtotal,
                    'notes' => $item->notes,
                    'variations' => $item->variations->map(fn ($var) => [
                        'group' => $var->variation_name,
                        'option' => $var->option_name,
                        'price_modifier' => (float) $var->price_modifier,
                    ])->values()->toArray(),
                    'addons' => $item->addons->map(fn ($addon) => [
                        'name' => $addon->addon_name,
                        'price' => (float) $addon->selling_price,
                        'quantity' => (int) $addon->quantity,
                    ])->values()->toArray(),
                ];
            })->values()->toArray(),
        ];
    }
}
