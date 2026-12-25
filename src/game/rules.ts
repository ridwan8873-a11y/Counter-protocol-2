import { MISSIONS, RANKS, SKINABLE_WEAPONS, SKIN_LIST, WEAPONS } from './data';
import type {
  AABB,
  Difficulty,
  GraphicsQuality,
  GroundSurface,
  HitZone,
  MapId,
  MissionProgress,
  PlayerProfile,
  RankDef,
  SkinId,
  SurfaceType,
  Team,
  Waypoint,
  WeaponDef,
  WeaponId,
} from './types';

export const MAX_MONEY = 16000;
export const START_MONEY = 800;
export const FREEZE_TIME_SEC = 5;
export const ROUND_TIME_SEC = 115; // 1:55
export const BOMB_TIME_SEC = 40;
export const MR12_HALFTIME_ROUND = 12;
export const MR12_WIN_SCORE = 13;

export const HITZONE_MULTIPLIERS: Record<HitZone, number> = {
  head: 4.0,
  chest: 1.0,
  stomach: 1.25,
  limb: 0.75,
};

export interface DamageCalcInput {
  weapon: WeaponDef;
  hitZone: HitZone;
  targetArmor: number;
  targetHasHelmet: boolean;
  distance: number;
  wallbang: boolean;
}

export interface DamageCalcResult {
  hpDamage: number;
  armorDamage: number;
  isFatalHint: boolean;
}

export function calculateWeaponDamage(input: DamageCalcInput): DamageCalcResult {
  const { weapon, hitZone, targetArmor, targetHasHelmet, distance, wallbang } = input;
  const zoneMult = HITZONE_MULTIPLIERS[hitZone] ?? 1.0;

  // Distance falloff (sniper barely falls off; shotgun drops off rapidly past close range)
  const falloffRate =
    weapon.id === 'awp'
      ? 0.0008
      : weapon.category === 'shotgun'
        ? 0.032
        : weapon.category === 'rifle'
          ? 0.003
          : 0.006;
  const minDistMult = weapon.category === 'shotgun' ? 0.25 : 0.68;
  const distMult = Math.max(minDistMult, 1.0 - distance * falloffRate);

  let raw = weapon.damage * zoneMult * distMult;
  if (wallbang) {
    raw *= Math.max(0.28, weapon.penetration * 0.68);
  }

  const armored =
    targetArmor > 0 &&
    hitZone !== 'limb' &&
    (hitZone !== 'head' || targetHasHelmet);

  let hpDamage = raw;
  let armorDamage = 0;

  if (armored) {
    const penetrated = raw * weapon.armorPen;
    const absorbed = (raw - penetrated) * 0.55;
    if (absorbed > targetArmor) {
      hpDamage = raw - targetArmor / 0.55;
      armorDamage = targetArmor;
    } else {
      hpDamage = penetrated;
      armorDamage = Math.ceil(absorbed);
    }
  }

  const finalHp = Math.max(1, Math.round(hpDamage));
  return {
    hpDamage: finalHp,
    armorDamage: Math.max(0, Math.min(targetArmor, Math.round(armorDamage))),
    isFatalHint: finalHp >= 100,
  };
}

export interface SpreadInput {
  weapon: WeaponDef;
  horizontalSpeed: number;
  grounded: boolean;
  crouching: boolean;
  scoped: boolean;
  scopeLevel?: 0 | 1 | 2;
  sprayIndex: number;
}

/**
 * Computes effective angular spread in radians taking into account
 * movement inaccuracy, counter-strafing (near-zero speed), crouching, airborne,
 * and continuous spray index.
 */
