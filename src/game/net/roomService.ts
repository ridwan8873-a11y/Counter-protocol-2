import {
  GoogleAuthProvider,
  onAuthStateChanged,
  signInWithCredential,
  signInWithPopup,
  signOut,
  type User,
} from 'firebase/auth';
import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  limit,
  onSnapshot,
  query,
  serverTimestamp,
  setDoc,
  Timestamp,
  updateDoc,
  where,
  writeBatch,
  type Unsubscribe,
} from 'firebase/firestore';
import { auth, db, handleFirestoreError, OperationType } from '../../firebase';
import { isCapacitorNativeRuntime, resolveBackendBaseUrl } from './turnClient';
import type { Difficulty, MapId, PlayerProfile, Team } from '../types';
import type {
  FriendEntry,
  MultiplayerMode,
  MultiplayerRoom,
  NetConnectionMode,
  OnlinePlayerProfile,
  RoomMember,
  RoomVisibility,
} from './netTypes';

const ROOM_CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const ROOM_STALE_MS = 45_000;

export function generateUniqueRoomCode(length = 8): string {
  const bytes = new Uint8Array(length);
  crypto.getRandomValues(bytes);
  let out = '';
  for (let i = 0; i < length; i++) {
    out += ROOM_CODE_ALPHABET[bytes[i] % ROOM_CODE_ALPHABET.length];
  }
  return out;
}

export function deriveFriendCode(uid: string): string {
  const clean = uid.replace(/[^a-zA-Z0-9]/g, '').toUpperCase();
  return clean.slice(0, 8).padEnd(8, 'X');
}

export function sanitizeDisplayName(raw: string | null | undefined): string {
  const cleaned = (raw ?? 'OPERATOR').replace(/[^\w\s-]/g, '').trim().slice(0, 20);
  return cleaned.length >= 2 ? cleaned : 'OPERATOR';
}

