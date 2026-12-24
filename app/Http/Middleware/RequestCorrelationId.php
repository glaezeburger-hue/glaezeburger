<?php

namespace App\Http\Middleware;

use Closure;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Log;
use Illuminate\Support\Str;
use Symfony\Component\HttpFoundation\Response;

class RequestCorrelationId
{
    public const HEADER = 'X-Request-Id';

    /**
     * Attach a unique correlation ID to every request, log context, and HTTP response
     * so checkout, QRIS, and webhook errors are easily traceable in Railway JSON logs.
     */
    public function handle(Request $request, Closure $next): Response
    {
        $incoming = trim((string) $request->header(self::HEADER, ''));
        $requestId = ($incoming !== '' && strlen($incoming) <= 100 && preg_match('/^[A-Za-z0-9._-]+$/', $incoming))
            ? $incoming
            : (string) Str::uuid();

        $request->headers->set(self::HEADER, $requestId);
        $request->attributes->set('request_id', $requestId);

        Log::withContext([
            'request_id' => $requestId,
            'method' => $request->method(),
            'path' => $request->path(),
            'ip' => $request->ip(),
        ]);

        $response = $next($request);
        $response->headers->set(self::HEADER, $requestId);

        return $response;
    }
}
