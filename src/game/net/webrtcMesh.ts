import {
  collection,
  deleteDoc,
  doc,
  onSnapshot,
  query,
  serverTimestamp,
  setDoc,
  where,
  type Unsubscribe,
} from 'firebase/firestore';
import { db } from '../../firebase';
import type { GameSettings } from '../types';
import { buildDynamicIceConfig, inspectSelectedIceMode, type IceRuntimeConfig } from './iceConfig';
import type { NetConnectionMode, RoomMember, WirePacket } from './netTypes';
import {
  fetchTurnixIceCredentials,
  isCredentialExpiringSoon,
  type TurnixCredentialCache,
} from './turnClient';

interface PeerSlot {
  uid: string;
  pc: RTCPeerConnection;
  stateCh: RTCDataChannel | null;
  reliableCh: RTCDataChannel | null;
  iceQueue: RTCIceCandidateInit[];
  remoteDescSet: boolean;
  connected: boolean;
  connectionMode: NetConnectionMode;
  pingMs: number;
  lastPongAt: number;
  lastSeqReceived: number;
  packetsExpected: number;
  packetsLost: number;
  relayRetryAttempted: boolean;
  connectStartedAt: number;
}

export interface NetMeshCallbacks {
  onPacket: (fromUid: string, pkt: WirePacket) => void;
  onPeerStateChange: (peerUid: string, mode: NetConnectionMode, pingMs: number) => void;
  onHostDisconnected: (reason: string) => void;
  onLocalNetworkMetrics: (metrics: {
    pingMs: number;
    packetLossPct: number;
    connectionMode: NetConnectionMode;
  }) => void;
}

export class WebRtcStarMesh {
  private roomId: string;
  private localUid: string;
  private hostUid: string;
  private isHost: boolean;
  private settings: GameSettings;
  private callbacks: NetMeshCallbacks;

  private peers = new Map<string, PeerSlot>();
  private pendingPeers = new Set<string>();
  private preSlotIceQueue = new Map<string, RTCIceCandidateInit[]>();
  private latestTurnixCreds: TurnixCredentialCache | null = null;
  private unsubSignals: Unsubscribe | null = null;
  private processedSignals = new Set<string>();
  private pingIntervalId = 0;
  private watchdogIntervalId = 0;
  private credRefreshIntervalId = 0;
  private pingSeq = 1;
  private disposed = false;
  private hostDisconnectFired = false;

  constructor(opts: {
    roomId: string;
    localUid: string;
    hostUid: string;
    settings: GameSettings;
    callbacks: NetMeshCallbacks;
  }) {
    this.roomId = opts.roomId;
    this.localUid = opts.localUid;
    this.hostUid = opts.hostUid;
    this.isHost = opts.localUid === opts.hostUid;
    this.settings = opts.settings;
    this.callbacks = opts.callbacks;

    // Warm up Turnix ephemeral ICE credentials immediately on mesh boot
    void this.resolveIceConfig(false, false);

    this.listenSignals();
    this.pingIntervalId = window.setInterval(() => this.runPingTick(), 1000);
    this.watchdogIntervalId = window.setInterval(() => this.runWatchdog(), 1500);
    this.credRefreshIntervalId = window.setInterval(() => {
      void this.refreshCredentialsIfNeeded();
    }, 60_000);
  }

  public updateSettings(settings: GameSettings): void {
    this.settings = settings;
  }

  public syncMembers(members: RoomMember[]): void {
    if (this.disposed) return;

    if (this.isHost) {
      const activeIds = new Set(members.map((m) => m.uid));
      // Host initiates WebRTC offers to every remote member in star topology
      for (const m of members) {
        if (m.uid === this.localUid) continue;
        if (!this.peers.has(m.uid) && !this.pendingPeers.has(m.uid)) {
          void this.createPeerAndOffer(m.uid, false);
        }
      }
      for (const [uid] of this.peers) {
        if (!activeIds.has(uid)) {
          this.destroyPeer(uid);
        }
      }
    } else {
      // Client keeps connection strictly to Host
      const hostStillPresent = members.some((m) => m.uid === this.hostUid);
      if (!hostStillPresent && members.length > 0) {
        this.notifyHostDisconnect('Host meninggalkan room.');
      }
    }
  }

  public sendToHost(pkt: WirePacket, reliable = false): void {
    if (this.isHost) return;
    const slot = this.peers.get(this.hostUid);
    if (!slot) return;
    this.sendOnSlot(slot, pkt, reliable);
  }

