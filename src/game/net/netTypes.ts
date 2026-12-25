import type { Difficulty, GameMode, HitZone, MapId, Team, WeaponId } from '../types';

export type NetConnectionMode = 'host' | 'connecting' | 'p2p' | 'relay' | 'disconnected';
export type MultiplayerMode = Extract<GameMode, 'tdm' | 'ffa' | 'deathmatch' | 'competitive'>;
export type RoomVisibility = 'public' | 'private';
export type RoomStatus = 'waiting' | 'playing' | 'finished';

export interface OnlinePlayerProfile {
  uid: string;
  displayName: string;
  friendCode: string;
  rating: number;
  kills: number;
  deaths: number;
  wins: number;
  online: boolean;
  currentRoomId: string | null;
}

export interface FriendEntry {
  friendUid: string;
  displayName: string;
}

export interface MultiplayerRoom {
  roomId: string;
  roomName: string;
  hostId: string;
  hostName: string;
  visibility: RoomVisibility;
  roomCode: string;
  passwordHash: string;
  mode: MultiplayerMode;
  mapId: MapId;
  maxPlayers: number;
  playerCount: number;
  botCount: number;
  botDifficulty: Difficulty;
  tickRate: 10 | 15 | 20 | 30;
  status: RoomStatus;
  hostHeartbeatMs: number;
  createdAtMs: number;
  pingMs?: number;
}

export interface RoomMember {
  uid: string;
  displayName: string;
  team: Team;
  ready: boolean;
  isHost: boolean;
  pingMs: number;
  connectionMode: NetConnectionMode;
  lastSeenMs: number;
}

export interface ActiveMultiplayerSession {
  room: MultiplayerRoom;
  members: RoomMember[];
  localUid: string;
  localName: string;
  isHost: boolean;
}

// === WebRTC Wire Protocol ===

export interface WireActorState {
  id: string;
  name: string;
  isBot: boolean;
  team: Team;
  alive: boolean;
  hp: number;
  armor: number;
  x: number;
  y: number;
  z: number;
  yaw: number;
  pitch: number;
  crouch: boolean;
  weapon: WeaponId;
  kills: number;
  deaths: number;
  pingMs: number;
}

export interface WireSnapshotPacket {
  t: 'snap';
  seq: number;
  serverTime: number;
  phase: string;
  timer: number;
  scoreCT: number;
  scoreT: number;
  matchOver: boolean;
  winner: Team | 'DRAW' | string | null;
  actors: WireActorState[];
}

export interface WireClientStatePacket {
  t: 'cstate';
  seq: number;
  x: number;
  y: number;
  z: number;
  yaw: number;
  pitch: number;
  crouch: boolean;
  weapon: WeaponId;
}

export interface WireShotPacket {
  t: 'shot';
  seq: number;
  weapon: WeaponId;
  ox: number;
  oy: number;
  oz: number;
  dx: number;
  dy: number;
  dz: number;
  claimedTargetId?: string;
  claimedZone?: HitZone;
}

export interface WireDamageEvent {
  t: 'dmg';
  targetId: string;
  attackerId: string;
  attackerName: string;
  attackerTeam: Team;
  hpDamage: number;
  armorDamage: number;
  newHp: number;
  newArmor: number;
  weapon: WeaponId;
  headshot: boolean;
  killed: boolean;
  ax: number;
  az: number;
}

export interface WireShotFxEvent {
  t: 'shotfx';
  shooterId: string;
  weapon: WeaponId;
  ox: number;
  oy: number;
  oz: number;
  ex: number;
  ey: number;
  ez: number;
}

export interface WireKillFeedEvent {
  t: 'kill';
  killerName: string;
  killerTeam: Team;
  victimName: string;
  victimTeam: Team;
  weapon: WeaponId;
  headshot: boolean;
  wallbang: boolean;
}

export interface WireRespawnEvent {
  t: 'respawn';
  targetId: string;
  x: number;
  y: number;
  z: number;
  yaw: number;
  team: Team;
}

export interface WireMatchControlPacket {
  t: 'ctrl';
  action: 'start' | 'kick' | 'host_closing';
  targetUid?: string;
  reason?: string;
}

export interface WirePingPacket {
  t: 'ping';
  ts: number;
  seq: number;
}

export interface WirePongPacket {
  t: 'pong';
  ts: number;
  seq: number;
}

export type WirePacket =
  | WireSnapshotPacket
  | WireClientStatePacket
  | WireShotPacket
  | WireDamageEvent
  | WireShotFxEvent
  | WireKillFeedEvent
  | WireRespawnEvent
  | WireMatchControlPacket
  | WirePingPacket
  | WirePongPacket;