export function calculateSpread(input: SpreadInput): number {
  const { weapon, horizontalSpeed, grounded, crouching, scoped, scopeLevel = 0, sprayIndex } = input;
  if (weapon.category === 'melee' || weapon.category === 'bomb' || weapon.category === 'utility') {
    return 0;
  }

  let spread = weapon.baseSpread;
  if (weapon.id === 'awp' && !scoped) {
    spread += 0.045; // noscope inaccuracy
  } else if (weapon.id === 'awp' && scopeLevel >= 1) {
    spread = 0; // razor-accurate scoped shot
  }

  // Counter-strafing deadzone: speeds below 0.7 m/s restore crisp standing accuracy
  const speedRatio =
    horizontalSpeed <= 0.7
      ? 0
      : Math.min(1, (horizontalSpeed - 0.7) / Math.max(1, weapon.moveSpeed - 0.7));
  spread += weapon.moveSpread * speedRatio * speedRatio;

  if (!grounded) {
    spread += weapon.jumpSpread;
  }
  if (crouching && grounded) {
    spread *= weapon.crouchMult;
  }

  // Continuous spray bloom
  const sprayBloom = Math.min(0.036, Math.max(0, sprayIndex - 1) * 0.0036);
  spread += sprayBloom;

  return spread;
}

/**
 * Deterministic CS2-style recoil offset (pitch/yaw in radians) with unique weapon signatures.
 * Shot #1 always fires dead-on with zero recoil offset; kick begins from shot #2.
 */
export function sampleSprayPattern(weaponId: WeaponId, shotIndex: number): { pitch: number; yaw: number } {
  const w = WEAPONS[weaponId];
  if (!w || w.recoilKick === 0 || shotIndex <= 1) {
    return { pitch: 0, yaw: 0 };
  }
  const n = Math.min(shotIndex - 1, 29);

  if (weaponId === 'ak47') {
    // Iconic heavy vertical climb (shots 2-9) then strong classic T-pattern weave left -> right
    const pitch = Math.min(w.recoilMax, n <= 8 ? n * 0.0255 : 0.204 + (n - 8) * 0.0022);
    let yaw = 0;
    if (n >= 5 && n < 13) yaw = -0.008 * (n - 4);
    else if (n >= 13 && n < 21) yaw = -0.064 + 0.0155 * (n - 12);
    else if (n >= 21) yaw = 0.06 - 0.011 * (n - 20);
    return { pitch, yaw };
  }
  if (weaponId === 'm4a1s') {
    // Tighter, controllable vertical pull with mild predictable horizontal drift
    const pitch = Math.min(w.recoilMax, n <= 7 ? n * 0.0165 : 0.1155 + (n - 7) * 0.003);
    let yaw = 0;
    if (n >= 5 && n < 12) yaw = 0.0045 * (n - 4);
    else if (n >= 12) yaw = 0.0315 - 0.005 * (n - 11);
    return { pitch, yaw };
  }
  if (weaponId === 'deagle') {
    // High vertical snap requiring crisp tap recovery
    const pitch = Math.min(w.recoilMax, n * 0.048);
    const yaw = (n % 2 === 0 ? 1 : -1) * Math.min(0.02, n * 0.004);
    return { pitch, yaw };
  }
  if (weaponId === 'famas') {
    const pitch = Math.min(w.recoilMax, n <= 6 ? n * 0.018 : 0.108 + (n - 6) * 0.0035);
    const yaw = n >= 4 ? Math.sin((n - 4) * 0.72) * 0.024 : 0;
    return { pitch, yaw };
  }
  if (weaponId === 'galil') {
    const pitch = Math.min(w.recoilMax, n <= 8 ? n * 0.021 : 0.168 + (n - 8) * 0.0028);
    const yaw = n >= 5 ? -Math.sin((n - 5) * 0.58) * 0.034 : 0;
    return { pitch, yaw };
  }
  if (weaponId === 'mp9' || weaponId === 'mac10') {
    const pitch = Math.min(w.recoilMax, n * (weaponId === 'mac10' ? 0.016 : 0.013));
    const yaw = n >= 4 ? Math.sin((n - 4) * 0.85) * 0.019 : 0;
    return { pitch, yaw };
  }

  const pitch = Math.min(w.recoilMax, n * w.recoilKick * (n <= 8 ? 1.0 : 0.38));
  let yaw = 0;
  if (n > 5) {
    yaw = Math.sin((n - 5) * 0.55) * 0.02 + (n < 16 ? -0.008 : 0.01);
  }
  return { pitch, yaw };
}

