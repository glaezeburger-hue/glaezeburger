import { db } from '@/db/schema';
import { useUiStore, type NetworkState } from '@/stores/uiStore';

const HEARTBEAT_TIMEOUT_MS = 5_000;
const DEGRADED_LATENCY_MS = 2_500;
const HEARTBEAT_INTERVAL_MS = 30_000;

let heartbeatTimer: ReturnType<typeof setInterval> | null = null;
let checkInFlight = false;

/**
 * Lightweight active connectivity probe against `/up` (no auth, no heavy DB queries).
 * Distinguishes real online vs slow/degraded vs lie-fi/offline.
 */
export async function checkConnectivityNow(
  timeoutMs = HEARTBEAT_TIMEOUT_MS
): Promise<NetworkState> {
  if (typeof navigator !== 'undefined' && !navigator.onLine) {
    useUiStore.getState().setNetworkState('offline', new Date().toISOString());
    return 'offline';
  }

  if (checkInFlight) {
    return useUiStore.getState().networkState;
  }

  checkInFlight = true;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  const start = performance.now();

  try {
    const res = await fetch('/up', {
      method: 'GET',
      cache: 'no-store',
      signal: controller.signal,
    });
    const elapsed = performance.now() - start;
    const state: NetworkState = res.ok
      ? elapsed >= DEGRADED_LATENCY_MS
        ? 'degraded'
        : 'online'
      : 'offline';
    useUiStore.getState().setNetworkState(state, new Date().toISOString());
    return state;
  } catch {
    useUiStore.getState().setNetworkState('offline', new Date().toISOString());
    return 'offline';
  } finally {
    clearTimeout(timer);
    checkInFlight = false;
  }
}

/** Immediately mark degraded/offline after a real fetch failure & verify via heartbeat. */
export function reportNetworkFailure(): void {
  useUiStore.getState().setNetworkState('offline', new Date().toISOString());
  void checkConnectivityNow(4_000);
}

/**
 * Resource-frugal heartbeat scheduler for Railway / TiDB Serverless:
 * Only pings `/up` every 30s WHEN tab is visible AND either
 *   - there are pending/syncing offline orders, OR
 *   - network is currently degraded/offline.
 * Automatically idles when tab is hidden or everything is healthy & synced.
 */
export function startHeartbeatMonitor(): () => void {
  if (heartbeatTimer) {
    clearInterval(heartbeatTimer);
    heartbeatTimer = null;
  }

  heartbeatTimer = setInterval(async () => {
    if (typeof document !== 'undefined' && document.hidden) return;
    const current = useUiStore.getState().networkState;
    let hasPending = false;
    try {
      const pendingCount = await db.offlineOrders
        .where('status')
        .anyOf(['pending', 'syncing'])
        .count();
      hasPending = pendingCount > 0;
    } catch {
      hasPending = false;
    }

    if (hasPending || current !== 'online') {
      await checkConnectivityNow();
    }
  }, HEARTBEAT_INTERVAL_MS);

  return () => {
    if (heartbeatTimer) {
      clearInterval(heartbeatTimer);
      heartbeatTimer = null;
    }
  };
}
