import { auth } from '../../firebase';
import type { GameSettings } from '../types';

export const TURN_REFRESH_MARGIN_MS = 300_000; // Refresh 5 minutes before 3600s TTL expires

export interface TurnixCredentialCache {
  iceServers: RTCIceServer[];
  ttl: number;
  fetchedAtMs: number;
  expiresAtMs: number;
  provider: 'turnix';
  backendOrigin: string;
}

export interface TurnixHealthStatus {
  ok: boolean;
  turnixConfigured: boolean;
  ttlSeconds: number;
  backendOrigin: string;
  error?: string;
}

export interface TurnixClientSnapshot {
  hasCachedCredentials: boolean;
  expiresAtMs: number | null;
  ttlSeconds: number | null;
  iceServerCount: number;
  lastError: string | null;
}

let cachedCreds: TurnixCredentialCache | null = null;
let lastTurnError: string | null = null;
let inFlightFetch: Promise<TurnixCredentialCache | null> | null = null;

export function isCapacitorNativeRuntime(): boolean {
  if (typeof window === 'undefined') return false;
  const proto = window.location.protocol;
  if (proto === 'capacitor:') return true;
  // Capacitor Android WebView serves local bundle at https://localhost (no port)
  const host = window.location.hostname;
  const port = window.location.port;
  return (host === 'localhost' || host === '127.0.0.1') && port === '' && proto === 'https:';
}

export function normalizeBackendUrl(raw: string | undefined): string | null {
  const trimmed = (raw ?? '').trim().replace(/\/+$/, '');
  if (!trimmed) return null;
  try {
    const parsed = new URL(trimmed);
    const isLocal =
      parsed.hostname === 'localhost' ||
      parsed.hostname === '127.0.0.1' ||
      parsed.hostname === '10.0.2.2';
    if (parsed.protocol === 'https:' || (parsed.protocol === 'http:' && isLocal)) {
      return parsed.origin;
    }
    return null;
  } catch {
    return null;
  }
}

export function resolveBackendBaseUrl(
  settingsBackendUrl?: string,
  envBackendUrl?: string
): { baseUrl: string | null; reason?: string } {
  const custom = normalizeBackendUrl(settingsBackendUrl);
  if (custom) return { baseUrl: custom };
  if ((settingsBackendUrl ?? '').trim().length > 0) {
    return {
      baseUrl: null,
      reason: 'Backend URL harus menggunakan HTTPS yang valid.',
    };
  }

  const envVal =
    envBackendUrl !== undefined
      ? envBackendUrl
      : String((import.meta as { env?: Record<string, string | undefined> }).env?.VITE_BACKEND_URL ?? '');
  const fromEnv = normalizeBackendUrl(envVal);
  if (fromEnv) return { baseUrl: fromEnv };

  if (isCapacitorNativeRuntime()) {
    return {
      baseUrl: null,
      reason:
        'APK Android memerlukan Backend API URL HTTPS (atur VITE_BACKEND_URL saat build atau isi di menu TURN / NET).',
    };
  }

  // Same-origin Express + Vite backend on Web
  return { baseUrl: '' };
}

export function isCredentialExpiringSoon(
  cache: Pick<TurnixCredentialCache, 'expiresAtMs'> | null,
  nowMs = Date.now(),
  marginMs = TURN_REFRESH_MARGIN_MS
): boolean {
  if (!cache) return true;
  return nowMs >= cache.expiresAtMs - marginMs;
}

export function getTurnixClientSnapshot(): TurnixClientSnapshot {
  return {
    hasCachedCredentials: Boolean(cachedCreds && !isCredentialExpiringSoon(cachedCreds, Date.now(), 0)),
    expiresAtMs: cachedCreds?.expiresAtMs ?? null,
    ttlSeconds: cachedCreds?.ttl ?? null,
    iceServerCount: cachedCreds?.iceServers.length ?? 0,
    lastError: lastTurnError,
  };
}

export function clearTurnixCache(): void {
  cachedCreds = null;
  lastTurnError = null;
}