  public sendToPeer(peerUid: string, pkt: WirePacket, reliable = false): void {
    const slot = this.peers.get(peerUid);
    if (!slot) return;
    this.sendOnSlot(slot, pkt, reliable);
  }

  public broadcastFromHost(pkt: WirePacket, reliable = false, excludeUid?: string): void {
    if (!this.isHost) return;
    const encoded = JSON.stringify(pkt);
    for (const [uid, slot] of this.peers) {
      if (excludeUid && uid === excludeUid) continue;
      this.sendRawOnSlot(slot, encoded, reliable);
    }
  }

  public getPeerStats(uid: string): { pingMs: number; connectionMode: NetConnectionMode } {
    if (uid === this.localUid && this.isHost) {
      return { pingMs: 0, connectionMode: 'host' };
    }
    const slot = this.peers.get(uid);
    if (!slot) return { pingMs: 0, connectionMode: 'connecting' };
    return { pingMs: slot.pingMs, connectionMode: slot.connectionMode };
  }

  public notifyHostRoomClosed(reason: string): void {
    this.notifyHostDisconnect(reason);
  }

  private async resolveIceConfig(
    forceRelayOverride: boolean,
    forceCredRefresh: boolean,
    receiverUid?: string
  ): Promise<IceRuntimeConfig> {
    const creds = await fetchTurnixIceCredentials({
      roomId: this.roomId,
      receiverUid,
      settings: this.settings,
      forceRefresh: forceCredRefresh,
    });
    if (creds) {
      this.latestTurnixCreds = creds;
    }
    return buildDynamicIceConfig({
      dynamicIceServers: creds?.iceServers ?? this.latestTurnixCreds?.iceServers ?? null,
      settings: this.settings,
      forceRelayOverride,
    });
  }

  private async refreshCredentialsIfNeeded(): Promise<void> {
    if (this.disposed) return;
    if (!isCredentialExpiringSoon(this.latestTurnixCreds)) return;
    const fresh = await fetchTurnixIceCredentials({
      roomId: this.roomId,
      settings: this.settings,
      forceRefresh: true,
    });
    if (!fresh || this.disposed) return;
    this.latestTurnixCreds = fresh;
    for (const slot of this.peers.values()) {
      const cfg = buildDynamicIceConfig({
        dynamicIceServers: fresh.iceServers,
        settings: this.settings,
        forceRelayOverride: slot.relayRetryAttempted,
      });
      try {
        slot.pc.setConfiguration({
          iceServers: cfg.iceServers,
          iceTransportPolicy: cfg.iceTransportPolicy,
        });
      } catch {
        // Ignore if peer connection is closing or browser disallows runtime update
      }
    }
  }

  private sendOnSlot(slot: PeerSlot, pkt: WirePacket, reliable: boolean): void {
    this.sendRawOnSlot(slot, JSON.stringify(pkt), reliable);
  }

  private sendRawOnSlot(slot: PeerSlot, encoded: string, reliable: boolean): void {
    const ch = reliable ? slot.reliableCh : slot.stateCh ?? slot.reliableCh;
    if (!ch || ch.readyState !== 'open') return;
    try {
      // Backpressure guard for low-end mobile networks on unreliable channel
      if (!reliable && ch.bufferedAmount > 24_576) return;
      ch.send(encoded);
    } catch {
      // Ignore transient send race while closing
    }
  }

  private listenSignals(): void {
    const sigCol = collection(db, 'rooms', this.roomId, 'signals');
    const q = query(sigCol, where('toUid', '==', this.localUid));
    this.unsubSignals = onSnapshot(
      q,
      (snap) => {
        if (this.disposed) return;
        for (const chg of snap.docChanges()) {
          if (chg.type !== 'added') continue;
          const sigId = chg.doc.id;
          if (this.processedSignals.has(sigId)) continue;
          this.processedSignals.add(sigId);

          const data = chg.doc.data();
          const fromUid = String(data.fromUid ?? '');
          const type = String(data.type ?? '');
          const payload = String(data.payload ?? '');
          void this.handleIncomingSignal(fromUid, type, payload).finally(() => {
            void deleteDoc(doc(db, 'rooms', this.roomId, 'signals', sigId)).catch(() => {});
          });
        }
      },
      () => {
        // Ignore transient signal listener errors on teardown
      }
    );
  }

