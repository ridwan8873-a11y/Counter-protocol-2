import test from 'node:test';
import assert from 'node:assert/strict';
import { DEFAULT_PROFILE, WEAPONS } from './data';
import {
  advanceMatchAfterRound,
  calculateHeadshotPct,
  calculateKD,
  calculateRoundEndBonus,
  calculateSpread,
  calculateWeaponDamage,
  clampMoney,
  collidesWithAABB,
  evaluateGroundSurfaceHeight,
  findNearestWaypoint,
  findWaypointPath,
  getBombBeepInterval,
  getFlashIntensity,
  getRankForRating,
  incrementMissionProgress,
  isSegmentClearAABB,
  pickRandomCTSetup,
  pickRandomTStrat,
  pointHitsAABB,
  resolveFloorHeight,
  rollWeaponCase,
  sampleSprayPattern,
} from './rules';

test('AK-47 headshot against helmet is a 1-tap kill at close range', () => {
  const res = calculateWeaponDamage({
    weapon: WEAPONS.ak47,
    hitZone: 'head',
    targetArmor: 100,
    targetHasHelmet: true,
    distance: 10,
    wallbang: false,
  });
  assert.ok(res.hpDamage >= 100, `Expected >=100 hpDamage, got ${res.hpDamage}`);
  assert.ok(res.armorDamage > 0);
});

test('wallbang significantly reduces bullet damage compared to direct hit', () => {
  const direct = calculateWeaponDamage({
    weapon: WEAPONS.ak47,
    hitZone: 'chest',
    targetArmor: 100,
    targetHasHelmet: true,
    distance: 15,
    wallbang: false,
  });
  const wall = calculateWeaponDamage({
    weapon: WEAPONS.ak47,
    hitZone: 'chest',
    targetArmor: 100,
    targetHasHelmet: true,
    distance: 15,
    wallbang: true,
  });
  assert.ok(wall.hpDamage < direct.hpDamage, `Wallbang (${wall.hpDamage}) should be less than direct (${direct.hpDamage})`);
});

test('counter-strafing and crouching tighten weapon spread vs running and jumping', () => {
  const standing = calculateSpread({
    weapon: WEAPONS.ak47,
    horizontalSpeed: 0.2,
    grounded: true,
    crouching: false,
    scoped: false,
    sprayIndex: 0,
  });
  const crouched = calculateSpread({
    weapon: WEAPONS.ak47,
    horizontalSpeed: 0,
    grounded: true,
    crouching: true,
    scoped: false,
    sprayIndex: 0,
  });
  const running = calculateSpread({
    weapon: WEAPONS.ak47,
    horizontalSpeed: 6.1,
    grounded: true,
    crouching: false,
    scoped: false,
    sprayIndex: 0,
  });
  const jumping = calculateSpread({
    weapon: WEAPONS.ak47,
    horizontalSpeed: 3.0,
    grounded: false,
    crouching: false,
    scoped: false,
    sprayIndex: 0,
  });
  assert.ok(crouched < standing);
  assert.ok(standing < running);
  assert.ok(running < jumping);
});

test('spray pattern keeps shot 1 dead-on, then pulls upward and weaves on sustained fire', () => {
  const first = sampleSprayPattern('ak47', 1);
  const tenth = sampleSprayPattern('ak47', 10);
  assert.equal(first.pitch, 0);
  assert.equal(first.yaw, 0);
  assert.ok(tenth.pitch > first.pitch);
  assert.ok(Math.abs(tenth.yaw) > 0);
  assert.equal(WEAPONS.deagle.automatic, false);
  assert.equal(WEAPONS.usps.automatic, false);
  assert.equal(WEAPONS.glock18.automatic, false);
  assert.equal(WEAPONS.ak47.automatic, true);
  assert.equal(WEAPONS.m4a1s.automatic, true);
  assert.equal(WEAPONS.galil.automatic, true);
  assert.equal(WEAPONS.famas.automatic, true);
  assert.equal(WEAPONS.mp9.automatic, true);
  assert.equal(WEAPONS.mac10.automatic, true);
  assert.equal(WEAPONS.mp9.killReward, 600);
  assert.equal(WEAPONS.mac10.killReward, 600);
  assert.equal(WEAPONS.awp.automatic, true);
  assert.equal(WEAPONS.knife.automatic, true);
});