export interface BotDifficultyStats {
  accuracy: number;
  speed: number;
  reactionTime: number; // seconds before firing at newly visible target
  fireIntervalMin: number;
  fireIntervalRand: number;
  headshotChance: number;
  strafeSpeed: number;
  hearsGunfireDist: number;
}

export function getBotDifficultyStats(difficulty: Difficulty): BotDifficultyStats {
  switch (difficulty) {
    case 'easy':
      return {
        accuracy: 0.2,
        speed: 3.55,
        reactionTime: 0.72,
        fireIntervalMin: 0.62,
        fireIntervalRand: 0.34,
        headshotChance: 0.05,
        strafeSpeed: 0,
        hearsGunfireDist: 14,
      };
    case 'normal':
      return {
        accuracy: 0.36,
        speed: 4.15,
        reactionTime: 0.44,
        fireIntervalMin: 0.42,
        fireIntervalRand: 0.24,
        headshotChance: 0.11,
        strafeSpeed: 1.05,
        hearsGunfireDist: 22,
      };
    case 'hard':
      return {
        accuracy: 0.54,
        speed: 4.7,
        reactionTime: 0.28,
        fireIntervalMin: 0.29,
        fireIntervalRand: 0.14,
        headshotChance: 0.22,
        strafeSpeed: 1.75,
        hearsGunfireDist: 30,
      };
    case 'expert':
      return {
        accuracy: 0.68,
        speed: 5.05,
        reactionTime: 0.18,
        fireIntervalMin: 0.22,
        fireIntervalRand: 0.1,
        headshotChance: 0.32,
        strafeSpeed: 2.35,
        hearsGunfireDist: 42,
      };
  }
}

/**
 * Computes stereo pan (-1 left .. +1 right) and distance-attenuated gain (0..1)
 * relative to player listener position & yaw.
 */
export function computeSpatialAudio(
  listenerX: number,
  listenerZ: number,
  listenerYaw: number,
  srcX: number,
  srcZ: number,
  maxDist = 48
): { gain: number; pan: number } {
  const dx = srcX - listenerX;
  const dz = srcZ - listenerZ;
  const dist = Math.hypot(dx, dz);
  if (dist >= maxDist) return { gain: 0, pan: 0 };
  if (dist < 0.5) return { gain: 1, pan: 0 };

  // Smooth inverse-square-like falloff tuned for readable tactical footsteps & gunfire
  const norm = dist / maxDist;
  const gain = Math.max(0.02, Math.pow(1 - norm, 1.55));

  // Right vector for Three.js yaw (forward is -sin(yaw), -cos(yaw))
  const rightX = Math.cos(listenerYaw);
  const rightZ = -Math.sin(listenerYaw);
  const dotRight = (dx * rightX + dz * rightZ) / dist;
  const pan = Math.max(-0.92, Math.min(0.92, dotRight));
  return { gain, pan };
}

export type BotLodTier = 'full' | 'mid' | 'far';

/**
 * Classifies actor animation/detail LOD tier by distance from camera
 * to sustain smooth mobile frame rates without hiding silhouettes.
 */
export function computeBotLodTier(distance: number): BotLodTier {
  if (distance <= 20) return 'full';
  if (distance <= 40) return 'mid';
  return 'far';
}

/**
 * Computes multi-joint collapse angles during bot elimination (progress 0..1)
 * so bots slump naturally instead of tipping over as a rigid box.
 */
export function computeBotDeathPose(progress: number): {
  bodyPitch: number;
  kneeBend: number;
  hipDrop: number;
  headPitch: number;
  weaponDrop: number;
} {
  const t = Math.max(0, Math.min(1, progress));
  const eased = 1 - Math.pow(1 - t, 3);
  return {
    bodyPitch: eased === 0 ? 0 : -1.48 * eased,
    kneeBend: 1.05 * Math.sin(Math.min(1, t * 1.4) * Math.PI * 0.5),
    hipDrop: 0.48 * eased,
    headPitch: 0.36 * eased,
    weaponDrop: eased === 0 ? 0 : -0.65 * eased,
  };
}

