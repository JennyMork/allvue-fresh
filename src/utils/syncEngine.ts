/**
 * syncEngine.ts — Orchestrates sync between IndexedDB (cache) and MongoDB API (source of truth)
 *
 * Pattern: Write-Through Cache
 *  - Reads:  IndexedDB first (instant), background refresh from API
 *  - Writes: API first (source of truth) → update IndexedDB on success
 *  - Offline: Writes queued in localStorage, replayed on reconnect
 */

// ─── Types ──────────────────────────────────────────────

export type SyncStatus = 'online' | 'offline' | 'syncing' | 'error';

export interface SyncState {
  status: SyncStatus;
  lastSyncAt: string | null;           // ISO timestamp of last successful full sync
  pendingWrites: number;               // count of queued offline writes
  lastError: string | null;
}

export type SyncListener = (state: SyncState) => void;

interface QueuedWrite {
  id: string;
  timestamp: string;
  endpoint: string;
  method: 'POST' | 'PUT' | 'DELETE';
  body?: string;
}

const API_BASE = import.meta.env.VITE_API_URL || 'http://localhost:3001/api';
const HEALTH_URL = API_BASE.replace(/\/api$/, '') + '/health';
const QUEUE_KEY = 'allvue-sync-queue';
const LAST_SYNC_KEY = 'allvue-last-sync';
const PING_INTERVAL = 30_000;          // check connectivity every 30s
const RETRY_INTERVAL = 5_000;          // retry failed queue items every 5s

// ─── State ──────────────────────────────────────────────

let state: SyncState = {
  status: 'online',
  lastSyncAt: localStorage.getItem(LAST_SYNC_KEY),
  pendingWrites: getQueue().length,
  lastError: null,
};

const listeners = new Set<SyncListener>();

function notify() {
  listeners.forEach(fn => {
    try { fn({ ...state }); } catch { /* swallow listener errors */ }
  });
}

function setState(patch: Partial<SyncState>) {
  state = { ...state, ...patch };
  notify();
}

// ─── Queue Persistence ──────────────────────────────────

function getQueue(): QueuedWrite[] {
  try {
    return JSON.parse(localStorage.getItem(QUEUE_KEY) || '[]');
  } catch {
    return [];
  }
}

function saveQueue(queue: QueuedWrite[]) {
  localStorage.setItem(QUEUE_KEY, JSON.stringify(queue));
  setState({ pendingWrites: queue.length });
}

// ─── Public API ─────────────────────────────────────────

/** Subscribe to sync state changes. Returns unsubscribe function. */
export function subscribe(listener: SyncListener): () => void {
  listeners.add(listener);
  // Immediately fire with current state
  listener({ ...state });
  return () => { listeners.delete(listener); };
}

/** Get current sync state snapshot */
export function getState(): SyncState {
  return { ...state };
}

/** Check if API is reachable */
export async function checkConnectivity(): Promise<boolean> {
  try {
    const res = await fetch(HEALTH_URL, { method: 'GET', signal: AbortSignal.timeout(3000) });
    const wasOffline = state.status === 'offline' || state.status === 'error';
    if (res.ok) {
      setState({ status: 'online', lastError: null });
      if (wasOffline) {
        // We just came back online — flush the write queue
        flushQueue();
      }
      return true;
    }
    setState({ status: 'error', lastError: `Health check returned ${res.status}` });
    return false;
  } catch (err) {
    setState({ status: 'offline', lastError: err instanceof Error ? err.message : 'Network error' });
    return false;
  }
}

/**
 * Execute an API write. If online, sends immediately and returns the result.
 * If offline (or the request fails with a network error), queues for later replay.
 *
 * @returns The response JSON on success, or undefined if queued
 */