test('economy clamps to $16000 and scales loss bonus correctly', () => {
  assert.equal(clampMoney(20000), 16000);
  assert.equal(clampMoney(-50), 0);
  assert.equal(calculateRoundEndBonus(true, 0, 'elim', 'CT'), 3250);
  assert.equal(calculateRoundEndBonus(true, 0, 'bomb_exploded', 'T'), 3500);
  assert.equal(calculateRoundEndBonus(false, 1, 'elim', 'CT'), 1400);
  assert.equal(calculateRoundEndBonus(false, 5, 'elim', 'CT'), 3400);
});

test('MR12 halftime swaps teams and scores, win at 13 ends match', () => {
  const beforeHalf = {
    roundNumber: 12,
    scoreCT: 7,
    scoreT: 4,
    playerTeam: 'CT' as const,
    lossStreakCT: 0,
    lossStreakT: 2,
    halftimeSwapped: false,
  };
  const atHalf = advanceMatchAfterRound(beforeHalf, 'CT');
  assert.equal(atHalf.triggeredHalftime, true);
  assert.equal(atHalf.scoreCT, 4);
  assert.equal(atHalf.scoreT, 8);
  assert.equal(atHalf.playerTeam, 'T');

  const winState = advanceMatchAfterRound(
    { ...atHalf, scoreCT: 12, scoreT: 8 },
    'CT'
  );
  assert.equal(winState.matchOver, true);
});

test('rank progression, K/D, HS%, mission progress, and case roulette work deterministically', () => {
  assert.equal(getRankForRating(900).name, 'Silver I');
  assert.equal(getRankForRating(2500).name, 'Global Elite');
  assert.equal(calculateKD(20, 10), '2.00');
  assert.equal(calculateHeadshotPct(5, 20), 25);

  const updated = incrementMissionProgress(DEFAULT_PROFILE.missions, 'headshots', 10);
  const hs = updated.find((m) => m.id === 'hs_5')!;
  assert.equal(hs.progress, 5);

  const legendary = rollWeaponCase(() => 0.95);
  assert.equal(legendary.rarity, 'legendary');
  const rare = rollWeaponCase(() => 0.1);
  assert.equal(rare.rarity, 'rare');
});

test('bomb beep accelerates and flashbang blinds based on facing direction', () => {
  assert.ok(getBombBeepInterval(35) > getBombBeepInterval(12));
  assert.ok(getBombBeepInterval(12) > getBombBeepInterval(3));
  assert.ok(getFlashIntensity(5, 0.9, true) > getFlashIntensity(5, -0.5, true));
  assert.equal(getFlashIntensity(5, 0.9, false), 0);
});

test('waypoint BFS routing and AABB corridor clearance detect walls and pick clear paths', () => {
  const colliders = [{ minX: -2, maxX: 2, minY: 0, maxY: 3, minZ: -1, maxZ: 1 }];
  assert.equal(pointHitsAABB(0, 0, colliders, 0.42, 1.7), true);
  assert.equal(pointHitsAABB(5, 0, colliders, 0.42, 1.7), false);
  assert.equal(isSegmentClearAABB(0, -5, 0, 5, colliders, 0.42, 1.7), false);
  assert.equal(isSegmentClearAABB(5, -5, 5, 5, colliders, 0.42, 1.7), true);

  const waypoints = [
    { id: 's', x: 0, z: -5, lane: 'Mid' as const, neighbors: ['side'] },
    { id: 'side', x: 5, z: 0, lane: 'A' as const, neighbors: ['s', 'g'] },
    { id: 'g', x: 0, z: 5, lane: 'Mid' as const, neighbors: ['side'] },
  ];
  assert.deepEqual(findWaypointPath(waypoints, 's', 'g'), ['s', 'side', 'g']);
  assert.equal(findNearestWaypoint(waypoints, 4.5, 0.2, colliders, 0.42).id, 'side');
});

test('Nova shotgun has high close-range potency, steep falloff, and $900 kill reward', () => {
  const close = calculateWeaponDamage({
    weapon: WEAPONS.nova,
    hitZone: 'chest',
    targetArmor: 100,
    targetHasHelmet: true,
    distance: 3,
    wallbang: false,
  });
  const far = calculateWeaponDamage({
    weapon: WEAPONS.nova,
    hitZone: 'chest',
    targetArmor: 100,
    targetHasHelmet: true,
    distance: 30,
    wallbang: false,
  });
  assert.equal(WEAPONS.nova.category, 'shotgun');
  assert.equal(WEAPONS.nova.killReward, 900);
  assert.ok(close.hpDamage > far.hpDamage * 2, `Close (${close.hpDamage}) should greatly exceed far (${far.hpDamage})`);
});