/**
 * Classifies ground material under (x, z) for distinct surface footsteps & landings.
 */
export function getSurfaceType(mapId: MapId, x: number, z: number, playerY = 0): SurfaceType {
  // Elevated crates/platforms in both maps feel like wood/concrete
  if (mapId === 'de_sandstorm') {
    // CT Spawn & CT Ramp slate stone pavers + A Site / Catwalk limestone
    if (x >= 19 && x <= 43 && z >= -5.5 && z <= 28.5) return 'concrete';
    if (x >= 9.5 && x <= 19.5 && z >= 1.2 && z <= 11.8) return 'concrete';
    if (x >= 10 && x <= 42 && z >= -36 && z <= -13.8) return 'concrete';
    // Tunnels stone masonry
    if (x >= -15.5 && x <= 7.5 && z >= 20 && z <= 35.5) return 'concrete';
    // Elevated wooden crates (approximate)
    if (playerY >= 1.9) return 'wood';
    return 'sand';
  }
  // DE_FRACTURE: industrial facility — asphalt/concrete slabs & steel bridge catwalk
  if (x >= 22 && x <= 46 && z >= -28 && z <= -10) return 'metal';
  if (playerY >= 0.8) return 'wood';
  return 'concrete';
}

export function clampMoney(amount: number): number {
  return Math.max(0, Math.min(MAX_MONEY, Math.round(amount)));
}

export function calculateRoundEndBonus(
  won: boolean,
  lossStreak: number,
  reason: 'elim' | 'bomb_exploded' | 'bomb_defused' | 'time',
  team: Team
): number {
  if (won) {
    if (reason === 'bomb_exploded' || reason === 'bomb_defused') {
      return 3500;
    }
    return 3250;
  }
  // CS2 escalating loss bonus: 1400, 1900, 2400, 2900, 3400
  const streakBonus = Math.min(4, Math.max(0, lossStreak - 1)) * 500;
  const base = 1400 + streakBonus;
  // T-side gets +$800 bonus if bomb was planted even on loss (handled separately or included)
  return team === 'T' && reason === 'bomb_defused' ? base + 800 : base;
}

export interface MatchScoreState {
  roundNumber: number;
  scoreCT: number;
  scoreT: number;
  playerTeam: Team;
  lossStreakCT: number;
  lossStreakT: number;
  halftimeSwapped: boolean;
}

export function advanceMatchAfterRound(
  state: MatchScoreState,
  winner: Team
): MatchScoreState & { matchOver: boolean; triggeredHalftime: boolean } {
  const nextCT = state.scoreCT + (winner === 'CT' ? 1 : 0);
  const nextT = state.scoreT + (winner === 'T' ? 1 : 0);
  const nextLossCT = winner === 'CT' ? 0 : state.lossStreakCT + 1;
  const nextLossT = winner === 'T' ? 0 : state.lossStreakT + 1;
  const nextRound = state.roundNumber + 1;

  if (nextCT >= MR12_WIN_SCORE || nextT >= MR12_WIN_SCORE) {
    return {
      ...state,
      roundNumber: state.roundNumber,
      scoreCT: nextCT,
      scoreT: nextT,
      lossStreakCT: nextLossCT,
      lossStreakT: nextLossT,
      matchOver: true,
      triggeredHalftime: false,
    };
  }

  const totalPlayed = nextCT + nextT;
  const triggeredHalftime = !state.halftimeSwapped && totalPlayed === MR12_HALFTIME_ROUND;
  if (triggeredHalftime) {
    return {
      roundNumber: nextRound,
      scoreCT: nextT,
      scoreT: nextCT,
      playerTeam: state.playerTeam === 'CT' ? 'T' : 'CT',
      lossStreakCT: 0,
      lossStreakT: 0,
      halftimeSwapped: true,
      matchOver: false,
      triggeredHalftime: true,
    };
  }

  return {
    roundNumber: nextRound,
    scoreCT: nextCT,
    scoreT: nextT,
    playerTeam: state.playerTeam,
    lossStreakCT: nextLossCT,
    lossStreakT: nextLossT,
    halftimeSwapped: state.halftimeSwapped,
    matchOver: false,
    triggeredHalftime: false,
  };
}

