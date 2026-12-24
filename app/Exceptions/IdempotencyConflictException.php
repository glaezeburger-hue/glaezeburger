<?php

namespace App\Exceptions;

use RuntimeException;

class IdempotencyConflictException extends RuntimeException
{
    public function __construct(string $message = 'Idempotency key sudah digunakan dengan payload transaksi yang berbeda.')
    {
        parent::__construct($message, 409);
    }
}