export async function writeThrough<T>(
  endpoint: string,
  method: 'POST' | 'PUT' | 'DELETE',
  body?: unknown,
): Promise<T | undefined> {
  const bodyStr = body !== undefined ? JSON.stringify(body) : undefined;

  // If we know we're offline, queue immediately
  if (state.status === 'offline') {
    enqueue(endpoint, method, bodyStr);
    return undefined;
  }

  try {
    const res = await fetch(`${API_BASE}${endpoint}`, {
      method,
      headers: { 'Content-Type': 'application/json' },
      body: bodyStr,
      signal: AbortSignal.timeout(3000),  // 3s timeout — keep UI responsive
    });
    if (!res.ok) {
      const errText = await res.text();
      throw new Error(`API ${res.status}: ${errText}`);
    }
    // Parse response (some DELETEs may return empty body)
    const text = await res.text();
    return text ? JSON.parse(text) as T : undefined;
  } catch (err) {
    // Network error or timeout → queue and mark offline
    if (
      err instanceof TypeError ||
      (err instanceof DOMException && err.name === 'AbortError') ||
      (err instanceof DOMException && err.name === 'TimeoutError')
    ) {
      setState({ status: 'offline', lastError: 'Network unreachable' });
      enqueue(endpoint, method, bodyStr);
      return undefined;
    }
    // API error (4xx/5xx) — don't queue, let it bubble
    throw err;
  }
}

/**
 * Read from API. Used for background refresh.
 * Does NOT fall back to queue — reads always resolve immediately from cache.
 */
export async function readFromAPI<T>(endpoint: string): Promise<T> {
  const res = await fetch(`${API_BASE}${endpoint}`, {
    headers: { 'Content-Type': 'application/json' },
    signal: AbortSignal.timeout(5000),
  });
  if (!res.ok) {
    const errText = await res.text();
    throw new Error(`API ${res.status}: ${errText}`);
  }
  return res.json();
}

/** Mark that a full reference-data sync just completed */
export function markSynced() {
  const now = new Date().toISOString();
  localStorage.setItem(LAST_SYNC_KEY, now);
  setState({ lastSyncAt: now });
}

/** Returns true if API is currently reachable */
export function isOnline(): boolean {
  return state.status === 'online' || state.status === 'syncing';
}

// ─── Queue Management ───────────────────────────────────

function enqueue(endpoint: string, method: 'POST' | 'PUT' | 'DELETE', body?: string) {
  const queue = getQueue();
  queue.push({
    id: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
    timestamp: new Date().toISOString(),
    endpoint,
    method,
    body,
  });
  saveQueue(queue);
}

async function flushQueue() {
  const queue = getQueue();
  if (queue.length === 0) return;

  setState({ status: 'syncing' });
  const failed: QueuedWrite[] = [];

  for (const item of queue) {
    try {
      const res = await fetch(`${API_BASE}${item.endpoint}`, {
        method: item.method,
        headers: { 'Content-Type': 'application/json' },
        body: item.body,
        signal: AbortSignal.timeout(15000),
      });
      if (!res.ok) {
        // Non-retryable server errors (4xx) — drop them
        if (res.status >= 400 && res.status < 500) {
          console.warn(`[Sync] Dropping queued write ${item.method} ${item.endpoint}: ${res.status}`);
          continue;
        }
        // Server errors (5xx) — retry later
        failed.push(item);
      }
    } catch {
      // Network still down — keep everything remaining
      failed.push(item);
      // Put back everything we haven't tried yet
      const idx = queue.indexOf(item);
      failed.push(...queue.slice(idx + 1));
      break;
    }
  }

  saveQueue(failed);
  setState({ status: failed.length > 0 ? 'error' : 'online' });
}

// ─── Lifecycle ──────────────────────────────────────────

let pingTimer: ReturnType<typeof setInterval> | null = null;

/** Start the sync engine. Call once at app boot. */
export function start() {
  // Initial connectivity check
  checkConnectivity();

  // Periodic ping
  if (pingTimer) clearInterval(pingTimer);
  pingTimer = setInterval(checkConnectivity, PING_INTERVAL);

  // Listen for browser online/offline events
  window.addEventListener('online', () => checkConnectivity());
  window.addEventListener('offline', () => setState({ status: 'offline' }));
}

/** Stop the sync engine. Call on app unmount if needed. */
export function stop() {
  if (pingTimer) {
    clearInterval(pingTimer);
    pingTimer = null;
  }
}