export function getRankForRating(rating: number): RankDef {
  let current = RANKS[0];
  for (const r of RANKS) {
    if (rating >= r.minRating) current = r;
  }
  return current;
}

export function getNextRank(rating: number): RankDef | null {
  for (const r of RANKS) {
    if (r.minRating > rating) return r;
  }
  return null;
}

export function calculateKD(kills: number, deaths: number): string {
  if (deaths <= 0) return kills.toFixed(2);
  return (kills / deaths).toFixed(2);
}

export function calculateHeadshotPct(headshots: number, kills: number): number {
  if (kills <= 0) return 0;
  return Math.round((headshots / kills) * 100);
}

export function incrementMissionProgress(
  missions: MissionProgress[],
  type: 'headshots' | 'kills' | 'ak47_wins' | 'bomb_action' | 'play_matches',
  amount: number
): MissionProgress[] {
  if (amount <= 0) return missions;
  return missions.map((mp) => {
    const def = MISSIONS.find((d) => d.id === mp.id);
    if (!def || def.type !== type || mp.claimed) return mp;
    return {
      ...mp,
      progress: Math.min(def.target, mp.progress + amount),
    };
  });
}

export function computeRatingDelta(
  result: 'WIN' | 'LOSS' | 'DRAW',
  kills: number,
  deaths: number,
  mvpCount: number
): number {
  const base = result === 'WIN' ? 38 : result === 'LOSS' ? -22 : 6;
  const perf = Math.round((kills - deaths) * 1.8 + mvpCount * 4);
  return Math.max(-45, Math.min(75, base + perf));
}

export interface CaseDrop {
  weaponId: WeaponId;
  skinId: SkinId;
  rarity: 'rare' | 'mythic' | 'legendary';
}

export function rollWeaponCase(rng: () => number = Math.random): CaseDrop {
  const roll = rng();
  let rarity: 'rare' | 'mythic' | 'legendary' = 'rare';
  if (roll > 0.9) rarity = 'legendary';
  else if (roll > 0.56) rarity = 'mythic';

  const eligibleSkins = SKIN_LIST.filter((s) => s.rarity === rarity);
  const chosenSkin = eligibleSkins[Math.floor(rng() * eligibleSkins.length)] ?? SKIN_LIST[1];
  const chosenWeapon = SKINABLE_WEAPONS[Math.floor(rng() * SKINABLE_WEAPONS.length)] ?? 'ak47';

  return {
    weaponId: chosenWeapon,
    skinId: chosenSkin.id,
    rarity,
  };
}

export function hasSkinUnlocked(profile: PlayerProfile, weaponId: WeaponId, skinId: SkinId): boolean {
  if (skinId === 'default') return true;
  return (profile.unlockedSkins[weaponId] ?? ['default']).includes(skinId);
}

export function formatClock(seconds: number): string {
  const s = Math.max(0, Math.ceil(seconds));
  const m = Math.floor(s / 60);
  const r = s % 60;
  return `${m}:${r < 10 ? '0' : ''}${r}`;
}

export function getBombBeepInterval(bombTimer: number): number {
  if (bombTimer > 20) return 1.0;
  if (bombTimer > 10) return 0.52;
  if (bombTimer > 5) return 0.28;
  return 0.14;
}

export function getFlashIntensity(
  distance: number,
  dotToCamera: number,
  hasLineOfSight: boolean
): number {
  if (!hasLineOfSight || distance > 28) return 0;
  const distFactor = Math.max(0, 1 - distance / 28);
  const facingFactor = dotToCamera > 0.25 ? 1.0 : dotToCamera > -0.1 ? 0.55 : 0.2;
  return Math.min(1, distFactor * facingFactor * 1.15);
}

