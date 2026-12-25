export type GameMode = 'competitive' | 'deathmatch' | 'tdm' | 'ffa' | 'practice';
export type MapId = 'de_sandstorm' | 'de_fracture';
export type Difficulty = 'easy' | 'normal' | 'hard' | 'expert';
export type SurfaceType = 'concrete' | 'sand' | 'metal' | 'wood';
export type Team = 'CT' | 'T';
export type WeaponId =
  | 'ak47'
  | 'm4a1s'
  | 'galil'
  | 'famas'
  | 'mp9'
  | 'mac10'
  | 'nova'
  | 'awp'
  | 'deagle'
  | 'usps'
  | 'glock18'
  | 'knife'
  | 'c4'
  | 'smoke'
  | 'flash'
  | 'he'
  | 'molotov'
  | 'incendiary';
export type SkinId = 'default' | 'gold_asiimov' | 'neon_printstream' | 'emerald_jade' | 'carbon_stealth';
export type WeaponCategory = 'rifle' | 'smg' | 'shotgun' | 'pistol' | 'melee' | 'bomb' | 'utility';
export type HitZone = 'head' | 'chest' | 'stomach' | 'limb';
export type LobbyTab = 'play' | 'multiplayer' | 'loadout' | 'events' | 'profile' | 'settings';
export type AppScreen = 'title' | 'playing' | 'paused' | 'gameover';
export type RoundPhase = 'freeze' | 'live' | 'bomb_planted' | 'round_end' | 'halftime';
export type GraphicsQuality = 'low' | 'med';

export interface WeaponDef {
  id: WeaponId;
  name: string;
  shortName: string;
  category: WeaponCategory;
  slot: 1 | 2 | 3 | 4 | 5;
  cost: number;
  killReward: number;
  damage: number;
  armorPen: number;
  fireRate: number; // shots per second
  magSize: number;
  reserveMax: number;
  reloadTime: number; // seconds
  moveSpeed: number; // m/s while holding
  baseSpread: number; // radians standing still
  moveSpread: number; // additional spread at max speed
  jumpSpread: number; // additional spread airborne
  crouchMult: number; // multiplier to spread when crouching
  recoilKick: number; // pitch per shot
  recoilMax: number;
  range: number;
  automatic: boolean;
  canScope: boolean;
  dualScope?: boolean;
  penetration: number; // 0..1 wallbang capability
  allowedTeam: 'both' | 'CT' | 'T';
  description: string;
  skinable: boolean;
}

export interface SkinDef {
  id: SkinId;
  name: string;
  rarity: 'common' | 'rare' | 'mythic' | 'legendary';
  rarityColor: string;
  price: number;
  primaryHex: string;
  secondaryHex: string;
  accentHex: string;
  roughness: number;
  metalness: number;
  pattern: 'solid' | 'asiimov' | 'printstream' | 'jade' | 'carbon';
}

export interface BuyItemDef {
  id: WeaponId | 'kevlar_helmet' | 'defuse_kit';
  label: string;
  sublabel: string;
  category: 'pistols' | 'smgs' | 'rifles' | 'gear' | 'utilities';
  cost: number;
  team: 'both' | 'CT' | 'T';
}

export interface MissionDef {
  id: string;
  title: string;
  description: string;
  type: 'headshots' | 'kills' | 'ak47_wins' | 'bomb_action' | 'play_matches';
  target: number;
  creditReward: number;
  xpReward: number;
  cadence: 'Harian' | 'Mingguan';
}

export interface MissionProgress {
  id: string;
  progress: number;
  claimed: boolean;
}

export interface MatchRecord {
  id: string;
  date: string;
  mode: GameMode;
  mapId: MapId;
  result: 'WIN' | 'LOSS' | 'DRAW';
  scoreCT: number;
  scoreT: number;
  playerTeam: Team;
  kills: number;
  deaths: number;
  headshots: number;
  mvpCount: number;
}