  private async postSignal(toUid: string, type: 'offer' | 'answer' | 'ice', payloadObj: unknown): Promise<void> {
    if (this.disposed) return;
    const sigId = `s_${this.localUid.slice(0, 6)}_${Date.now().toString(36)}_${Math.random()
      .toString(36)
      .slice(2, 7)}`;
    try {
      await setDoc(doc(db, 'rooms', this.roomId, 'signals', sigId), {
        fromUid: this.localUid,
        toUid,
        type,
        payload: JSON.stringify(payloadObj),
        createdAt: serverTimestamp(),
      });
    } catch {
      // Member may have just disconnected
    }
  }

  private async buildSlot(
    remoteUid: string,
    forceRelayOverride: boolean,
    forceCredRefresh = false
  ): Promise<PeerSlot> {
    const iceCfg = await this.resolveIceConfig(forceRelayOverride, forceCredRefresh, remoteUid);
    this.destroyPeer(remoteUid);
    const pc = new RTCPeerConnection({
      iceServers: iceCfg.iceServers,
      iceTransportPolicy: iceCfg.iceTransportPolicy,
    });

    const earlyIce = this.preSlotIceQueue.get(remoteUid) ?? [];
    this.preSlotIceQueue.delete(remoteUid);

    const slot: PeerSlot = {
      uid: remoteUid,
      pc,
      stateCh: null,
      reliableCh: null,
      iceQueue: earlyIce,
      remoteDescSet: false,
      connected: false,
      connectionMode: 'connecting',
      pingMs: 0,
      lastPongAt: Date.now(),
      lastSeqReceived: 0,
      packetsExpected: 0,
      packetsLost: 0,
      relayRetryAttempted: forceRelayOverride,
      connectStartedAt: Date.now(),
    };

    pc.onicecandidate = (ev) => {
      if (ev.candidate && !this.disposed) {
        void this.postSignal(remoteUid, 'ice', ev.candidate.toJSON());
      }
    };

    pc.onconnectionstatechange = () => {
      if (this.disposed) return;
      const st = pc.connectionState;
      if (st === 'connected') {
        slot.connected = true;
        slot.lastPongAt = Date.now();
        void inspectSelectedIceMode(pc).then((mode) => {
          slot.connectionMode = mode;
          this.callbacks.onPeerStateChange(remoteUid, mode, slot.pingMs);
          this.emitLocalMetrics();
        });
      } else if (st === 'failed') {
        slot.connected = false;
        this.attemptTurnFallbackOrReconnect(slot);
      } else if (st === 'disconnected') {
        slot.connected = false;
        try {
          slot.pc.restartIce();
        } catch {
          // Ignore
        }
      } else if (st === 'closed') {
        slot.connected = false;
        slot.connectionMode = 'disconnected';
        this.callbacks.onPeerStateChange(remoteUid, 'disconnected', slot.pingMs);
      }
    };

    pc.ondatachannel = (ev) => {
      this.attachChannel(slot, ev.channel);
    };

    this.peers.set(remoteUid, slot);
    return slot;
  }

  private attachChannel(slot: PeerSlot, ch: RTCDataChannel): void {
    if (ch.label === 'state') {
      slot.stateCh = ch;
    } else {
      slot.reliableCh = ch;
    }

    ch.onopen = () => {
      slot.connected = true;
      slot.lastPongAt = Date.now();
      void inspectSelectedIceMode(slot.pc).then((mode) => {
        slot.connectionMode = mode;
        this.callbacks.onPeerStateChange(slot.uid, mode, slot.pingMs);
        this.emitLocalMetrics();
      });
    };

    ch.onmessage = (ev) => {
      if (this.disposed || typeof ev.data !== 'string') return;
      try {
        const pkt = JSON.parse(ev.data) as WirePacket;
        slot.lastPongAt = Date.now();
        if (pkt.t === 'ping') {
          this.sendOnSlot(slot, { t: 'pong', ts: pkt.ts, seq: pkt.seq }, true);
          return;
        }
        if (pkt.t === 'pong') {
          const rtt = Math.max(1, Math.round(performance.now() - pkt.ts));
          slot.pingMs = slot.pingMs === 0 ? rtt : Math.round(slot.pingMs * 0.7 + rtt * 0.3);
          this.callbacks.onPeerStateChange(slot.uid, slot.connectionMode, slot.pingMs);
          this.emitLocalMetrics();
          return;
        }
        if (pkt.t === 'snap' || pkt.t === 'cstate') {
          if (slot.lastSeqReceived > 0 && pkt.seq > slot.lastSeqReceived) {
            const delta = pkt.seq - slot.lastSeqReceived;
            slot.packetsExpected += delta;
            if (delta > 1) slot.packetsLost += delta - 1;
          } else {
            slot.packetsExpected += 1;
          }
          slot.lastSeqReceived = Math.max(slot.lastSeqReceived, pkt.seq);
        }
        if (pkt.t === 'ctrl' && pkt.action === 'host_closing') {
          this.notifyHostDisconnect(pkt.reason ?? 'Host menutup pertandingan.');
          return;
        }
        this.callbacks.onPacket(slot.uid, pkt);
      } catch {
        // Ignore malformed packets safely (security hardening)
      }
    };
  }