export function evaluateGroundSurfaceHeight(surf: GroundSurface, x: number, z: number): number {
  if (surf.axis === 'x' && surf.y1 !== undefined) {
    const span = surf.maxX - surf.minX;
    const t = span > 0.0001 ? Math.max(0, Math.min(1, (x - surf.minX) / span)) : 0;
    return surf.y0 + (surf.y1 - surf.y0) * t;
  }
  if (surf.axis === 'z' && surf.y1 !== undefined) {
    const span = surf.maxZ - surf.minZ;
    const t = span > 0.0001 ? Math.max(0, Math.min(1, (z - surf.minZ) / span)) : 0;
    return surf.y0 + (surf.y1 - surf.y0) * t;
  }
  return surf.y0;
}

export function resolveFloorHeight(
  x: number,
  z: number,
  curY: number,
  colliders: AABB[],
  groundSurfaces?: GroundSurface[],
  depressedSurfaces?: GroundSurface[],
  stepUpLimit = 0.54
): number {
  let baseY = 0;
  if (depressedSurfaces) {
    for (const d of depressedSurfaces) {
      if (x >= d.minX && x <= d.maxX && z >= d.minZ && z <= d.maxZ) {
        const h = evaluateGroundSurfaceHeight(d, x, z);
        if (h < baseY) baseY = h;
      }
    }
  }
  let bestY = baseY;
  if (groundSurfaces) {
    for (const g of groundSurfaces) {
      if (x >= g.minX && x <= g.maxX && z >= g.minZ && z <= g.maxZ) {
        const h = evaluateGroundSurfaceHeight(g, x, z);
        if (h <= curY + stepUpLimit && h > bestY) {
          bestY = h;
        }
      }
    }
  }
  for (const c of colliders) {
    if (!c.isGround) continue;
    if (x >= c.minX && x <= c.maxX && z >= c.minZ && z <= c.maxZ && c.maxY <= curY + stepUpLimit) {
      if (c.maxY > bestY) bestY = c.maxY;
    }
  }
  return bestY;
}

export function collidesWithAABB(
  x: number,
  y: number,
  z: number,
  radius: number,
  height: number,
  colliders: AABB[],
  stepTolerance = 0.48
): boolean {
  for (const c of colliders) {
    if (c.isGround && y + stepTolerance >= c.maxY) continue;
    if (y + height <= c.minY || y >= c.maxY) continue;
    if (x + radius > c.minX && x - radius < c.maxX && z + radius > c.minZ && z - radius < c.maxZ) {
      return true;
    }
  }
  return false;
}

export function pointHitsAABB(
  x: number,
  z: number,
  colliders: AABB[],
  radius = 0.42,
  actorHeight = 1.7,
  actorBaseY = 0
): boolean {
  for (const c of colliders) {
    if (c.isGround && actorBaseY + 0.48 >= c.maxY) continue;
    if (actorBaseY + actorHeight <= c.minY || actorBaseY >= c.maxY) continue;
    if (x + radius > c.minX && x - radius < c.maxX && z + radius > c.minZ && z - radius < c.maxZ) {
      return true;
    }
  }
  return false;
}

export function isSegmentClearAABB(
  x1: number,
  z1: number,
  x2: number,
  z2: number,
  colliders: AABB[],
  radius = 0.42,
  actorHeight = 1.7,
  stepSize = 0.35,
  actorBaseY = 0
): boolean {
  const dist = Math.hypot(x2 - x1, z2 - z1);
  const steps = Math.max(1, Math.ceil(dist / stepSize));
  for (let i = 0; i <= steps; i++) {
    const t = i / steps;
    const x = x1 + (x2 - x1) * t;
    const z = z1 + (z2 - z1) * t;
    if (pointHitsAABB(x, z, colliders, radius, actorHeight, actorBaseY)) {
      return false;
    }
  }
  return true;
}

