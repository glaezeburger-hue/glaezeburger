import type { ApiResponse } from '@/types/api';

export class ApiError extends Error {
  status: number;
  errors: Record<string, string[]> | null;
  requestId: string | null;

  constructor(
    message: string,
    status: number,
    errors: Record<string, string[]> | null = null,
    requestId: string | null = null
  ) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.errors = errors;
    this.requestId = requestId;
  }
}

/** Thrown on timeout / network abort (NOT an ApiError, so offline queue catches it cleanly). */
export class NetworkTimeoutError extends Error {
  constructor(message = 'Koneksi timeout — server tidak merespons.') {
    super(message);
    this.name = 'NetworkTimeoutError';
  }
}

const API_BASE = '/api/v1';
const DEFAULT_TIMEOUT_MS = 15_000;

type AuthContextGetter = () => {
  token: string | null;
  branchId: number | 'all' | null;
  onUnauthorized: () => void;
};

let getAuthContext: AuthContextGetter = () => ({
  token: null,
  branchId: null,
  onUnauthorized: () => undefined,
});

export function configureApiClient(getter: AuthContextGetter) {
  getAuthContext = getter;
}

export interface RequestOptions {
  method?: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';
  body?: unknown;
  headers?: Record<string, string>;
  etag?: string | null;
  /** Explicitly pin X-Branch-Id for this request (critical for offline queue replay) */
  branchId?: number | 'all' | null;
  skipBranchHeader?: boolean;
  /** Skip global auto-logout on 401 (e.g. background sync pausing safely) */
  skipAuthRedirect?: boolean;
  /** Abort request after N milliseconds (default 15s) */
  timeoutMs?: number;
  signal?: AbortSignal;
}

export interface EtagResult<T> {
  notModified: boolean;
  etag: string | null;
  response: ApiResponse<T> | null;
}

function createTimeoutController(timeoutMs: number, externalSignal?: AbortSignal) {
  const controller = new AbortController();
  let timedOut = false;

  const timer = setTimeout(() => {
    timedOut = true;
    controller.abort();
  }, timeoutMs);

  const onExternalAbort = () => controller.abort();
  if (externalSignal) {
    if (externalSignal.aborted) {
      controller.abort();
    } else {
      externalSignal.addEventListener('abort', onExternalAbort, { once: true });
    }
  }

  return {
    signal: controller.signal,
    wasTimedOut: () => timedOut,
    cleanup: () => {
      clearTimeout(timer);
      if (externalSignal) {
        externalSignal.removeEventListener('abort', onExternalAbort);
      }
    },
  };
}

export async function apiRequest<T>(
  path: string,
  options: RequestOptions = {}
): Promise<ApiResponse<T>> {
  const { token, branchId: activeBranchId, onUnauthorized } = getAuthContext();
  const resolvedBranchId = options.branchId !== undefined ? options.branchId : activeBranchId;
  const headers: Record<string, string> = {
    Accept: 'application/json',
    ...options.headers,
  };

  const isFormData = typeof FormData !== 'undefined' && options.body instanceof FormData;

  if (options.body !== undefined && !isFormData) {
    headers['Content-Type'] = 'application/json';
  }
  if (token) {
    headers['Authorization'] = `Bearer ${token}`;
  }
  if (!options.skipBranchHeader && resolvedBranchId !== null && resolvedBranchId !== undefined) {
    headers['X-Branch-Id'] = String(resolvedBranchId);
  }

  const tc = createTimeoutController(options.timeoutMs ?? DEFAULT_TIMEOUT_MS, options.signal);

  let res: Response;
  try {
    res = await fetch(`${API_BASE}${path}`, {
      method: options.method ?? 'GET',
      headers,
      body:
        options.body === undefined
          ? undefined
          : isFormData
          ? (options.body as FormData)
          : JSON.stringify(options.body),
      signal: tc.signal,
    });
  } catch (err) {
    if (tc.wasTimedOut()) {
      throw new NetworkTimeoutError();
    }
    throw err;
  } finally {
    tc.cleanup();
  }

  const requestId = res.headers.get('X-Request-Id');

  if (res.status === 401) {
    if (token && !options.skipAuthRedirect) {
      onUnauthorized();
    }
    const json = await res.json().catch(() => null);
    throw new ApiError(
      json?.message || 'Sesi berakhir. Silakan login kembali.',
      401,
      json?.errors ?? null,
      requestId
    );
  }

  const json = (await res.json().catch(() => null)) as ApiResponse<T> | null;

  if (!res.ok || !json || json.success === false) {
    throw new ApiError(
      json?.message || `Terjadi kesalahan pada server (${res.status}).`,
      res.status,
      json?.errors ?? null,
      requestId
    );
  }

  return json;
}

export async function apiRequestWithEtag<T>(
  path: string,
  etag?: string | null,
  signal?: AbortSignal,
  timeoutMs = DEFAULT_TIMEOUT_MS
): Promise<EtagResult<T>> {
  const { token, branchId, onUnauthorized } = getAuthContext();
  const headers: Record<string, string> = {
    Accept: 'application/json',
  };

  if (token) {
    headers['Authorization'] = `Bearer ${token}`;
  }
  if (branchId !== null && branchId !== undefined) {
    headers['X-Branch-Id'] = String(branchId);
  }
  if (etag) {
    headers['If-None-Match'] = etag;
  }

  const tc = createTimeoutController(timeoutMs, signal);

  let res: Response;
  try {
    res = await fetch(`${API_BASE}${path}`, {
      method: 'GET',
      headers,
      signal: tc.signal,
    });
  } catch (err) {
    if (tc.wasTimedOut()) {
      throw new NetworkTimeoutError();
    }
    throw err;
  } finally {
    tc.cleanup();
  }

  const nextEtag = res.headers.get('ETag');
  const requestId = res.headers.get('X-Request-Id');

  if (res.status === 304) {
    return { notModified: true, etag: nextEtag ?? etag ?? null, response: null };
  }

  if (res.status === 401) {
    if (token) {
      onUnauthorized();
    }
    const json = await res.json().catch(() => null);
    throw new ApiError(
      json?.message || 'Sesi berakhir. Silakan login kembali.',
      401,
      json?.errors ?? null,
      requestId
    );
  }

  const json = (await res.json().catch(() => null)) as ApiResponse<T> | null;

  if (!res.ok || !json || json.success === false) {
    throw new ApiError(
      json?.message || `Gagal sinkronisasi data (${res.status}).`,
      res.status,
      json?.errors ?? null,
      requestId
    );
  }

  return { notModified: false, etag: nextEtag, response: json };
}

export async function apiDownloadCsv(path: string, filename: string): Promise<void> {
  const { token, branchId, onUnauthorized } = getAuthContext();
  const headers: Record<string, string> = {};
  if (token) headers['Authorization'] = `Bearer ${token}`;
  if (branchId !== null && branchId !== undefined) headers['X-Branch-Id'] = String(branchId);

  const tc = createTimeoutController(30_000);
  let res: Response;
  try {
    res = await fetch(`${API_BASE}${path}`, { headers, signal: tc.signal });
  } catch (err) {
    if (tc.wasTimedOut()) throw new NetworkTimeoutError();
    throw err;
  } finally {
    tc.cleanup();
  }
  if (res.status === 401) {
    if (token) onUnauthorized();
    throw new ApiError('Sesi berakhir.', 401);
  }
  if (!res.ok) {
    throw new ApiError(`Gagal mengunduh laporan (${res.status}).`, res.status);
  }
  const blob = await res.blob();
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}
