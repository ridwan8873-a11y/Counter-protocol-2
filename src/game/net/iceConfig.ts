import type { GameSettings } from '../types';

export interface IceRuntimeConfig {
  iceServers: RTCIceServer[];
  iceTransportPolicy: RTCIceTransportPolicy;
  hasTurnServer: boolean;
  turnUrls: string[];
  source: 'turnix' | 'manual' | 'stun-only';
}

const DEFAULT_STUN_SERVERS: RTCIceServer[] = [
  { urls: ['stun:stun.l.google.com:19302', 'stun:stun1.l.google.com:19302'] },
  { urls: ['stun:stun2.l.google.com:19302', 'stun:stun3.l.google.com:19302'] },
];

export function parseTurnUrls(raw: string): string[] {
  return raw
    .split(',')
    .map((s) => s.trim())
    .filter((s) => s.startsWith('turn:') || s.startsWith('turns:'));
}

function collectTurnUrls(servers: RTCIceServer[]): string[] {
  const urls: string[] = [];
  for (const s of servers) {
    const list = Array.isArray(s.urls) ? s.urls : [s.urls];
    for (const u of list) {
      if (typeof u === 'string' && (u.startsWith('turn:') || u.startsWith('turns:'))) {
        urls.push(u);
      }
    }
  }
  return urls;
}

export function buildIceConfig(
  settings?: Pick<GameSettings, 'turnUrl' | 'turnUsername' | 'turnCredential' | 'forceTurnRelay'>,
  forceRelayOverride = false
): IceRuntimeConfig {
  return buildDynamicIceConfig({
    settings,
    forceRelayOverride,
  });
}

export function buildDynamicIceConfig(opts: {
  dynamicIceServers?: RTCIceServer[] | null;
  settings?: Pick<GameSettings, 'turnUrl' | 'turnUsername' | 'turnCredential' | 'forceTurnRelay'>;
  forceRelayOverride?: boolean;
}): IceRuntimeConfig {
  const env = (import.meta as { env?: Record<string, string | undefined> }).env;
  const envUrls = parseTurnUrls(String(env?.VITE_TURN_URLS ?? ''));
  const envUser = String(env?.VITE_TURN_USERNAME ?? '').trim();
  const envCred = String(env?.VITE_TURN_CREDENTIAL ?? '').trim();

  const userUrls = parseTurnUrls(opts.settings?.turnUrl ?? '');
  const activeManualUrls = userUrls.length > 0 ? userUrls : envUrls;
  const activeUser = (opts.settings?.turnUsername ?? '').trim() || envUser;
  const activeCred = (opts.settings?.turnCredential ?? '').trim() || envCred;

  const iceServers: RTCIceServer[] = [];
  const dynamicList = Array.isArray(opts.dynamicIceServers) ? opts.dynamicIceServers : [];

  // Prioritize ephemeral Turnix STUN/TURN servers when available
  if (dynamicList.length > 0) {
    iceServers.push(...dynamicList);
  }

  // Always retain manual TURN override if user explicitly supplied one
  if (activeManualUrls.length > 0) {
    const turnEntry: RTCIceServer = { urls: activeManualUrls };
    if (activeUser) turnEntry.username = activeUser;
    if (activeCred) turnEntry.credential = activeCred;
    iceServers.push(turnEntry);
  }

  // Retain Google STUN servers as fallback alongside Turnix STUN
  iceServers.push(...DEFAULT_STUN_SERVERS);

  const turnUrls = collectTurnUrls(iceServers);
  const hasTurnServer = turnUrls.length > 0;
  const useRelay = (Boolean(opts.forceRelayOverride) || Boolean(opts.settings?.forceTurnRelay)) && hasTurnServer;

  const source: IceRuntimeConfig['source'] =
    collectTurnUrls(dynamicList).length > 0
      ? 'turnix'
      : activeManualUrls.length > 0
        ? 'manual'
        : 'stun-only';

  return {
    iceServers,
    iceTransportPolicy: useRelay ? 'relay' : 'all',
    hasTurnServer,
    turnUrls,
    source,
  };
}

export async function inspectSelectedIceMode(
  pc: RTCPeerConnection
): Promise<'p2p' | 'relay' | 'connecting'> {
  try {
    const stats = await pc.getStats();
    let activePair: Record<string, unknown> | null = null;
    const localCandidates = new Map<string, Record<string, unknown>>();
    const remoteCandidates = new Map<string, Record<string, unknown>>();

    stats.forEach((report) => {
      if (report.type === 'candidate-pair') {
        const pair = report as unknown as Record<string, unknown>;
        if (pair.nominated === true || pair.state === 'succeeded') {
          activePair = pair;
        }
      } else if (report.type === 'transport') {
        const selectedId = (report as unknown as Record<string, unknown>).selectedCandidatePairId;
        if (typeof selectedId === 'string') {
          const selected = stats.get(selectedId) as unknown as Record<string, unknown> | undefined;
          if (selected) activePair = selected;
        }
      } else if (report.type === 'local-candidate') {
        localCandidates.set(report.id, report as unknown as Record<string, unknown>);
      } else if (report.type === 'remote-candidate') {
        remoteCandidates.set(report.id, report as unknown as Record<string, unknown>);
      }
    });

    if (!activePair) return 'connecting';
    const localId = (activePair as Record<string, unknown>).localCandidateId as string | undefined;
    const remoteId = (activePair as Record<string, unknown>).remoteCandidateId as string | undefined;
    const localType = localId ? localCandidates.get(localId)?.candidateType : undefined;
    const remoteType = remoteId ? remoteCandidates.get(remoteId)?.candidateType : undefined;

    if (localType === 'relay' || remoteType === 'relay') {
      return 'relay';
    }
    return 'p2p';
  } catch {
    return 'connecting';
  }
}
