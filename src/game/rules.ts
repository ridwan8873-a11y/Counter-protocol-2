import { MISSIONS, RANKS, SKINABLE_WEAPONS, SKIN_LIST, WEAPONS } from './data';
import type {
  AABB,
  GroundSurface,
  HitZone,
  MissionProgress,
  PlayerProfile,
  RankDef,
  SkinId,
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
 * Deterministic CS2-style recoil offset (pitch/yaw in radians) for shot index.
 * Shot #1 always fires dead-on with zero recoil offset; kick begins from shot #2.
 */
export function sampleSprayPattern(weaponId: WeaponId, shotIndex: number): { pitch: number; yaw: number } {
  const w = WEAPONS[weaponId];
  if (!w || w.recoilKick === 0 || shotIndex <= 1) {
    return { pitch: 0, yaw: 0 };
  }
  const n = Math.min(shotIndex - 1, 29);
  // First 8 recoil shots pull mostly up; later shots weave left then right (T-shape)
  const pitch = Math.min(w.recoilMax, n * w.recoilKick * (n <= 8 ? 1.0 : 0.38));
  let yaw = 0;
  if (n > 5) {
    const wave = Math.sin((n - 5) * 0.55) * 0.022;
    const drift = n < 16 ? -0.01 : 0.012;
    yaw = wave + drift;
  }
  return { pitch, yaw };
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
      const stepCost = 1 + (randomize ? rng() * 1.15 : 0) + (penaltyIds?.has(nextId) ? 3.5 : 0);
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