export interface RankDef {
  id: string;
  name: string;
  minRating: number;
  color: string;
  tier: number;
}

export interface PlayerProfile {
  credits: number;
  eventXp: number;
  rating: number;
  wins: number;
  losses: number;
  kills: number;
  deaths: number;
  headshots: number;
  plants: number;
  defuses: number;
  unlockedSkins: Record<string, SkinId[]>; // weaponId -> unlocked skinIds
  equippedSkins: Record<string, SkinId>; // weaponId -> active skinId
  missions: MissionProgress[];
  matchHistory: MatchRecord[];
  eventClaimedLevels: number[];
}

export interface CrosshairSettings {
  color: string;
  size: number; // 4 - 18 px
  gap: number; // 2 - 12 px
  thickness: number; // 1 - 4 px
  dot: boolean;
  dynamic: boolean;
}

export interface GameSettings {
  touchSensitivity: number; // 0.3 - 2.5
  adsSensitivity: number; // 0.2 - 1.5
  gyroSensitivity: number; // 0.2 - 2.5
  graphics: GraphicsQuality;
  volume: number; // 0 - 1
  hudOpacity: number; // 0.35 - 1
  showTouchControls: 'auto' | 'always' | 'off';
  buttonScale: number; // 0.8 - 1.3
  leftFireButton: boolean;
  aimAssist: boolean;
  gyroEnabled: boolean;
  showDevTools: boolean;
  networkTickRate: 10 | 15 | 20 | 30;
  backendUrl: string;
  turnUrl: string;
  turnUsername: string;
  turnCredential: string;
  forceTurnRelay: boolean;
  crosshair: CrosshairSettings;
}

export interface DamageIndicator {
  id: number;
  angleRad: number; // 0 = ahead, PI/2 = right, -PI/2 = left, PI = behind
  alpha: number; // 0..1
}

export interface KillFeedEntry {
  id: number;
  killerName: string;
  killerTeam: Team;
  victimName: string;
  victimTeam: Team;
  weaponId: WeaponId;
  headshot: boolean;
  wallbang: boolean;
  time: number;
}

export interface RadarActor {
  id: string;
  x: number;
  z: number;
  yaw: number;
  team: Team;
  alive: boolean;
  isPlayer: boolean;
  hasC4: boolean;
  spotted: boolean;
}

export interface RadarSmoke {
  x: number;
  z: number;
  radius: number;
}

export interface ScoreboardRow {
  id: string;
  name: string;
  team: Team;
  alive: boolean;
  kills: number;
  deaths: number;
  money: number;
  hp: number;
  isPlayer: boolean;
  isBot?: boolean;
  isRemotePlayer?: boolean;
  pingMs?: number;
  hasC4: boolean;
}

