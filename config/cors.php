<?php

$rawOrigins = (string) env('CORS_ALLOWED_ORIGINS', 'http://localhost:3000,http://localhost:5173');
$allowedOrigins = array_values(array_filter(array_map('trim', explode(',', $rawOrigins))));
$supportsCredentials = filter_var(env('CORS_SUPPORTS_CREDENTIALS', true), FILTER_VALIDATE_BOOLEAN);

// Never allow wildcard origin '*' when credentials/cookies are enabled
if ($supportsCredentials) {
    $allowedOrigins = array_values(array_filter($allowedOrigins, fn (string $o) => $o !== '*'));
}

return [

    /*
    |--------------------------------------------------------------------------
    | Cross-Origin Resource Sharing (CORS) Configuration
    |--------------------------------------------------------------------------
    */

    'paths' => ['api/*', 'sanctum/csrf-cookie'],

    'allowed_methods' => ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],

    'allowed_origins' => $allowedOrigins,

    'allowed_origins_patterns' => [],

    'allowed_headers' => [
        'Accept',
        'Authorization',
        'Content-Type',
        'Idempotency-Key',
        'If-None-Match',
        'Origin',
        'X-Branch-Id',
        'X-Requested-With',
        'X-XSRF-TOKEN',
    ],

    'exposed_headers' => [
        'ETag',
        'X-Request-Id',
        'Retry-After',
    ],

    'max_age' => 3600,

    'supports_credentials' => $supportsCredentials,

];
