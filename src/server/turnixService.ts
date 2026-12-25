export const TURNIX_ICE_ENDPOINT = 'https://turnix.io/api/v1/credentials/ice';
export const TURNIX_DEFAULT_TTL_SECONDS = 3600;

export interface TurnixIceServer {
  urls: string | string[];
  username?: string;
  credential?: string;
}

export interface TurnixIceResponse {
  iceServers: TurnixIceServer[];
  ttl: number;
  expiresAtMs: number;
  fetchedAtMs: number;
  provider: 'turnix';
}

export class TurnixUpstreamError extends Error {
  public readonly statusCode: number;
  public readonly code: string;

  constructor(statusCode: number, code: string, message: string) {
    super(message);
    this.statusCode = statusCode;
    this.code = code;
  }
}

function isValidIceUrl(url: string): boolean {
  const trimmed = url.trim();
  return (
    trimmed.startsWith('stun:') ||
    trimmed.startsWith('stuns:') ||
    trimmed.startsWith('turn:') ||
    trimmed.startsWith('turns:')
  );
}

function sanitizeIceServers(raw: unknown): TurnixIceServer[] {
  if (!Array.isArray(raw)) return [];
  const out: TurnixIceServer[] = [];

  for (const item of raw) {
    if (!item || typeof item !== 'object') continue;
    const rec = item as Record<string, unknown>;
    let urls: string[] = [];
    if (typeof rec.urls === 'string') {
      if (isValidIceUrl(rec.urls)) urls = [rec.urls.trim()];
    } else if (Array.isArray(rec.urls)) {
      urls = rec.urls
        .filter((u): u is string => typeof u === 'string' && isValidIceUrl(u))
        .map((u) => u.trim());
    }
    if (urls.length === 0) continue;

    const entry: TurnixIceServer = { urls };
    if (typeof rec.username === 'string' && rec.username.length > 0) {
      entry.username = rec.username;
    }
    if (typeof rec.credential === 'string' && rec.credential.length > 0) {
      entry.credential = rec.credential;
    }
    out.push(entry);
  }

  return out;
}

function sanitizeIp(ip: string | undefined): string | null {
  if (!ip) return null;
  const first = ip.split(',')[0]?.trim() ?? '';
  if (!first) return null;
  // Strip IPv6-mapped IPv4 prefix if present
  const normalized = first.startsWith('::ffff:') ? first.slice(7) : first;
  if (/^(\d{1,3}\.){3}\d{1,3}$/.test(normalized) || /^[0-9a-fA-F:]{3,45}$/.test(normalized)) {
    return normalized;
  }
  return null;
}

export async function requestTurnixIceCredentials(opts: {
  token: string;
  ttlSeconds?: number;
  room?: string;
  initiatorClient?: string;
  receiverClient?: string;
  clientIp?: string;
  fetchImpl?: typeof fetch;
}): Promise<TurnixIceResponse> {
  const token = opts.token.trim();
  if (!token) {
    throw new TurnixUpstreamError(
      503,
      'TURNIX_API_TOKEN_NOT_CONFIGURED',
      'TURNIX_API_TOKEN belum dikonfigurasi di server.'
    );
  }

  const ttl = Math.max(60, Math.min(86400, Math.round(opts.ttlSeconds ?? TURNIX_DEFAULT_TTL_SECONDS)));
  const body: Record<string, unknown> = { ttl };
  if (opts.room) body.room = opts.room.slice(0, 64);
  if (opts.initiatorClient) body.initiator_client = opts.initiatorClient.slice(0, 128);
  if (opts.receiverClient) body.receiver_client = opts.receiverClient.slice(0, 128);

  const headers: Record<string, string> = {
    Authorization: `Bearer ${token}`,
    'Content-Type': 'application/json',
    Accept: 'application/json',
  };

  const cleanIp = sanitizeIp(opts.clientIp);
  if (cleanIp) {
    headers['X-TURN-CLIENT-IP'] = cleanIp;
  }

  const fetchFn = opts.fetchImpl ?? fetch;
  let response: Response;
  try {
    response = await fetchFn(TURNIX_ICE_ENDPOINT, {
      method: 'POST',
      headers,
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(8500),
    });
  } catch {
    throw new TurnixUpstreamError(
      504,
      'TURNIX_UNREACHABLE',
      'Gagal menghubungi server Turnix.io (timeout atau gangguan jaringan).'
    );
  }

  if (!response.ok) {
    if (response.status === 401 || response.status === 403) {
      throw new TurnixUpstreamError(
        502,
        'TURNIX_AUTH_FAILED',
        'Token Turnix.io ditolak atau tidak valid di server.'
      );
    }
    if (response.status === 429) {
      throw new TurnixUpstreamError(
        429,
        'TURNIX_RATE_LIMITED',
        'Batas permintaan Turnix.io tercapai, coba lagi sebentar.'
      );
    }
    throw new TurnixUpstreamError(
      502,
      'TURNIX_UPSTREAM_ERROR',
      `Turnix.io mengembalikan status error HTTP ${response.status}.`
    );
  }

  let parsed: unknown;
  try {
    parsed = await response.json();
  } catch {
    throw new TurnixUpstreamError(
      502,
      'TURNIX_INVALID_JSON',
      'Respons Turnix.io tidak valid.'
    );
  }

  const iceServers = sanitizeIceServers((parsed as { iceServers?: unknown })?.iceServers);
  if (iceServers.length === 0) {
    throw new TurnixUpstreamError(
      502,
      'TURNIX_EMPTY_ICE_SERVERS',
      'Turnix.io tidak mengembalikan daftar iceServers yang valid.'
    );
  }

  const fetchedAtMs = Date.now();
  return {
    iceServers,
    ttl,
    fetchedAtMs,
    expiresAtMs: fetchedAtMs + ttl * 1000,
    provider: 'turnix',
  };
}