export function findNearestWaypoint(
  waypoints: Waypoint[],
  x: number,
  z: number,
  colliders?: AABB[],
  radius = 0.42
): Waypoint {
  let bestClear: Waypoint | null = null;
  let bestClearDist = Infinity;
  let bestAny = waypoints[0];
  let bestAnyDist = Infinity;

  for (const wp of waypoints) {
    const d = Math.hypot(wp.x - x, wp.z - z);
    if (d < bestAnyDist) {
      bestAnyDist = d;
      bestAny = wp;
    }
    if (colliders && d < bestClearDist && isSegmentClearAABB(x, z, wp.x, wp.z, colliders, radius)) {
      bestClearDist = d;
      bestClear = wp;
    }
  }
  return bestClear ?? bestAny;
}

export type TSidedStrat = 'rush_a' | 'rush_b' | 'split_a' | 'split_b' | 'fake_a_to_b' | 'fake_b_to_a';

export function pickRandomTStrat(rng: () => number = Math.random): TSidedStrat {
  const strats: TSidedStrat[] = ['rush_a', 'rush_b', 'split_a', 'split_b', 'fake_a_to_b', 'fake_b_to_a'];
  return strats[Math.floor(rng() * strats.length) % strats.length];
}

export function pickRandomCTSetup(rng: () => number = Math.random): [number, number, number] {
  const formations: [number, number, number][] = [
    [2, 1, 2],
    [3, 1, 1],
    [1, 1, 3],
    [2, 2, 1],
    [1, 2, 2],
  ];
  return formations[Math.floor(rng() * formations.length) % formations.length];
}

export function findWaypointPath(
  waypoints: Waypoint[],
  startId: string,
  goalId: string,
  options?: { randomize?: boolean; penaltyIds?: Set<string>; rng?: () => number }
): string[] {
  if (startId === goalId) return [startId];
  const byId = new Map<string, Waypoint>();
  for (const wp of waypoints) byId.set(wp.id, wp);
  if (!byId.has(startId) || !byId.has(goalId)) return [];

  const randomize = Boolean(options?.randomize);
  const penaltyIds = options?.penaltyIds;
  const rng = options?.rng ?? Math.random;

  if (!randomize && (!penaltyIds || penaltyIds.size === 0)) {
    const queue: string[] = [startId];
    const parent = new Map<string, string | null>();
    parent.set(startId, null);

    while (queue.length > 0) {
      const curId = queue.shift()!;
      if (curId === goalId) {
        const path: string[] = [];
        let k: string | null = goalId;
        while (k !== null) {
          path.push(k);
          k = parent.get(k) ?? null;
        }
        path.reverse();
        return path;
      }
      const cur = byId.get(curId);
      if (!cur) continue;
      for (const nextId of cur.neighbors) {
        if (!parent.has(nextId) && byId.has(nextId)) {
          parent.set(nextId, curId);
          queue.push(nextId);
        }
      }
    }
    return [];
  }

  // Weighted / randomized shortest-path search (Dijkstra on small graph) so bots vary lanes & flanks naturally
  const dist = new Map<string, number>();
  const parent = new Map<string, string | null>();
  const visited = new Set<string>();
  const open: string[] = [startId];
  dist.set(startId, 0);
  parent.set(startId, null);

  while (open.length > 0) {
    let bestIdx = 0;
    let bestDist = dist.get(open[0]) ?? Infinity;
    for (let i = 1; i < open.length; i++) {
      const d = dist.get(open[i]) ?? Infinity;
      if (d < bestDist) {
        bestDist = d;
        bestIdx = i;
      }
    }
    const curId = open.splice(bestIdx, 1)[0];
    if (visited.has(curId)) continue;
    visited.add(curId);

    if (curId === goalId) {
      const path: string[] = [];
      let k: string | null = goalId;
      while (k !== null) {
        path.push(k);
        k = parent.get(k) ?? null;
      }
      path.reverse();
      return path;
    }

    const cur = byId.get(curId);
    if (!cur) continue;
    const neighbors = cur.neighbors.slice();
    if (randomize) {
      for (let i = neighbors.length - 1; i > 0; i--) {
        const j = Math.floor(rng() * (i + 1));
        const tmp = neighbors[i];
        neighbors[i] = neighbors[j];
        neighbors[j] = tmp;
      }
    }
    for (const nextId of neighbors) {
      if (visited.has(nextId) || !byId.has(nextId)) continue;
      const stepCost = 1 + (randomize ? rng() * 3.2 : 0) + (penaltyIds?.has(nextId) ? 3.5 : 0);
      const nextDist = bestDist + stepCost;
      if (nextDist < (dist.get(nextId) ?? Infinity)) {
        dist.set(nextId, nextDist);
        parent.set(nextId, curId);
        open.push(nextId);
      }
    }
  }
  return [];
}

