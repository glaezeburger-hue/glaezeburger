<?php

namespace App\Exceptions;

use Illuminate\Auth\Access\AuthorizationException;
use Illuminate\Auth\AuthenticationException;
use Illuminate\Database\Eloquent\ModelNotFoundException;
use Illuminate\Foundation\Exceptions\Handler as ExceptionHandler;
use Illuminate\Http\Exceptions\ThrottleRequestsException;
use Illuminate\Http\Request;
use Illuminate\Session\TokenMismatchException;
use Illuminate\Validation\ValidationException;
use Symfony\Component\HttpKernel\Exception\HttpExceptionInterface;
use Symfony\Component\HttpKernel\Exception\NotFoundHttpException;
use Throwable;

class Handler extends ExceptionHandler
{
    protected $dontFlash = [
        'current_password',
        'password',
        'password_confirmation',
    ];

    public function register(): void
    {
        $this->renderable(function (Throwable $e, Request $request) {
            if (!$request->is('api/v1/*') && !$request->is('api/v1')) {
                return null;
            }

            if ($e instanceof ValidationException) {
                return $this->jsonError($e->getMessage() ?: 'Validasi gagal.', 422, $e->errors());
            }

            if ($e instanceof AuthenticationException) {
                return $this->jsonError('Autentikasi diperlukan. Silakan login terlebih dahulu.', 401);
            }

            if ($e instanceof AuthorizationException) {
                return $this->jsonError($e->getMessage() ?: 'Anda tidak memiliki izin untuk mengakses sumber daya ini.', 403);
            }

            if ($e instanceof IdempotencyConflictException) {
                return $this->jsonError($e->getMessage(), 409);
            }

            if ($e instanceof TokenMismatchException) {
                return $this->jsonError('CSRF token tidak valid atau sesi telah berakhir.', 419);
            }

            if ($e instanceof ThrottleRequestsException) {
                return $this->jsonError('Terlalu banyak permintaan. Silakan coba lagi beberapa saat.', 429);
            }

            if ($e instanceof ModelNotFoundException || $e instanceof NotFoundHttpException) {
                return $this->jsonError('Data atau endpoint yang diminta tidak ditemukan.', 404);
            }

            if ($e instanceof HttpExceptionInterface) {
                $status = $e->getStatusCode();
                $message = $e->getMessage() ?: 'Terjadi kesalahan permintaan.';
                return $this->jsonError($message, $status);
            }

            \Log::error('API v1 unhandled exception: ' . $e->getMessage(), [
                'path' => $request->path(),
                'method' => $request->method(),
                'user_id' => $request->user()?->id,
            ]);

            return $this->jsonError(
                config('app.debug') ? $e->getMessage() : 'Terjadi kesalahan internal pada server.',
                500
            );
        });
    }

    private function jsonError(string $message, int $status, mixed $errors = null)
    {
        return response()->json([
            'success' => false,
            'message' => $message,
            'data' => null,
            'meta' => null,
            'errors' => $errors,
        ], $status);
    }
}
