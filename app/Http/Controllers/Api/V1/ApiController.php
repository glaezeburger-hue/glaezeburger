<?php

namespace App\Http\Controllers\Api\V1;

use App\Http\Controllers\Controller;
use Illuminate\Contracts\Pagination\LengthAwarePaginator;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;

abstract class ApiController extends Controller
{
    protected function ok(mixed $data = null, string $message = 'OK', ?array $meta = null, int $status = 200): JsonResponse
    {
        return response()->json([
            'success' => true,
            'message' => $message,
            'data' => $data,
            'meta' => $meta,
            'errors' => null,
        ], $status);
    }

    protected function fail(string $message, int $status = 400, mixed $errors = null, mixed $data = null): JsonResponse
    {
        return response()->json([
            'success' => false,
            'message' => $message,
            'data' => $data,
            'meta' => null,
            'errors' => $errors,
        ], $status);
    }

    protected function paginated(LengthAwarePaginator $paginator, string $resourceClass, string $message = 'OK'): JsonResponse
    {
        return $this->ok(
            data: $resourceClass::collection($paginator->items())->resolve(),
            message: $message,
            meta: [
                'current_page' => $paginator->currentPage(),
                'last_page' => $paginator->lastPage(),
                'per_page' => $paginator->perPage(),
                'total' => $paginator->total(),
                'from' => $paginator->firstItem(),
                'to' => $paginator->lastItem(),
            ]
        );
    }

    /**
     * Return JSON payload with deterministic ETag header and handle If-None-Match -> 304 Not Modified.
     * Excludes volatile fields (like `sync_timestamp`) from the hash so unchanged payloads always yield 304.
     */
    protected function withEtag(Request $request, array $payload, string $message = 'OK'): JsonResponse
    {
        $hashable = $payload;
        unset($hashable['sync_timestamp']);

        $etag = '"' . hash('sha256', json_encode($hashable)) . '"';
        $ifNoneMatch = trim((string) $request->header('If-None-Match'));

        if ($ifNoneMatch !== '' && ($ifNoneMatch === $etag || $ifNoneMatch === 'W/' . $etag)) {
            return response()->json(null, 304)->header('ETag', $etag);
        }

        return $this->ok($payload, $message)->header('ETag', $etag);
    }

    protected function resolveBranchId(Request $request): ?int
    {
        $id = $request->attributes->get('branch_id');
        if ($id !== null) {
            return (int) $id;
        }
        if (app()->bound('api_branch_id')) {
            $bound = app('api_branch_id');
            return $bound !== null ? (int) $bound : null;
        }
        return null;
    }

    protected function perPage(Request $request, int $default = 15, int $max = 100): int
    {
        return max(1, min($max, (int) $request->query('per_page', $default)));
    }
}