export interface FxCaps {
  maxParticles: number;
  maxDecals: number;
  maxShells: number;
  maxTracers: number;
  particleScale: number;
}

export function getFxCaps(graphics: GraphicsQuality): FxCaps {
  if (graphics === 'low') {
    return {
      maxParticles: 36,
      maxDecals: 20,
      maxShells: 12,
      maxTracers: 8,
      particleScale: 0.6,
    };
  }
  return {
    maxParticles: 72,
    maxDecals: 44,
    maxShells: 24,
    maxTracers: 16,
    particleScale: 1,
  };
}

/**
 * Host-authoritative fire rate validator: permits mild network arrival jitter (22%)
 * while blocking impossible rapid-fire client packets.
 */
export function validateShotFireRate(
  lastShotMs: number,
  nowMs: number,
  fireRatePerSec: number
): boolean {
  if (fireRatePerSec <= 0) return false;
  if (lastShotMs <= 0) return true;
  const minIntervalMs = (1000 / fireRatePerSec) * 0.78;
  return nowMs - lastShotMs >= minIntervalMs;
}

export interface ArenaEvalInput {
  mode: 'tdm' | 'ffa' | 'deathmatch';
  playerId: string;
  playerTeam: Team;
  playerKills: number;
  scoreCT: number;
  scoreT: number;
  scoreLimit: number;
  actors: { id: string; name: string; team: Team; kills: number; deaths: number }[];
  timeExpired: boolean;
}

export interface ArenaEvalResult {
  matchOver: boolean;
  result: 'WIN' | 'LOSS' | 'DRAW';
  winnerLabel: string;
}

export function evaluateArenaWinner(input: ArenaEvalInput): ArenaEvalResult {
  const { mode, playerId, playerTeam, playerKills, scoreCT, scoreT, scoreLimit, actors, timeExpired } = input;
  if (mode === 'ffa' || mode === 'deathmatch') {
    const sorted = [...actors].sort((a, b) => b.kills - a.kills || a.deaths - b.deaths);
    const leader = sorted[0];
    const reachedLimit = leader ? leader.kills >= scoreLimit : false;
    const matchOver = reachedLimit || timeExpired;
    if (!matchOver) {
      return { matchOver: false, result: 'DRAW', winnerLabel: '' };
    }
    const maxKills = leader?.kills ?? playerKills;
    const coLeaders = sorted.filter((a) => a.kills === maxKills);
    if (coLeaders.length > 1 && coLeaders.some((a) => a.id === playerId)) {
      return { matchOver: true, result: 'DRAW', winnerLabel: 'TIE' };
    }
    const won = leader ? leader.id === playerId : false;
    return {
      matchOver: true,
      result: won ? 'WIN' : 'LOSS',
      winnerLabel: leader?.name ?? 'LEADER',
    };
  }

  // Team Deathmatch (TDM)
  const reachedLimit = scoreCT >= scoreLimit || scoreT >= scoreLimit;
  const matchOver = reachedLimit || timeExpired;
  if (!matchOver) {
    return { matchOver: false, result: 'DRAW', winnerLabel: '' };
  }
  if (scoreCT === scoreT) {
    return { matchOver: true, result: 'DRAW', winnerLabel: 'DRAW' };
  }
  const winTeam: Team = scoreCT > scoreT ? 'CT' : 'T';
  return {
    matchOver: true,
    result: winTeam === playerTeam ? 'WIN' : 'LOSS',
    winnerLabel: winTeam === 'CT' ? 'COUNTER-TERRORISTS' : 'TERRORISTS',
  };
}