  private async createPeerAndOffer(
    remoteUid: string,
    forceRelayOverride: boolean,
    forceCredRefresh = false
  ): Promise<void> {
    if (this.disposed || this.pendingPeers.has(remoteUid)) return;
    this.pendingPeers.add(remoteUid);
    try {
      const slot = await this.buildSlot(remoteUid, forceRelayOverride, forceCredRefresh);
      if (this.disposed) {
        this.destroyPeer(remoteUid);
        return;
      }
      const stateCh = slot.pc.createDataChannel('state', { ordered: false, maxRetransmits: 0 });
      const reliableCh = slot.pc.createDataChannel('reliable', { ordered: true });
      this.attachChannel(slot, stateCh);
      this.attachChannel(slot, reliableCh);

      const offer = await slot.pc.createOffer();
      await slot.pc.setLocalDescription(offer);
      await this.postSignal(remoteUid, 'offer', {
        sdp: offer.sdp,
        type: offer.type,
      });
    } catch {
      // Ignore offer race if peer left
    } finally {
      this.pendingPeers.delete(remoteUid);
    }
  }

  private async handleIncomingSignal(fromUid: string, type: string, payloadStr: string): Promise<void> {
    if (!fromUid || !payloadStr || this.disposed) return;
    let parsed: unknown;
    try {
      parsed = JSON.parse(payloadStr);
    } catch {
      return;
    }

    if (type === 'offer') {
      const prevSlot = this.peers.get(fromUid);
      const useRelay = Boolean(prevSlot?.relayRetryAttempted);
      this.pendingPeers.add(fromUid);
      try {
        const slot = await this.buildSlot(fromUid, useRelay, false);
        if (this.disposed) {
          this.destroyPeer(fromUid);
          return;
        }
        await slot.pc.setRemoteDescription(new RTCSessionDescription(parsed as RTCSessionDescriptionInit));
        slot.remoteDescSet = true;
        for (const c of slot.iceQueue) {
          await slot.pc.addIceCandidate(new RTCIceCandidate(c)).catch(() => {});
        }
        slot.iceQueue = [];
        const answer = await slot.pc.createAnswer();
        await slot.pc.setLocalDescription(answer);
        await this.postSignal(fromUid, 'answer', {
          sdp: answer.sdp,
          type: answer.type,
        });
      } finally {
        this.pendingPeers.delete(fromUid);
      }
      return;
    }

    const slot = this.peers.get(fromUid);
    if (!slot) {
      if (type === 'ice' && this.pendingPeers.has(fromUid)) {
        const list = this.preSlotIceQueue.get(fromUid) ?? [];
        list.push(parsed as RTCIceCandidateInit);
        this.preSlotIceQueue.set(fromUid, list);
      }
      return;
    }

    if (type === 'answer') {
      await slot.pc.setRemoteDescription(new RTCSessionDescription(parsed as RTCSessionDescriptionInit)).catch(() => {});
      slot.remoteDescSet = true;
      for (const c of slot.iceQueue) {
        await slot.pc.addIceCandidate(new RTCIceCandidate(c)).catch(() => {});
      }
      slot.iceQueue = [];
    } else if (type === 'ice') {
      const cand = parsed as RTCIceCandidateInit;
      if (slot.remoteDescSet) {
        await slot.pc.addIceCandidate(new RTCIceCandidate(cand)).catch(() => {});
      } else {
        slot.iceQueue.push(cand);
      }
    }
  }