export async function probeTurnBackendHealth(
  settings?: Pick<GameSettings, 'backendUrl'>
): Promise<TurnixHealthStatus> {
  const resolved = resolveBackendBaseUrl(settings?.backendUrl);
  if (resolved.baseUrl === null) {
    return {
      ok: false,
      turnixConfigured: false,
      ttlSeconds: 3600,
      backendOrigin: 'unconfigured',
      error: resolved.reason,
    };
  }

  const url = `${resolved.baseUrl}/api/health`;
  try {
    const res = await fetch(url, { signal: AbortSignal.timeout(5000) });
    if (!res.ok) {
      return {
        ok: false,
        turnixConfigured: false,
        ttlSeconds: 3600,
        backendOrigin: resolved.baseUrl || window.location.origin,
        error: `Backend HTTP ${res.status}`,
      };
    }
    const data = (await res.json()) as {
      ok?: boolean;
      turnixConfigured?: boolean;
      ttlSeconds?: number;
    };
    return {
      ok: Boolean(data.ok),
      turnixConfigured: Boolean(data.turnixConfigured),
      ttlSeconds: Number(data.ttlSeconds ?? 3600),
      backendOrigin: resolved.baseUrl || window.location.origin,
    };
  } catch {
    return {
      ok: false,
      turnixConfigured: false,
      ttlSeconds: 3600,
      backendOrigin: resolved.baseUrl || (typeof window !== 'undefined' ? window.location.origin : ''),
      error: 'Backend server /api/health tidak dapat dijangkau.',
    };
  }
}

async function requestCredentialsFromBackend(opts: {
  baseUrl: string;
  roomId?: string;
  receiverUid?: string;
  forceTokenRefresh?: boolean;
}): Promise<TurnixCredentialCache> {
  const user = auth.currentUser;
  if (!user) {
    throw new Error('Pengguna harus login Google sebelum mengambil kredensial Turnix.');
  }

  const idToken = await user.getIdToken(Boolean(opts.forceTokenRefresh));
  const res = await fetch(`${opts.baseUrl}/api/turn-credentials`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${idToken}`,
    },
    body: JSON.stringify({
      ...(opts.roomId ? { room: opts.roomId } : {}),
      ...(opts.receiverUid ? { receiverUid: opts.receiverUid } : {}),
    }),
    signal: AbortSignal.timeout(9000),
  });

  if (res.status === 401 && !opts.forceTokenRefresh) {
    return requestCredentialsFromBackend({ ...opts, forceTokenRefresh: true });
  }

  const payload = (await res.json().catch(() => ({}))) as {
    iceServers?: RTCIceServer[];
    ttl?: number;
    expiresAtMs?: number;
    fetchedAtMs?: number;
    message?: string;
    error?: string;
  };

  if (!res.ok) {
    throw new Error(payload.message || `Gagal mengambil Turnix credentials (HTTP ${res.status}).`);
  }

  if (!Array.isArray(payload.iceServers) || payload.iceServers.length === 0) {
    throw new Error('Server tidak mengembalikan iceServers dari Turnix.');
  }

  const now = Date.now();
  const ttl = Number(payload.ttl ?? 3600);
  return {
    iceServers: payload.iceServers,
    ttl,
    fetchedAtMs: Number(payload.fetchedAtMs ?? now),
    expiresAtMs: Number(payload.expiresAtMs ?? now + ttl * 1000),
    provider: 'turnix',
    backendOrigin: opts.baseUrl || (typeof window !== 'undefined' ? window.location.origin : ''),
  };
}

export async function fetchTurnixIceCredentials(opts?: {
  roomId?: string;
  receiverUid?: string;
  settings?: Pick<GameSettings, 'backendUrl'>;
  forceRefresh?: boolean;
}): Promise<TurnixCredentialCache | null> {
  const resolved = resolveBackendBaseUrl(opts?.settings?.backendUrl);
  if (resolved.baseUrl === null) {
    lastTurnError = resolved.reason ?? 'Backend URL belum dikonfigurasi.';
    return null;
  }

  const expectedOrigin = resolved.baseUrl || (typeof window !== 'undefined' ? window.location.origin : '');
  if (
    !opts?.forceRefresh &&
    cachedCreds &&
    cachedCreds.backendOrigin === expectedOrigin &&
    !isCredentialExpiringSoon(cachedCreds)
  ) {
    return cachedCreds;
  }

  if (inFlightFetch) {
    return inFlightFetch;
  }

  inFlightFetch = (async () => {
    try {
      const fresh = await requestCredentialsFromBackend({
        baseUrl: resolved.baseUrl!,
        roomId: opts?.roomId,
        receiverUid: opts?.receiverUid,
      });
      cachedCreds = fresh;
      lastTurnError = null;
      return fresh;
    } catch (err) {
      lastTurnError = err instanceof Error ? err.message : 'Gagal memuat kredensial Turnix.';
      // Keep stale-but-not-yet-expired cache if refresh temporarily failed
      if (cachedCreds && Date.now() < cachedCreds.expiresAtMs - 15_000) {
        return cachedCreds;
      }
      return null;
    } finally {
      inFlightFetch = null;
    }
  })();

  return inFlightFetch;
}