export interface HudSnapshot {
  screen: AppScreen;
  mode: GameMode;
  mapId: MapId;
  playerTeam: Team;
  phase: RoundPhase;
  roundNumber: number;
  scoreCT: number;
  scoreT: number;
  roundTimer: number;
  bombTimer: number;
  bombPlanted: boolean;
  bombSite: 'A' | 'B' | null;
  bombHolderId: string | null;
  playerHasC4: boolean;
  playerAlive: boolean;
  hp: number;
  armor: number;
  hasHelmet: boolean;
  hasDefuseKit: boolean;
  money: number;
  inBuyZone: boolean;
  activeSlot: 1 | 2 | 3 | 4 | 5;
  activeWeapon: WeaponId;
  activeSkin: SkinId;
  slots: {
    primary: WeaponId | null;
    secondary: WeaponId | null;
    melee: WeaponId;
    bomb: boolean;
    utilities: WeaponId[];
  };
  ammoInMag: number;
  reserveAmmo: number;
  reloading: boolean;
  reloadProgress: number;
  scopeLevel: 0 | 1 | 2;
  spreadPx: number;
  crouching: boolean;
  isMoving: boolean;
  canPlant: boolean;
  canDefuse: boolean;
  plantDefuseProgress: number; // 0..1
  interactLabel: string;
  flashAlpha: number;
  damageFlash: number;
  killFlash?: number;
  damageIndicators: DamageIndicator[];
  hitMarker: 'none' | 'body' | 'head' | 'kill';
  radioCallout: { text: string; team: Team } | null;
  spectatingName: string | null;
  activeUtilityIndex: number;
  nearbyDrop: { id: number; weaponId: WeaponId; label: string } | null;
  roundBanner: { title: string; subtitle: string; color: string } | null;
  roundHighlight: { id: number; title: string; subtitle: string; color: string } | null;
  deathCamActive: boolean;
  killFeed: KillFeedEntry[];
  radarActors: RadarActor[];
  radarSmokes: RadarSmoke[];
  radarWalls: { x: number; z: number; w: number; d: number; penetrable?: boolean }[];
  radarFloors?: {
    x1: number;
    z1: number;
    x2: number;
    z2: number;
    tone?: 'sand' | 'limestone' | 'slate' | 'tunnel' | 'spawnT' | 'spawnCT';
  }[];
  radarPolys?: {
    points: [number, number][];
    tone?: 'sand' | 'limestone' | 'slate' | 'tunnel' | 'wall';
  }[];
  radarBounds?: number;
  radarSiteA?: { x: number; z: number };
  radarSiteB?: { x: number; z: number };
  bombPos: { x: number; z: number; dropped: boolean; planted: boolean } | null;
  playerYaw: number;
  scoreboard: ScoreboardRow[];
  fps: number;
  drawCalls: number;
  noclip: boolean;
  networkStatus?: {
    enabled: boolean;
    isHost: boolean;
    roomCode: string;
    pingMs: number;
    packetLossPct: number;
    connectionMode: 'host' | 'connecting' | 'p2p' | 'relay' | 'disconnected';
    tickRate: number;
    hostDisconnected: boolean;
    hostDisconnectReason?: string;
  };
  matchStats: {
    kills: number;
    deaths: number;
    headshots: number;
    plants: number;
    defuses: number;
    mvpCount: number;
    mvpName: string;
    result: 'WIN' | 'LOSS' | 'DRAW';
    creditsEarned: number;
    xpEarned: number;
    ratingDelta: number;
    ratingBefore: number;
    ratingAfter: number;
    rankBefore: RankDef;
    rankAfter: RankDef;
    rankTransition: 'up' | 'down' | 'same';
  } | null;
}

export type SoundKey =
  | 'ak47'
  | 'm4a1s'
  | 'galil'
  | 'famas'
  | 'mp9'
  | 'mac10'
  | 'nova'
  | 'awp'
  | 'deagle'
  | 'usps'
  | 'glock18'
  | 'knife'
  | 'reload'
  | 'footstep'
  | 'c4_beep'
  | 'bomb_planted'
  | 'bomb_defused'
  | 'bomb_explode'
  | 'headshot'
  | 'hit'
  | 'round_start'
  | 'round_win'
  | 'round_loss'
  | 'rank_up'
  | 'ui_click'
  | 'radio_beep'
  | 'pickup'
  | 'drop'
  | 'smoke'
  | 'flash'
  | 'he'
  | 'molotov'
  | 'incendiary';

export interface TeleportSpot {
  id: string;
  label: string;
  x: number;
  y: number;
  z: number;
  yaw: number;
}

export interface AABB {
  minX: number;
  maxX: number;
  minY: number;
  maxY: number;
  minZ: number;
  maxZ: number;
  penetrable?: boolean;
  isGround?: boolean;
}

export interface Waypoint {
  id: string;
  x: number;
  z: number;
  lane: 'A' | 'Mid' | 'B' | 'SpawnCT' | 'SpawnT';
  neighbors: string[];
}

export interface GroundSurface {
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
  y0: number;
  y1?: number;
  axis?: 'x' | 'z';
}