test('Molotov and Incendiary are strictly gated by team side', () => {
  assert.equal(WEAPONS.molotov.allowedTeam, 'T');
  assert.equal(WEAPONS.molotov.cost, 400);
  assert.equal(WEAPONS.incendiary.allowedTeam, 'CT');
  assert.equal(WEAPONS.incendiary.cost, 600);
});

test('rank tier advances cleanly across rank-up threshold', () => {
  const before = getRankForRating(1040);
  const after = getRankForRating(1060);
  assert.ok(after.tier > before.tier, `Expected tier (${after.tier}) > tier (${before.tier})`);
});

test('DE_SANDSTORM elevation solver handles sloped ramps, sunken pit, and step-up colliders cleanly', () => {
  const groundSurfaces = [
    { minX: 12, maxX: 26, minZ: -29, maxZ: -21, y0: 0, y1: 1.4, axis: 'x' as const },
    { minX: 26, maxX: 42, minZ: -37, maxZ: -18, y0: 1.4 },
  ];
  const depressedSurfaces = [{ minX: -35.5, maxX: -27, minZ: -30, maxZ: -22, y0: -0.55 }];
  const colliders = [{ minX: 0.6, maxX: 2.3, minY: 0, maxY: 0.95, minZ: 8.6, maxZ: 10.2, isGround: true }];

  // Halfway up A Ramp (x = 19, midway between 12 and 26)
  const midRamp = evaluateGroundSurfaceHeight(groundSurfaces[0], 19, -25);
  assert.ok(Math.abs(midRamp - 0.7) < 0.01);

  // Walking up A Ramp seamlessly transitions onto A Site (1.4m)
  assert.ok(Math.abs(resolveFloorHeight(19, -25, 0.68, colliders, groundSurfaces, depressedSurfaces) - 0.7) < 0.01);
  assert.ok(Math.abs(resolveFloorHeight(33.5, -27.5, 1.35, colliders, groundSurfaces, depressedSurfaces) - 1.4) < 0.01);

  // Sunken Pit bowl registers negative elevation (-0.55m)
  assert.ok(Math.abs(resolveFloorHeight(-31, -26, 0, colliders, groundSurfaces, depressedSurfaces) - -0.55) < 0.01);

  // X-Box blocks at y=0, yet once jumped onto top (y=0.95), player/bot walks over without colliding
  assert.equal(collidesWithAABB(1.4, 0, 9.4, 0.42, 1.7, colliders), true);
  assert.equal(collidesWithAABB(1.4, 0.95, 9.4, 0.42, 1.7, colliders), false);
});

test('randomized bot routing explores alternate flank lanes and valid tactical plans', () => {
  const waypoints = [
    { id: 'spawn', x: 0, z: 0, lane: 'SpawnT' as const, neighbors: ['long', 'short'] },
    { id: 'long', x: -10, z: -5, lane: 'A' as const, neighbors: ['spawn', 'site'] },
    { id: 'short', x: 10, z: -5, lane: 'Mid' as const, neighbors: ['spawn', 'mid'] },
    { id: 'mid', x: 10, z: -10, lane: 'Mid' as const, neighbors: ['short', 'site'] },
    { id: 'site', x: 0, z: -15, lane: 'A' as const, neighbors: ['long', 'mid'] },
  ];

  // Default deterministic BFS picks shortest lane ('long')
  assert.deepEqual(findWaypointPath(waypoints, 'spawn', 'site'), ['spawn', 'long', 'site']);

  // Penalizing 'long' forces bot cleanly down the alternate flank ('short' -> 'mid')
  assert.deepEqual(
    findWaypointPath(waypoints, 'spawn', 'site', { penaltyIds: new Set(['long']) }),
    ['spawn', 'short', 'mid', 'site']
  );

  // Randomized mode yields valid start->goal paths and varies across rolls
  const seen = new Set<string>();
  for (let i = 0; i < 40; i++) {
    const path = findWaypointPath(waypoints, 'spawn', 'site', { randomize: true });
    assert.equal(path[0], 'spawn');
    assert.equal(path[path.length - 1], 'site');
    seen.add(path.join('>'));
  }
  assert.ok(seen.size >= 2, `Expected multiple randomized routes, got: ${[...seen].join(', ')}`);

  // Random T strats and CT formations always produce valid choices
  const strats = new Set<string>();
  for (let i = 0; i < 40; i++) {
    strats.add(pickRandomTStrat());
    const [a, m, b] = pickRandomCTSetup();
    assert.equal(a + m + b, 5);
    assert.ok(a >= 1 && m >= 1 && b >= 1);
  }
  assert.ok(strats.size >= 3, `Expected varied T strats across rounds, got: ${[...strats].join(', ')}`);
});