export async function hashRoomPassword(roomCode: string, password: string): Promise<string> {
  const trimmed = password.trim();
  if (!trimmed) return '';
  const data = new TextEncoder().encode(`${roomCode.toUpperCase()}:${trimmed}`);
  const hashBuf = await crypto.subtle.digest('SHA-256', data);
  return Array.from(new Uint8Array(hashBuf))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

function timestampToMs(v: unknown): number {
  if (v instanceof Timestamp) return v.toMillis();
  if (v && typeof v === 'object' && 'toMillis' in v && typeof (v as { toMillis: () => number }).toMillis === 'function') {
    return (v as { toMillis: () => number }).toMillis();
  }
  return Date.now();
}

export function subscribeAuthUser(cb: (user: User | null) => void): Unsubscribe {
  return onAuthStateChanged(auth, cb);
}

const APK_AUTH_NONCE_KEY = 'cp2_apk_auth_nonce';

interface Cp2AndroidBridgeWindow extends Window {
  Cp2AndroidBridge?: {
    openExternalUrl?: (url: string) => void;
    consumePendingAuthUrl?: () => string | null;
  };
  __cp2DeliverAuthUrl?: (url: string) => void;
}

function generateAuthNonce(): string {
  const bytes = new Uint8Array(16);
  crypto.getRandomValues(bytes);
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
}

export async function handleApkAuthCallbackUrl(rawUrl: string): Promise<User | null> {
  if (!rawUrl || !rawUrl.startsWith('com.rafkastudios.counterprotocol2://auth')) {
    return null;
  }
  const hashIdx = rawUrl.indexOf('#');
  const queryIdx = rawUrl.indexOf('?');
  const paramStr =
    hashIdx >= 0
      ? rawUrl.slice(hashIdx + 1)
      : queryIdx >= 0
        ? rawUrl.slice(queryIdx + 1)
        : '';
  const params = new URLSearchParams(paramStr);
  const idToken = params.get('id_token') ?? '';
  const accessToken = params.get('access_token') ?? '';
  const nonce = params.get('nonce') ?? '';

  try {
    const expectedNonce = sessionStorage.getItem(APK_AUTH_NONCE_KEY) ?? '';
    if (expectedNonce && nonce && expectedNonce !== nonce) {
      throw new Error('Verifikasi sesi login APK tidak cocok. Silakan coba masuk lagi.');
    }
    sessionStorage.removeItem(APK_AUTH_NONCE_KEY);
  } catch (err) {
    if (err instanceof Error && err.message.includes('Verifikasi sesi')) {
      throw err;
    }
  }

  if (!idToken && !accessToken) {
    throw new Error('Token Google tidak ditemukan pada tautan kembali APK.');
  }

  const credential = GoogleAuthProvider.credential(idToken || null, accessToken || undefined);
  const result = await signInWithCredential(auth, credential);
  return result.user;
}

export async function checkPendingApkAuth(): Promise<User | null> {
  if (typeof window === 'undefined') return null;
  const win = window as Cp2AndroidBridgeWindow;
  const pending = win.Cp2AndroidBridge?.consumePendingAuthUrl?.();
  if (pending) {
    return handleApkAuthCallbackUrl(pending);
  }
  return null;
}

export async function signInMultiplayerWithGoogle(backendUrlSetting?: string): Promise<User | null> {
  if (isCapacitorNativeRuntime()) {
    const resolved = resolveBackendBaseUrl(backendUrlSetting);
    if (!resolved.baseUrl) {
      throw new Error(
        'Login Google di APK memerlukan Backend API URL (HTTPS) yang terhubung ke server game (atur VITE_BACKEND_URL saat build APK atau isi di kolom Backend Server URL di bawah).'
      );
    }

    const nonce = generateAuthNonce();
    try {
      sessionStorage.setItem(APK_AUTH_NONCE_KEY, nonce);
    } catch {
      // Ignore storage failures
    }

    const authBridgeUrl = `${resolved.baseUrl}/apk-auth?nonce=${encodeURIComponent(nonce)}`;
    const win = window as Cp2AndroidBridgeWindow;
    if (win.Cp2AndroidBridge?.openExternalUrl) {
      win.Cp2AndroidBridge.openExternalUrl(authBridgeUrl);
    } else {
      window.open(authBridgeUrl, '_blank', 'noopener,noreferrer');
    }
    return null;
  }

  const provider = new GoogleAuthProvider();
  provider.setCustomParameters({ prompt: 'select_account' });
  try {
    const cred = await signInWithPopup(auth, provider);
    return cred.user;
  } catch (err) {
    const code = (err as { code?: string })?.code ?? '';
    if (code === 'auth/popup-blocked') {
      throw new Error('Popup login Google diblokir browser. Izinkan popup lalu klik Masuk dengan Google lagi.');
    }
    if (code === 'auth/operation-not-supported-in-this-environment') {
      throw new Error('Lingkungan browser saat ini tidak mendukung popup login Google.');
    }
    throw err;
  }
}

export async function signOutMultiplayer(): Promise<void> {
  const uid = auth.currentUser?.uid;
  if (uid) {
    try {
      await updateDoc(doc(db, 'players', uid), {
        online: false,
        currentRoomId: null,
        updatedAt: serverTimestamp(),
      });
    } catch {
      // Ignore if doc does not exist yet
    }
  }
  await signOut(auth);
}

export async function syncOnlinePlayerProfile(
  user: User,
  localProfile: PlayerProfile,
  currentRoomId: string | null = null
): Promise<OnlinePlayerProfile> {
  const path = `players/${user.uid}`;
  const payload = {
    uid: user.uid,
    displayName: sanitizeDisplayName(user.displayName ?? `OP_${user.uid.slice(0, 5)}`),
    friendCode: deriveFriendCode(user.uid),
    rating: Math.max(0, Math.min(10000, Math.round(localProfile.rating))),
    kills: Math.max(0, Math.min(1000000, Math.round(localProfile.kills))),
    deaths: Math.max(0, Math.min(1000000, Math.round(localProfile.deaths))),
    wins: Math.max(0, Math.min(1000000, Math.round(localProfile.wins))),
    online: true,
    currentRoomId,
    updatedAt: serverTimestamp(),
  };

  try {
    await setDoc(doc(db, 'players', user.uid), payload, { merge: true });
    return {
      uid: payload.uid,
      displayName: payload.displayName,
      friendCode: payload.friendCode,
      rating: payload.rating,
      kills: payload.kills,
      deaths: payload.deaths,
      wins: payload.wins,
      online: true,
      currentRoomId,
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function addFriendByCodeOrUid(myUid: string, codeOrUid: string): Promise<FriendEntry> {
  const token = codeOrUid.trim();
  if (!token) throw new Error('Masukkan Friend Code atau Player UID terlebih dahulu.');
  const upper = token.toUpperCase();

  try {
    let targetDoc: Record<string, unknown> | null = null;
    if (/^[A-Z0-9]{6,12}$/.test(upper) && token.length <= 12) {
      const q = query(collection(db, 'players'), where('friendCode', '==', upper), limit(1));
      const snap = await getDocs(q);
      if (!snap.empty) targetDoc = snap.docs[0].data();
    } else {
      const snap = await getDoc(doc(db, 'players', token));
      if (snap.exists()) targetDoc = snap.data();
    }

    if (!targetDoc || typeof targetDoc.uid !== 'string') {
      throw new Error('Pemain tidak ditemukan. Pastikan pemain sudah login online minimal sekali.');
    }
    if (targetDoc.uid === myUid) {
      throw new Error('Tidak dapat menambahkan akun sendiri sebagai teman.');
    }

    const entry: FriendEntry = {
      friendUid: targetDoc.uid,
      displayName: sanitizeDisplayName(String(targetDoc.displayName ?? 'OPERATOR')),
    };

    await setDoc(doc(db, 'players', myUid, 'friends', entry.friendUid), {
      friendUid: entry.friendUid,
      displayName: entry.displayName,
      addedAt: serverTimestamp(),
    });
    return entry;
  } catch (error) {
    if (error instanceof Error && !error.message.includes('permission')) {
      throw error;
    }
    handleFirestoreError(error, OperationType.WRITE, `players/${myUid}/friends`);
  }
}

export async function listFriends(myUid: string): Promise<FriendEntry[]> {
  const path = `players/${myUid}/friends`;
  try {
    const snap = await getDocs(query(collection(db, path), limit(40)));
    return snap.docs.map((d) => {
      const data = d.data();
      return {
        friendUid: String(data.friendUid),
        displayName: String(data.displayName ?? 'OPERATOR'),
      };
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function removeFriend(myUid: string, friendUid: string): Promise<void> {
  const path = `players/${myUid}/friends/${friendUid}`;
  try {
    await deleteDoc(doc(db, 'players', myUid, 'friends', friendUid));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export interface CreateRoomParams {
  user: User;
  roomName: string;
  visibility: RoomVisibility;
  password?: string;
  mode: MultiplayerMode;
  mapId: MapId;
  maxPlayers: number;
  botCount: number;
  botDifficulty: Difficulty;
  tickRate: 10 | 15 | 20 | 30;
}

function mapDocToRoom(data: Record<string, unknown>): MultiplayerRoom {
  return {
    roomId: String(data.roomId),
    roomName: String(data.roomName ?? 'CP2 Match'),
    hostId: String(data.hostId),
    hostName: String(data.hostName ?? 'HOST'),
    visibility: data.visibility === 'private' ? 'private' : 'public',
    roomCode: String(data.roomCode),
    passwordHash: String(data.passwordHash ?? ''),
    mode: (data.mode as MultiplayerMode) ?? 'tdm',
    mapId: (data.mapId as MapId) ?? 'de_sandstorm',
    maxPlayers: Number(data.maxPlayers ?? 10),
    playerCount: Number(data.playerCount ?? 1),
    botCount: Number(data.botCount ?? 4),
    botDifficulty: (data.botDifficulty as Difficulty) ?? 'normal',
    tickRate: (Number(data.tickRate ?? 20) as 10 | 15 | 20 | 30) || 20,
    status: (data.status as MultiplayerRoom['status']) ?? 'waiting',
    hostHeartbeatMs: timestampToMs(data.hostHeartbeatAt),
    createdAtMs: timestampToMs(data.createdAt),
  };
}

function mapDocToMember(data: Record<string, unknown>): RoomMember {
  return {
    uid: String(data.uid),
    displayName: String(data.displayName ?? 'OPERATOR'),
    team: data.team === 'T' ? 'T' : 'CT',
    ready: Boolean(data.ready),
    isHost: Boolean(data.isHost),
    pingMs: Number(data.pingMs ?? 0),
    connectionMode: (data.connectionMode as NetConnectionMode) ?? 'connecting',
    lastSeenMs: timestampToMs(data.lastSeenAt),
  };
}

export async function createMultiplayerRoom(params: CreateRoomParams): Promise<MultiplayerRoom> {
  const uid = params.user.uid;
  const hostName = sanitizeDisplayName(params.user.displayName);
  const roomCode = generateUniqueRoomCode(8);
  const roomId = `rm_${roomCode}_${Date.now().toString(36)}`;
  const cleanName = params.roomName.trim().slice(0, 38) || `${hostName}'s Room`;
  const maxPlayers = Math.max(2, Math.min(10, Math.round(params.maxPlayers)));
  const botCount = Math.max(0, Math.min(maxPlayers - 1, Math.round(params.botCount)));
  const passwordHash = await hashRoomPassword(roomCode, params.password ?? '');

  // Check rate-limit doc gracefully before attempting batch write
  const rlRef = doc(db, 'rateLimits', uid);
  try {
    const rlSnap = await getDoc(rlRef);
    if (rlSnap.exists()) {
      const lastMs = timestampToMs(rlSnap.data().lastRoomCreatedAt);
      const waitSec = Math.ceil((10_500 - (Date.now() - lastMs)) / 1000);
      if (waitSec > 0) {
        throw new Error(`Tunggu ${waitSec} detik sebelum membuat room baru (anti-spam rate limit).`);
      }
    }

    const batch = writeBatch(db);
    if (rlSnap.exists()) {
      batch.update(rlRef, {
        lastRoomCreatedAt: serverTimestamp(),
      });
    } else {
      batch.set(rlRef, {
        uid,
        lastRoomCreatedAt: serverTimestamp(),
      });
    }
    batch.set(doc(db, 'roomCodes', roomCode), {
      roomCode,
      roomId,
      hostId: uid,
      visibility: params.visibility,
      hasPassword: passwordHash.length > 0,
      createdAt: serverTimestamp(),
    });
    batch.set(doc(db, 'rooms', roomId), {
      roomId,
      roomName: cleanName.length >= 2 ? cleanName : `${hostName} Room`,
      hostId: uid,
      hostName,
      visibility: params.visibility,
      roomCode,
      passwordHash,
      mode: params.mode,
      mapId: params.mapId,
      maxPlayers,
      playerCount: 1,
      botCount,
      botDifficulty: params.botDifficulty,
      tickRate: params.tickRate,
      status: 'waiting',
      hostHeartbeatAt: serverTimestamp(),
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    batch.set(doc(db, 'rooms', roomId, 'members', uid), {
      uid,
      displayName: hostName,
      team: 'CT',
      ready: true,
      isHost: true,
      pingMs: 0,
      connectionMode: 'host',
      joinedAt: serverTimestamp(),
      lastSeenAt: serverTimestamp(),
    });

    await batch.commit();

    return {
      roomId,
      roomName: cleanName.length >= 2 ? cleanName : `${hostName} Room`,
      hostId: uid,
      hostName,
      visibility: params.visibility,
      roomCode,
      passwordHash,
      mode: params.mode,
      mapId: params.mapId,
      maxPlayers,
      playerCount: 1,
      botCount,
      botDifficulty: params.botDifficulty,
      tickRate: params.tickRate,
      status: 'waiting',
      hostHeartbeatMs: Date.now(),
      createdAtMs: Date.now(),
    };
  } catch (error) {
    if (error instanceof Error && error.message.includes('anti-spam')) {
      throw error;
    }
    handleFirestoreError(error, OperationType.WRITE, `rooms/${roomId}`);
  }
}

export async function listActivePublicRooms(): Promise<MultiplayerRoom[]> {
  const path = 'rooms';
  try {
    const q = query(
      collection(db, path),
      where('visibility', '==', 'public'),
      where('status', 'in', ['waiting', 'playing']),
      limit(25)
    );
    const snap = await getDocs(q);
    const now = Date.now();
    const uid = auth.currentUser?.uid;
    const active: MultiplayerRoom[] = [];

    for (const d of snap.docs) {
      const room = mapDocToRoom(d.data());
      const stale = now - room.hostHeartbeatMs > ROOM_STALE_MS;
      if (stale) {
        // Automatically clean up stale rooms owned by current user
        if (uid && room.hostId === uid) {
          void closeRoomAsHost(room.roomId, room.roomCode);
        }
        continue;
      }
      active.push(room);
    }

    return active.sort((a, b) => b.createdAtMs - a.createdAtMs);
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function joinRoomById(
  roomId: string,
  user: User,
  password = ''
): Promise<MultiplayerRoom> {
  const roomRef = doc(db, 'rooms', roomId);
  try {
    const snap = await getDoc(roomRef);
    if (!snap.exists()) {
      throw new Error('Room tidak ditemukan atau sudah ditutup oleh host.');
    }
    const room = mapDocToRoom(snap.data());
    if (room.status === 'finished') {
      throw new Error('Pertandingan di room ini sudah selesai.');
    }
    if (Date.now() - room.hostHeartbeatMs > ROOM_STALE_MS) {
      throw new Error('Host room ini sudah offline / tidak aktif.');
    }
    if (room.passwordHash) {
      const candidateHash = await hashRoomPassword(room.roomCode, password);
      if (candidateHash !== room.passwordHash) {
        throw new Error('Password room salah.');
      }
    }

    const memberRef = doc(db, 'rooms', roomId, 'members', user.uid);
    const existingMember = await getDoc(memberRef);
    if (!existingMember.exists() && room.playerCount >= room.maxPlayers) {
      throw new Error(`Room penuh (${room.playerCount}/${room.maxPlayers}).`);
    }

    const displayName = sanitizeDisplayName(user.displayName);
    const membersSnap = await getDocs(query(collection(db, 'rooms', roomId, 'members'), limit(10)));
    let ctCount = 0;
    let tCount = 0;
    membersSnap.docs.forEach((m) => {
      if (m.data().team === 'T') tCount += 1;
      else ctCount += 1;
    });
    const assignedTeam: Team = ctCount <= tCount ? 'CT' : 'T';

    const batch = writeBatch(db);
    if (!existingMember.exists()) {
      batch.set(memberRef, {
        uid: user.uid,
        displayName,
        team: assignedTeam,
        ready: room.status === 'playing',
        isHost: room.hostId === user.uid,
        pingMs: 0,
        connectionMode: room.hostId === user.uid ? 'host' : 'connecting',
        joinedAt: serverTimestamp(),
        lastSeenAt: serverTimestamp(),
      });
      batch.update(roomRef, {
        playerCount: Math.min(room.maxPlayers, room.playerCount + 1),
        updatedAt: serverTimestamp(),
      });
    } else {
      batch.update(memberRef, {
        displayName,
        connectionMode: room.hostId === user.uid ? 'host' : 'connecting',
        lastSeenAt: serverTimestamp(),
      });
    }
    await batch.commit();
    return {
      ...room,
      playerCount: existingMember.exists() ? room.playerCount : Math.min(room.maxPlayers, room.playerCount + 1),
    };
  } catch (error) {
    if (error instanceof Error && !error.message.includes('Missing or insufficient permissions')) {
      throw error;
    }
    handleFirestoreError(error, OperationType.WRITE, `rooms/${roomId}`);
  }
}

export async function joinRoomByCode(
  codeRaw: string,
  user: User,
  password = ''
): Promise<MultiplayerRoom> {
  const code = codeRaw.trim().toUpperCase().replace(/[^A-Z2-9]/g, '');
  if (code.length < 6 || code.length > 10) {
    throw new Error('Kode room tidak valid (harus 6–10 karakter alfanumerik).');
  }
  const codeSnap = await getDoc(doc(db, 'roomCodes', code));
  if (!codeSnap.exists()) {
    throw new Error(`Room dengan kode "${code}" tidak ditemukan.`);
  }
  const roomId = String(codeSnap.data().roomId);
  return joinRoomById(roomId, user, password);
}

export async function quickMatchJoinOrCreate(params: {
  user: User;
  preferredMode: MultiplayerMode;
  preferredMap: MapId;
  botDifficulty: Difficulty;
  tickRate: 10 | 15 | 20 | 30;
}): Promise<{ room: MultiplayerRoom; createdNew: boolean }> {
  const rooms = await listActivePublicRooms();
  const candidates = rooms.filter(
    (r) =>
      r.passwordHash === '' &&
      r.playerCount < r.maxPlayers &&
      (r.status === 'waiting' || r.mode === 'tdm' || r.mode === 'ffa' || r.mode === 'deathmatch')
  );
  // Prefer matching mode/map first, then any open room
  candidates.sort((a, b) => {
    const scoreA = (a.mode === params.preferredMode ? 2 : 0) + (a.mapId === params.preferredMap ? 1 : 0);
    const scoreB = (b.mode === params.preferredMode ? 2 : 0) + (b.mapId === params.preferredMap ? 1 : 0);
    return scoreB - scoreA;
  });

  for (const room of candidates) {
    try {
      const joined = await joinRoomById(room.roomId, params.user);
      return { room: joined, createdNew: false };
    } catch {
      // Try next open room if this one filled up or closed concurrently
    }
  }

  const created = await createMultiplayerRoom({
    user: params.user,
    roomName: `${sanitizeDisplayName(params.user.displayName)} Quick`,
    visibility: 'public',
    mode: params.preferredMode,
    mapId: params.preferredMap,
    maxPlayers: 10,
    botCount: 4,
    botDifficulty: params.botDifficulty,
    tickRate: params.tickRate,
  });
  return { room: created, createdNew: true };
}

export function subscribeRoomAndMembers(
  roomId: string,
  onRoom: (room: MultiplayerRoom | null) => void,
  onMembers: (members: RoomMember[]) => void,
  onError: (err: Error) => void
): Unsubscribe {
  const unsubRoom = onSnapshot(
    doc(db, 'rooms', roomId),
    (snap) => {
      onRoom(snap.exists() ? mapDocToRoom(snap.data()) : null);
    },
    (err) => {
      onError(err);
    }
  );

  const unsubMembers = onSnapshot(
    query(collection(db, 'rooms', roomId, 'members'), limit(10)),
    (snap) => {
      const list = snap.docs.map((d) => mapDocToMember(d.data()));
      list.sort((a, b) => (a.isHost === b.isHost ? a.displayName.localeCompare(b.displayName) : a.isHost ? -1 : 1));
      onMembers(list);
    },
    (err) => {
      onError(err);
    }
  );

  return () => {
    unsubRoom();
    unsubMembers();
  };
}

export async function updateMemberStatus(
  roomId: string,
  uid: string,
  patch: Partial<Pick<RoomMember, 'ready' | 'team' | 'pingMs' | 'connectionMode' | 'displayName'>>
): Promise<void> {
  const ref = doc(db, 'rooms', roomId, 'members', uid);
  try {
    await updateDoc(ref, {
      ...patch,
      lastSeenAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `rooms/${roomId}/members/${uid}`);
  }
}

export async function kickMemberAsHost(roomId: string, targetUid: string, currentCount: number): Promise<void> {
  const batch = writeBatch(db);
  batch.delete(doc(db, 'rooms', roomId, 'members', targetUid));
  batch.update(doc(db, 'rooms', roomId), {
    playerCount: Math.max(1, currentCount - 1),
    updatedAt: serverTimestamp(),
  });
  try {
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, `rooms/${roomId}/members/${targetUid}`);
  }
}

export async function updateRoomStatusAsHost(
  roomId: string,
  patch: Partial<Pick<MultiplayerRoom, 'status' | 'mode' | 'mapId' | 'maxPlayers' | 'botCount' | 'botDifficulty' | 'tickRate' | 'playerCount'>>
): Promise<void> {
  try {
    await updateDoc(doc(db, 'rooms', roomId), {
      ...patch,
      hostHeartbeatAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `rooms/${roomId}`);
  }
}

export async function leaveRoomAsMember(roomId: string, uid: string): Promise<void> {
  try {
    const roomSnap = await getDoc(doc(db, 'rooms', roomId));
    const curCount = roomSnap.exists() ? Number(roomSnap.data().playerCount ?? 1) : 1;
    const batch = writeBatch(db);
    batch.delete(doc(db, 'rooms', roomId, 'members', uid));
    if (roomSnap.exists() && roomSnap.data().status !== 'finished') {
      batch.update(doc(db, 'rooms', roomId), {
        playerCount: Math.max(0, curCount - 1),
        updatedAt: serverTimestamp(),
      });
    }
    await batch.commit();
  } catch {
    // Room may already be closed by host
  }
}

export async function closeRoomAsHost(roomId: string, roomCode: string): Promise<void> {
  try {
    await updateDoc(doc(db, 'rooms', roomId), {
      status: 'finished',
      playerCount: 0,
      updatedAt: serverTimestamp(),
    });
  } catch {
    // Ignore if already deleted
  }
  try {
    await deleteDoc(doc(db, 'roomCodes', roomCode));
  } catch {
    // Ignore cleanup errors
  }
}