  private attemptTurnFallbackOrReconnect(slot: PeerSlot): void {
    if (this.disposed) return;
    const cfg = buildDynamicIceConfig({
      dynamicIceServers: this.latestTurnixCreds?.iceServers ?? null,
      settings: this.settings,
      forceRelayOverride: true,
    });
    if (this.isHost && !slot.relayRetryAttempted && cfg.hasTurnServer) {
      slot.relayRetryAttempted = true;
      void this.createPeerAndOffer(slot.uid, true, true);
      return;
    }
    if (!this.isHost && slot.uid === this.hostUid) {
      if (!slot.relayRetryAttempted) {
        slot.relayRetryAttempted = true;
        void this.refreshCredentialsIfNeeded().finally(() => {
          try {
            slot.pc.restartIce();
          } catch {
            // Ignore if closed
          }
        });
        return;
      }
      this.notifyHostDisconnect('Koneksi WebRTC ke Host terputus.');
    }
  }

  private runPingTick(): void {
    if (this.disposed) return;
    const now = performance.now();
    const seq = this.pingSeq++;
    for (const slot of this.peers.values()) {
      if (slot.connected) {
        this.sendOnSlot(slot, { t: 'ping', ts: now, seq }, true);
      }
    }
  }

  private runWatchdog(): void {
    if (this.disposed) return;
    const now = Date.now();
    for (const slot of this.peers.values()) {
      // Automatic TURN Relay fallback if direct P2P stalls > 4.5s during initial handshake
      const cfg = buildDynamicIceConfig({
        dynamicIceServers: this.latestTurnixCreds?.iceServers ?? null,
        settings: this.settings,
        forceRelayOverride: true,
      });
      if (
        this.isHost &&
        !slot.connected &&
        !slot.relayRetryAttempted &&
        !this.pendingPeers.has(slot.uid) &&
        now - slot.connectStartedAt > 4500 &&
        cfg.hasTurnServer
      ) {
        slot.relayRetryAttempted = true;
        void this.createPeerAndOffer(slot.uid, true, false);
        continue;
      }
      if (!this.isHost && slot.uid === this.hostUid && slot.connected && now - slot.lastPongAt > 6500) {
        this.notifyHostDisconnect('Host tidak merespons (timeout jaringan).');
      }
    }
    this.emitLocalMetrics();
  }

  private emitLocalMetrics(): void {
    if (this.isHost) {
      this.callbacks.onLocalNetworkMetrics({
        pingMs: 0,
        packetLossPct: 0,
        connectionMode: 'host',
      });
      return;
    }
    const hostSlot = this.peers.get(this.hostUid);
    if (!hostSlot) {
      this.callbacks.onLocalNetworkMetrics({
        pingMs: 0,
        packetLossPct: 0,
        connectionMode: this.hostDisconnectFired ? 'disconnected' : 'connecting',
      });
      return;
    }
    const lossPct =
      hostSlot.packetsExpected > 0
        ? Math.min(100, Math.round((hostSlot.packetsLost / hostSlot.packetsExpected) * 100))
        : 0;
    this.callbacks.onLocalNetworkMetrics({
      pingMs: hostSlot.pingMs,
      packetLossPct: lossPct,
      connectionMode: hostSlot.connectionMode,
    });
  }

  private notifyHostDisconnect(reason: string): void {
    if (this.hostDisconnectFired || this.isHost || this.disposed) return;
    this.hostDisconnectFired = true;
    this.emitLocalMetrics();
    this.callbacks.onHostDisconnected(reason);
  }

  private destroyPeer(uid: string): void {
    const slot = this.peers.get(uid);
    if (!slot) return;
    try {
      slot.stateCh?.close();
    } catch {
      // Ignore
    }
    try {
      slot.reliableCh?.close();
    } catch {
      // Ignore
    }
    try {
      slot.pc.close();
    } catch {
      // Ignore
    }
    this.peers.delete(uid);
  }

  public dispose(): void {
    if (this.disposed) return;
    if (this.isHost) {
      this.broadcastFromHost(
        { t: 'ctrl', action: 'host_closing', reason: 'Host mengakhiri pertandingan.' },
        true
      );
    }
    this.disposed = true;
    clearInterval(this.pingIntervalId);
    clearInterval(this.watchdogIntervalId);
    clearInterval(this.credRefreshIntervalId);
    this.unsubSignals?.();
    this.preSlotIceQueue.clear();
    this.pendingPeers.clear();
    for (const uid of [...this.peers.keys()]) {
      this.destroyPeer(uid);
    }
  }
}
