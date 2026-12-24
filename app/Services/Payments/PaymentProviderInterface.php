<?php

namespace App\Services\Payments;

use App\Models\Transaction;

interface PaymentProviderInterface
{
    public function providerCode(): string;

    /**
     * Create or generate payment instructions (e.g., QRIS string / payment URL) for a transaction.
     */
    public function createCharge(Transaction $transaction): array;

    /**
     * Verify incoming webhook signature and return normalized payment update.
     */
    public function verifyWebhook(array $payload, array $headers): array;
}
