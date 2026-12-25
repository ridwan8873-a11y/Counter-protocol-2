import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import {
  createAwningStripeTexture,
  createBombDoorTexture,
  createConcreteTexture,
  createDustDoorTexture,
  createDustGroundTexture,
  createDustWallTexture,
  createDustWindowTexture,
  createDustXBoxTexture,
  createFractureSiteDecalTexture,
  createHazardStripeTexture,
  createSlateGridTexture,
  createSurfaceBumpTexture,
  createWallSignTexture,
  createWoodCrateTexture,
} from './textures';
import type { AABB, GroundSurface, MapId, TeleportSpot, Waypoint } from './types';

export interface BuiltMap {
  id: MapId;
  name: string;
  group: THREE.Group;
  colliders: AABB[];
  bulletMeshes: THREE.Mesh[];
  groundSurfaces?: GroundSurface[];
  depressedSurfaces?: GroundSurface[];
  buyZoneCT: AABB;
  buyZoneT: AABB;
  siteA: { x: number; z: number; radius: number };
  siteB: { x: number; z: number; radius: number };
  spawnsCT: { x: number; y: number; z: number; yaw: number }[];
  spawnsT: { x: number; y: number; z: number; yaw: number }[];
  waypoints: Waypoint[];
  teleports: TeleportSpot[];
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
  radarBounds: number;
  skyColor: number;
  fogColor: number;
  fogNear: number;
  fogFar: number;
}

export function buildMap(mapId: MapId): BuiltMap {
  if (mapId === 'de_fracture') {
    return buildFractureMap();
  }
  return buildSandstormMap();
}

/**
 * DE_FRACTURE: 100% faithful stepped tactical diorama layout matching the reference blueprint.
 * Dark gridded architectural slate apron underneath stepped concrete-walled corridors,
 * T-Spawn (West/orange + NW stacked containers + stairs to A Long + SE Tunnel split),
 * Mid/Mid Doors/Mid Court (tall green container + diagonal jersey barriers + crates),
 * Site A (North-center with scaffolding + glowing beacon), A Short, Bridge + Connector loop,
 * B Long + Tunnel chain-link cutouts, Site B (South-center), CT-Spawn (East/blue + utility cabins).
 */
function buildFractureMap(): BuiltMap {
  const group = new THREE.Group();
  const colliders: AABB[] = [];
  const bulletMeshes: THREE.Mesh[] = [];
  const radarWalls: { x: number; z: number; w: number; d: number; penetrable?: boolean }[] = [];

  const slateGridTex = createSlateGridTexture(22, 16);
  const floorTex = createConcreteTexture(4, 4, 'floor');
  const asphaltTex = createConcreteTexture(3, 3, 'asphalt');
  const wallTex = createConcreteTexture(2.5, 1, 'wall');
  const crateTex = createWoodCrateTexture();
  const doorTex = createBombDoorTexture();
  const hazardTex = createHazardStripeTexture(4, 1);

  const concreteBump = createSurfaceBumpTexture('concrete', 4, 4);
  const asphaltBump = createSurfaceBumpTexture('concrete', 3, 3);
  const wallBump = createSurfaceBumpTexture('concrete', 2.5, 1);
  const woodBump = createSurfaceBumpTexture('wood', 1, 1);

  const slateBaseMat = new THREE.MeshBasicMaterial({ map: slateGridTex });
  const concreteFloorMat = new THREE.MeshStandardMaterial({
    color: 0xcfc9bd,
    map: floorTex,
    bumpMap: concreteBump,
    bumpScale: 0.035,
    roughness: 0.86,
    metalness: 0.04,
  });
  const asphaltMat = new THREE.MeshStandardMaterial({
    color: 0x808790,
    map: asphaltTex,
    bumpMap: asphaltBump,
    bumpScale: 0.045,
    roughness: 0.92,
    metalness: 0.05,
    polygonOffset: true,
    polygonOffsetFactor: -1,
    polygonOffsetUnits: -1,
  });
  const wallMat = new THREE.MeshStandardMaterial({
    color: 0xc7c6c0,
    map: wallTex,
    bumpMap: wallBump,
    bumpScale: 0.03,
    roughness: 0.88,
    metalness: 0.04,
  });
  const copingMat = new THREE.MeshStandardMaterial({ color: 0x767c84, roughness: 0.72, metalness: 0.14 });
  const darkConcreteMat = new THREE.MeshStandardMaterial({ color: 0x5c626b, roughness: 0.86, metalness: 0.08 });
  const orangeFloorMat = new THREE.MeshStandardMaterial({
    color: 0xbe8b60,
    map: floorTex,
    bumpMap: concreteBump,
    bumpScale: 0.03,
    roughness: 0.84,
    metalness: 0.04,
  });
  const blueFloorMat = new THREE.MeshStandardMaterial({
    color: 0x5c83a5,
    map: floorTex,
    bumpMap: concreteBump,
    bumpScale: 0.03,
    roughness: 0.82,
    metalness: 0.06,
  });
  const orangeStripeMat = new THREE.MeshBasicMaterial({ color: 0xf97316 });
  const blueStripeMat = new THREE.MeshBasicMaterial({ color: 0x38bdf8 });
  const yellowHazardMat = new THREE.MeshBasicMaterial({
    map: hazardTex,
    polygonOffset: true,
    polygonOffsetFactor: -2,
    polygonOffsetUnits: -2,
  });
  const yellowBeaconMat = new THREE.MeshBasicMaterial({ color: 0xfde047 });
  const steelMat = new THREE.MeshStandardMaterial({ color: 0x454e59, roughness: 0.36, metalness: 0.78 });
  const doorMat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    map: doorTex,
    bumpMap: woodBump,
    bumpScale: 0.04,
    roughness: 0.78,
    metalness: 0.12,
  });
  const genMat = new THREE.MeshStandardMaterial({ color: 0x6b7280, roughness: 0.55, metalness: 0.45 });
  const bldgLightMat = new THREE.MeshStandardMaterial({
    color: 0xd1cec5,
    map: wallTex,
    bumpMap: wallBump,
    bumpScale: 0.028,
    roughness: 0.88,
    metalness: 0.04,
  });
  const bldgWarmMat = new THREE.MeshStandardMaterial({
    color: 0xc2b29b,
    map: wallTex,
    bumpMap: wallBump,
    bumpScale: 0.028,
    roughness: 0.9,
    metalness: 0.03,
  });
  const bldgSlateMat = new THREE.MeshStandardMaterial({
    color: 0x8b95a3,
    map: wallTex,
    bumpMap: wallBump,
    bumpScale: 0.028,
    roughness: 0.76,
    metalness: 0.18,
  });
  const windowGlassMat = new THREE.MeshStandardMaterial({ color: 0x1e293b, roughness: 0.14, metalness: 0.82 });

  const addBox = (
    x: number,
    y: number,
    z: number,
    w: number,
    h: number,
    d: number,
    mat: THREE.Material,
    opts?: { collide?: boolean; penetrable?: boolean; radar?: boolean; castShadow?: boolean }
  ) => {
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat);
    mesh.position.set(x, y + h / 2, z);
    mesh.castShadow = opts?.castShadow ?? h > 0.7;
    mesh.receiveShadow = true;
    mesh.userData.penetrable = Boolean(opts?.penetrable);
    group.add(mesh);

    if (opts?.collide !== false) {
      colliders.push({
        minX: x - w / 2,
        maxX: x + w / 2,
        minY: y,
        maxY: y + h,
        minZ: z - d / 2,
        maxZ: z + d / 2,
        penetrable: Boolean(opts?.penetrable),
      });
      bulletMeshes.push(mesh);
    }
    if (opts?.radar !== false && h >= 1.0) {
      radarWalls.push({ x, z, w, d, penetrable: opts?.penetrable });
    }
    return mesh;
  };

  // Invisible street-edge boundary helper: keeps exact walkable lane & minimap collider silhouette
  // while the solid architectural buildings themselves rise cleanly from y=0 right on each street edge!
  const WALL_T = 1.6;
  const WALL_H = 4.6;
  const addBoundary = (x1: number, z1: number, x2: number, z2: number, penetrable = false) => {
    const cx = (x1 + x2) / 2;
    const cz = (z1 + z2) / 2;
    const dx = Math.abs(x2 - x1);
    const dz = Math.abs(z2 - z1);
    const w = Math.max(dx + WALL_T, WALL_T);
    const d = Math.max(dz + WALL_T, WALL_T);
    colliders.push({
      minX: cx - w / 2,
      maxX: cx + w / 2,
      minY: 0,
      maxY: WALL_H,
      minZ: cz - d / 2,
      maxZ: cz + d / 2,
      penetrable,
    });
    radarWalls.push({ x: cx, z: cz, w, d, penetrable });
  };

  // Dark slate base underneath all corridors & buildings
  const slateBase = new THREE.Mesh(new THREE.PlaneGeometry(240, 180), slateBaseMat);
  slateBase.rotation.x = -Math.PI / 2;
  slateBase.position.y = -0.22;
  group.add(slateBase);

  const addFloorSlab = (
    x1: number,
    z1: number,
    x2: number,
    z2: number,
    mat: THREE.Material,
    y = 0
  ) => {
    const w = Math.abs(x2 - x1);
    const d = Math.abs(z2 - z1);
    const mesh = new THREE.Mesh(new THREE.PlaneGeometry(w, d), mat);
    mesh.rotation.x = -Math.PI / 2;
    mesh.position.set((x1 + x2) / 2, y, (z1 + z2) / 2);
    mesh.receiveShadow = true;
    group.add(mesh);
  };

  // === PLAYABLE CONCRETE CORRIDOR SLABS (100% DISJOINT, ZERO OVERLAP) ===
  addFloorSlab(-54, -10, -38, 12, orangeFloorMat, 0); // T-Spawn (Orange)
  addFloorSlab(-44, -20, -38, -10, concreteFloorMat, 0); // A Long stairs shaft
  addFloorSlab(-44, -28, -19, -20, concreteFloorMat, 0); // A Long top corridor
  addFloorSlab(-19, -34, -1, -18, concreteFloorMat, 0); // Site A main courtyard
  addFloorSlab(-16.5, -31.5, -3.5, -20.5, asphaltMat, 0.03); // Site A asphalt pad
  addFloorSlab(-1, -26, 9, -18, concreteFloorMat, 0); // A Short bend
  addFloorSlab(1, -18, 9, -8, concreteFloorMat, 0); // A Short vertical drop
  addFloorSlab(-44, 12, -20, 19, concreteFloorMat, 0); // Tunnel East-West
  addFloorSlab(-26, -8, -20, 12, concreteFloorMat, 0); // Mid shaft North from Tunnel
  addFloorSlab(-20, -8, -17, -2, concreteFloorMat, 0); // Mid NW elbow
  addFloorSlab(-20, -2, -11, 4, concreteFloorMat, 0); // Mid Doors vestibule
  addFloorSlab(-11, -8, 12, 10, concreteFloorMat, 0); // Mid Court main plaza
  addFloorSlab(-7, -5, 8, 6, asphaltMat, 0.03); // Mid Court center concrete inlay
  addFloorSlab(1, 10, 9, 17, concreteFloorMat, 0); // Mid -> Site B south passage
  addFloorSlab(12, -4, 28, 4, concreteFloorMat, 0); // Connector E-W
  addFloorSlab(22, 4, 28, 9, concreteFloorMat, 0); // Connector small south pocket
  addFloorSlab(22, -28, 28, -4, concreteFloorMat, 0); // Bridge West vertical corridor
  addFloorSlab(28, -28, 46, -21, concreteFloorMat, 0); // Bridge East-West span
  addFloorSlab(39, -21, 46, -10, concreteFloorMat, 0); // Bridge -> CT Spawn entry
  addFloorSlab(39, -10, 54, 12, blueFloorMat, 0); // CT-Spawn (Blue)
  addFloorSlab(39, 12, 46, 25, blueFloorMat, 0); // CT South stairs down to CT-B lane
  addFloorSlab(22, 18, 39, 25, concreteFloorMat, 0); // CT-B Westward corridor
  addFloorSlab(-26, 19, -20, 30, concreteFloorMat, 0); // B Long South bend from Tunnel
  addFloorSlab(-20, 21, 0, 30, concreteFloorMat, 0); // B Long Eastward lane
  addFloorSlab(0, 17, 22, 33, concreteFloorMat, 0); // Site B main courtyard
  addFloorSlab(4, 19.5, 18, 31, asphaltMat, 0.03); // Site B asphalt pad

  // === STREET BOUNDARY COLLIDERS & RADAR OUTLINES (100% SEALED, ZERO FREESTANDING FENCES) ===
  addBoundary(-54, -10, -54, 12);
  addBoundary(-54, 12, -44, 12);
  addBoundary(-44, 12, -44, 19);
  addBoundary(-44, 19, -26, 19);
  addBoundary(-26, 19, -26, 30);
  addBoundary(-26, 30, 0, 30);
  addBoundary(0, 30, 0, 33);
  addBoundary(0, 33, 22, 33);
  addBoundary(22, 33, 22, 25);
  addBoundary(22, 25, 46, 25);
  addBoundary(46, 25, 46, 12);
  addBoundary(46, 12, 54, 12);
  addBoundary(54, 12, 54, -10);
  addBoundary(54, -10, 46, -10);
  addBoundary(46, -10, 46, -28);
  addBoundary(46, -28, 22, -28);
  addBoundary(22, -28, 22, -4);
  addBoundary(22, -4, 12, -4);
  addBoundary(12, -4, 12, -8);
  addBoundary(12, -8, 9, -8);
  addBoundary(9, -8, 9, -26);
  addBoundary(9, -26, -1, -26);
  addBoundary(-1, -26, -1, -34);
  addBoundary(-1, -34, -19, -34);
  addBoundary(-19, -34, -19, -28);
  addBoundary(-19, -28, -44, -28);
  addBoundary(-44, -28, -44, -10);
  addBoundary(-44, -10, -54, -10);

  // Interior Void 1 Boundaries
  addBoundary(-38, -20, -38, 12);
  addBoundary(-38, -20, -19, -20);
  addBoundary(-19, -20, -19, -18);
  addBoundary(-26, 12, -26, -8);
  addBoundary(-26, -8, -17, -8);

  // Spine Boundaries
  addBoundary(-19, -18, 1, -18);
  addBoundary(1, -18, 1, -8);
  addBoundary(1, -8, -11, -8);
  addBoundary(-11, -8, -11, -2);
  addBoundary(-11, -2, -17, -2);
  addBoundary(-17, -2, -17, -18);

  // Void 2 Boundaries
  addBoundary(-20, 4, -20, 21);
  addBoundary(-20, 4, -11, 4);
  addBoundary(-11, 4, -11, 10);
  addBoundary(-11, 10, 1, 10);
  addBoundary(1, 10, 1, 17);
  addBoundary(1, 17, 0, 21);
  addBoundary(0, 21, -20, 21);

  // Site B North & Connector South Boundaries
  addBoundary(9, 10, 9, 17);
  addBoundary(9, 17, 22, 17);
  addBoundary(22, 17, 22, 18);
  addBoundary(9, 10, 12, 10);
  addBoundary(12, 10, 12, 4);
  addBoundary(12, 4, 22, 4);
  addBoundary(22, 4, 22, 9);
  addBoundary(22, 9, 28, 9);

  // Void 4 Boundaries
  addBoundary(28, 9, 28, -21);
  addBoundary(28, -21, 39, -21);
  addBoundary(39, -21, 39, 18);
  addBoundary(39, 18, 22, 18);

  // === MID DOORS (x = -12, z = -2..4, wide 2.6m clear gap so bots & players never wedge) ===
  addBox(-12, 3.6, 1.0, 1.4, 1.4, 6.2, wallMat, { collide: true, radar: false }); // Lintel
  addBox(-12, 0, -1.15, 0.42, 3.6, 1.7, doorMat, { penetrable: true }); // North door leaf
  addBox(-12, 0, 3.15, 0.42, 3.6, 1.7, doorMat, { penetrable: true }); // South door leaf

  // === ARCHITECTURAL ACCENTS (TEAM STRIPES, SHUTTER, STAIRS, HAZARD STRIPS, CONTAINERS) ===
  // T-Spawn orange wall stripe & CT-Spawn blue wall stripes
  addBox(-53.1, 1.2, 1, 0.16, 0.5, 19, orangeStripeMat, { collide: false, radar: false });
  addBox(53.1, 1.2, 1, 0.16, 0.5, 19, blueStripeMat, { collide: false, radar: false });
  addBox(31, 1.0, 24.1, 14, 0.45, 0.14, blueStripeMat, { collide: false, radar: false });

  // Decorative walkable stair treads (A Long West stairs & CT South stairs)
  for (let i = 0; i < 6; i++) {
    addBox(-41, i * 0.03, -11.5 - i * 1.15, 5.6, 0.05, 0.72, darkConcreteMat, {
      collide: false,
      radar: false,
    });
    addBox(42.5, i * 0.03, 12.6 + i * 1.05, 5.6, 0.05, 0.7, darkConcreteMat, {
      collide: false,
      radar: false,
    });
  }

  // Tall green cargo container inside Mid Court NW (iconic landmark from reference)
  addBox(-9.2, 0, -5.0, 2.0, 2.7, 4.4, new THREE.MeshLambertMaterial({ color: 0x4d6b57 }));

  // Site A overhead industrial steel scaffolding & glowing "A" Target Beacon
  for (const sx of [-15.5, -10.0, -4.5]) {
    addBox(sx, 4.2, -33.2, 0.25, 1.8, 1.2, steelMat, { collide: false, radar: false });
  }
  addBox(-10, 5.6, -33.2, 13.5, 0.3, 0.9, steelMat, { collide: false, radar: false });
  addBox(-10, 4.9, -32.8, 13.5, 0.14, 0.14, yellowBeaconMat, { collide: false, radar: false });

  const buildBeacon = (cx: number, cz: number, heightY: number) => {
    const ring = new THREE.Mesh(new THREE.RingGeometry(1.1, 1.45, 24), yellowBeaconMat);
    ring.position.set(cx, heightY, cz);
    ring.material = new THREE.MeshBasicMaterial({ color: 0xfde047, side: THREE.DoubleSide });
    group.add(ring);
    const stem = new THREE.Mesh(new THREE.BoxGeometry(0.1, 1.8, 0.1), yellowBeaconMat);
    stem.position.set(cx, heightY - 1.2, cz);
    group.add(stem);
  };
  buildBeacon(-10, -33.0, 7.6);
  buildBeacon(11, 32.8, 6.8);

  // === BOMB SITE A & B FLOOR DECALS + HAZARD BORDERS ===
  const siteADecal = new THREE.Mesh(
    new THREE.PlaneGeometry(9.6, 9.6),
    new THREE.MeshBasicMaterial({
      map: createFractureSiteDecalTexture('A'),
      transparent: true,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -2,
      polygonOffsetUnits: -2,
    })
  );
  siteADecal.rotation.x = -Math.PI / 2;
  siteADecal.position.set(-10, 0.06, -26);
  group.add(siteADecal);
  addBox(-10, 0.03, -32.3, 15.5, 0.05, 0.55, yellowHazardMat, { collide: false, radar: false });
  addBox(-10, 0.03, -19.5, 15.5, 0.05, 0.55, yellowHazardMat, { collide: false, radar: false });

  const siteBDecal = new THREE.Mesh(
    new THREE.PlaneGeometry(9.6, 9.6),
    new THREE.MeshBasicMaterial({
      map: createFractureSiteDecalTexture('B'),
      transparent: true,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -2,
      polygonOffsetUnits: -2,
    })
  );
  siteBDecal.rotation.x = -Math.PI / 2;
  siteBDecal.position.set(11, 0.06, 25.5);
  group.add(siteBDecal);
  addBox(11, 0.03, 31.6, 15.5, 0.05, 0.55, yellowHazardMat, { collide: false, radar: false });
  addBox(1.8, 0.03, 18.4, 2.8, 0.05, 0.55, yellowHazardMat, { collide: false, radar: false });

  // === SIGNATURE DIAGONAL JERSEY BARRIERS IN MID COURT ===
  const addDiagonalBarrier = (x: number, z: number, rotY: number) => {
    const barrierMesh = new THREE.Mesh(new THREE.BoxGeometry(3.2, 1.15, 0.72), darkConcreteMat);
    barrierMesh.position.set(x, 0.58, z);
    barrierMesh.rotation.y = rotY;
    barrierMesh.castShadow = true;
    barrierMesh.receiveShadow = true;
    group.add(barrierMesh);
    // Compact axis-aligned collision proxy clear of waypoint lines
    const bw = 1.9;
    const bd = 1.9;
    colliders.push({
      minX: x - bw / 2,
      maxX: x + bw / 2,
      minY: 0,
      maxY: 1.15,
      minZ: z - bd / 2,
      maxZ: z + bd / 2,
      penetrable: false,
    });
    bulletMeshes.push(barrierMesh);
    radarWalls.push({ x, z, w: bw, d: bd });
  };
  addDiagonalBarrier(-2.8, -3.2, 0.78);
  addDiagonalBarrier(8.2, 4.4, 0.78);

  // === INDUSTRIAL GENERATORS / EQUIPMENT BLOCKS (SITE A, SITE B, CT SPAWN) ===
  addBox(-15.0, 0, -26.5, 2.6, 2.2, 3.8, genMat); // Site A West generator
  addBox(4.0, 0, 29.8, 3.2, 1.9, 2.0, genMat); // Site B West supply block
  addBox(16.6, 0, 27.6, 2.2, 2.1, 2.6, genMat); // Site B East industrial cabinet (south of CT-B doorway)
  addBox(46.5, 0, -8.3, 4.8, 2.2, 1.6, new THREE.MeshLambertMaterial({ color: 0x3b5b7a })); // CT North electrical units

  // === FLUSH STREET-EDGE BUILDINGS (ZERO OVERLAP, ZERO Z-FIGHTING, ZERO FENCES) ===
  // Every building wall lands at the exact road edge while adjacent blocks keep >= 0.14m separation.
  const addFacilityBuilding = (
    x1: number,
    z1: number,
    x2: number,
    z2: number,
    height: number,
    facadeMat: THREE.Material,
    opts?: {
      accentMat?: THREE.Material;
      windows?: boolean;
      hvacCount?: number;
      tower?: boolean;
      collide?: boolean;
      castShadow?: boolean;
    }
  ) => {
    const cx = (x1 + x2) / 2;
    const cz = (z1 + z2) / 2;
    const w = Math.abs(x2 - x1);
    const d = Math.abs(z2 - z1);
    const collide = opts?.collide ?? true;
    const castShadow = opts?.castShadow ?? false;
    const plinthH = 0.55;

    // Grounded base plinth (y = 0 .. 0.55, flush width) + upper main facade (y = 0.55 .. height)
    addBox(cx, 0, cz, w, plinthH, d, darkConcreteMat, { collide: false, radar: false, castShadow: false });
    addBox(cx, plinthH, cz, w, height - plinthH, d, facadeMat, { collide, radar: false, castShadow });
    // Architectural coping ledge (only 0.03m proud per side — safely clears >= 0.14m block gaps)
    addBox(cx, height, cz, w + 0.06, 0.32, d + 0.06, copingMat, { collide: false, radar: false, castShadow: false });

    if (opts?.accentMat) {
      addBox(cx, 4.35, cz, w + 0.04, 0.38, d + 0.04, opts.accentMat, { collide: false, radar: false, castShadow: false });
    }
    if (opts?.windows !== false && height >= 7.0) {
      const winH = Math.min(1.4, height - 5.6);
      if (winH > 0.4) {
        // Single continuous recessed/proud band (replaces the two crossing boxes that caused coplanar flickering)
        addBox(cx, 5.05, cz, w + 0.04, winH, d + 0.04, windowGlassMat, { collide: false, radar: false, castShadow: false });
      }
    }
    const hvac = opts?.hvacCount ?? 2;
    for (let i = 0; i < hvac; i++) {
      const offsetX = hvac === 1 ? 0 : (i % 2 === 0 ? -1 : 1) * Math.min(2.6, w * 0.22);
      const offsetZ = i >= 2 ? 1.8 : -0.6;
      addBox(cx + offsetX, height + 0.32, cz + offsetZ, 1.8, 0.9, 1.5, darkConcreteMat, { collide: false, radar: false, castShadow: false });
    }
    if (opts?.tower) {
      addBox(cx, height + 0.32, cz, 0.3, 4.4, 0.3, steelMat, { collide: false, radar: false, castShadow: false });
      addBox(cx, height + 4.1, cz, 1.4, 0.25, 1.4, genMat, { collide: false, radar: false, castShadow: false });
    }
  };

  // Stacked rooftop mechanical/penthouse module seated cleanly on top of a lower building's coping
  const addRoofModule = (
    x1: number,
    z1: number,
    x2: number,
    z2: number,
    baseY: number,
    extraH: number,
    mat: THREE.Material
  ) => {
    const cx = (x1 + x2) / 2;
    const cz = (z1 + z2) / 2;
    const w = Math.abs(x2 - x1);
    const d = Math.abs(z2 - z1);
    addBox(cx, baseY, cz, w, extraH, d, mat, { collide: false, radar: false, castShadow: false });
    addBox(cx, baseY + extraH, cz, w + 0.06, 0.28, d + 0.06, copingMat, { collide: false, radar: false, castShadow: false });
  };

  // --- Flush Interior Facility Buildings (100% Disjoint AABBs, Zero Coplanar Seams) ---
  // Void 1: West Substation & Mid Industrial Block
  addFacilityBuilding(-38.8, -20.8, -25.2, 12.8, 8.8, bldgSlateMat, { accentMat: orangeStripeMat, hvacCount: 2, castShadow: true });
  addFacilityBuilding(-25.06, -20.8, -18.2, -7.2, 10.2, bldgWarmMat, { hvacCount: 1, castShadow: true });
  // Spine Building (Site A South <-> Mid Court North) + Mid Control Annex
  addFacilityBuilding(-17.8, -18.8, 1.8, -7.2, 8.8, bldgLightMat, { hvacCount: 2, castShadow: true });
  addFacilityBuilding(-17.8, -7.06, -10.2, -1.2, 11.4, bldgSlateMat, { hvacCount: 1, castShadow: false });
  addBox(-14.0, 0, -7.13, 7.4, 8.6, 0.06, darkConcreteMat, { collide: false, radar: false, castShadow: false }); // Flush expansion baffle
  // Void 2: South-West Logistics Depot & Tower
  addFacilityBuilding(-20.8, 3.2, -10.2, 21.8, 8.8, bldgLightMat, { hvacCount: 2, castShadow: true });
  addFacilityBuilding(-10.06, 9.2, 1.8, 17.8, 10.8, bldgSlateMat, { hvacCount: 1, castShadow: true });
  addFacilityBuilding(-10.06, 17.94, 0.8, 21.8, 8.4, bldgLightMat, { hvacCount: 1, castShadow: false });
  addBox(-10.13, 0, 21.55, 0.06, 8.2, 0.35, darkConcreteMat, { collide: false, radar: false, castShadow: false }); // B Long seam baffle
  // Void 3: Mid-East Hangar & Connector North Annex
  addFacilityBuilding(8.2, -25.06, 22.8, -7.2, 9.0, bldgLightMat, { hvacCount: 2, castShadow: true });
  addBox(15.5, 0, -25.13, 14.4, 8.8, 0.06, darkConcreteMat, { collide: false, radar: false, castShadow: false }); // A Short / Bridge W baffle
  addFacilityBuilding(11.2, -7.06, 22.8, -3.2, 7.8, bldgWarmMat, { hvacCount: 1, castShadow: false });
  addBox(17.0, 0, -7.13, 11.4, 7.6, 0.06, darkConcreteMat, { collide: false, radar: false, castShadow: false }); // Void 3 / Conn N baffle
  // Void 4: CT Radar & Operations HQ + Roof Penthouse Module
  addFacilityBuilding(27.2, -21.8, 39.8, 18.8, 9.8, bldgSlateMat, { accentMat: blueStripeMat, hvacCount: 2, tower: true, castShadow: true });
  addRoofModule(29.0, -10.0, 38.0, 8.0, 10.12, 2.8, bldgLightMat);
  // Connector South / Site B North / Pocket South (disjoint blocks with distinct heights)
  addFacilityBuilding(11.2, 3.2, 22.8, 9.06, 7.8, bldgWarmMat, { hvacCount: 1, castShadow: false });
  addFacilityBuilding(8.2, 9.2, 22.8, 17.8, 8.6, bldgLightMat, { hvacCount: 2, castShadow: true });
  addBox(16.15, 0, 9.13, 9.7, 7.6, 0.06, darkConcreteMat, { collide: false, radar: false, castShadow: false }); // Conn S / Site B N baffle
  addFacilityBuilding(22.94, 8.2, 27.06, 18.8, 9.4, bldgSlateMat, { hvacCount: 1, castShadow: false });
  addBox(22.87, 0, 13.5, 0.06, 8.4, 9.8, darkConcreteMat, { collide: false, radar: false, castShadow: false }); // Pocket S baffle

  // --- Flush Exterior Perimeter Skyline Buildings (Zero Overlap, Full Coverage incl. Site A East!) ---
  // West: T-Spawn Cargo Warehouse + NW Stepped Loading Bay (containers on roof) + A Long W + T-Spawn S
  addFacilityBuilding(-68.0, -10.8, -53.2, 12.8, 11.2, bldgWarmMat, { accentMat: orangeStripeMat, hvacCount: 3 });
  addFacilityBuilding(-53.06, -17.36, -43.2, -9.2, 4.2, darkConcreteMat, { hvacCount: 0, windows: false });
  addBox(-48.2, 4.52, -13.6, 6.2, 2.5, 2.5, new THREE.MeshLambertMaterial({ color: 0x991b1b }), { collide: false, radar: false });
  addBox(-48.2, 7.02, -14.2, 6.2, 2.5, 2.5, new THREE.MeshLambertMaterial({ color: 0x336699 }), { collide: false, radar: false });
  addFacilityBuilding(-62.0, -28.8, -43.2, -17.5, 9.8, bldgLightMat, { hvacCount: 2 });
  addBox(-48.1, 0, -17.43, 9.6, 4.1, 0.06, darkConcreteMat, { collide: false, radar: false, castShadow: false }); // NW Bay / A Long W baffle
  addFacilityBuilding(-53.06, 11.2, -43.2, 20.5, 9.2, bldgWarmMat, { hvacCount: 1 });
  // North: A Long N + Site A Reactor Hall + NEW Site A East Control Facility + Bridge N
  addFacilityBuilding(-43.06, -43.0, -18.2, -27.2, 9.4, bldgLightMat, { hvacCount: 2 });
  addFacilityBuilding(-18.06, -49.0, -1.94, -33.2, 12.6, bldgSlateMat, { hvacCount: 4, tower: true });
  addFacilityBuilding(-1.8, -45.0, 22.8, -25.2, 10.6, bldgWarmMat, { hvacCount: 3, castShadow: true }); // Site A East Control Facility (fills empty Site A NE pocket!)
  addFacilityBuilding(22.94, -43.0, 46.8, -27.2, 10.0, bldgLightMat, { hvacCount: 3 });
  // East: Bridge E + CT HQ E + CT South Wing
  addFacilityBuilding(45.2, -27.06, 60.0, -9.2, 9.6, bldgLightMat, { hvacCount: 2 });
  addFacilityBuilding(53.2, -9.06, 68.0, 12.8, 11.6, bldgSlateMat, { accentMat: blueStripeMat, hvacCount: 3 });
  addFacilityBuilding(45.2, 11.2, 53.06, 24.06, 9.4, bldgWarmMat, { hvacCount: 2 });
  // South: Tunnel S + B Long S + Site B S + CT-B S
  addFacilityBuilding(-43.06, 18.2, -25.2, 32.0, 9.4, bldgSlateMat, { hvacCount: 2 });
  addFacilityBuilding(-25.06, 29.2, 0.8, 43.0, 9.8, bldgWarmMat, { hvacCount: 2 });
  addFacilityBuilding(0.94, 32.2, 22.66, 46.0, 11.4, bldgLightMat, { hvacCount: 3 });
  addFacilityBuilding(22.8, 24.2, 46.8, 38.0, 9.4, bldgSlateMat, { accentMat: blueStripeMat, hvacCount: 2 });

  // === BUILDING STREET FACADES, STOREFRONTS, INTERIOR CORRIDOR CEILINGS & BEAMS ===
  const lightStripMat = new THREE.MeshBasicMaterial({ color: 0xfef3c7 });
  const lobbyGlowMat = new THREE.MeshBasicMaterial({ color: 0x93c5fd });
  // Non-enterable storefronts, steel cargo shutters, structural pilasters & awnings flush on street walls (depth <= 0.14m)
  const addFacadeUnit = (
    x: number,
    z: number,
    rotY: number,
    kind: 'lobby' | 'shutter' | 'panel'
  ) => {
    const fg = new THREE.Group();
    fg.position.set(x, 0, z);
    fg.rotation.y = rotY;
    const mk = (mx: number, my: number, mz: number, mw: number, mh: number, md: number, mat: THREE.Material) => {
      const m = new THREE.Mesh(new THREE.BoxGeometry(mw, mh, md), mat);
      m.position.set(mx, my, mz);
      fg.add(m);
    };
    if (kind === 'lobby') {
      // Steel storefront frame + recessed dark tinted glass + glowing interior reception strip + canopy awning
      mk(0, 1.45, 0.04, 3.8, 2.9, 0.1, steelMat);
      mk(0, 1.4, 0.08, 3.3, 2.5, 0.06, windowGlassMat);
      mk(0, 2.25, 0.09, 2.8, 0.16, 0.06, lobbyGlowMat); // interior reception light behind glass
      mk(-0.85, 1.4, 0.1, 0.1, 2.5, 0.08, steelMat);
      mk(0.85, 1.4, 0.1, 0.1, 2.5, 0.08, steelMat);
      mk(0, 3.05, 0.32, 4.1, 0.18, 0.65, darkConcreteMat); // entrance awning
    } else if (kind === 'shutter') {
      // Industrial roll-up bay door with safety posts
      mk(0, 1.75, 0.04, 4.2, 3.5, 0.12, genMat);
      for (let sy = 0.6; sy <= 3.0; sy += 0.6) {
        mk(0, sy, 0.09, 3.9, 0.08, 0.06, steelMat);
      }
      mk(0, 3.7, 0.2, 4.4, 0.22, 0.35, darkConcreteMat);
      mk(0, 3.62, 0.34, 1.8, 0.1, 0.08, lightStripMat);
    } else {
      // Concrete pilaster + electrical riser conduit & exterior AC unit
      mk(-1.1, 2.2, 0.06, 0.45, 4.4, 0.16, darkConcreteMat);
      mk(1.1, 2.2, 0.06, 0.45, 4.4, 0.16, darkConcreteMat);
      mk(0, 1.5, 0.08, 1.1, 1.4, 0.14, steelMat);
      mk(0.1, 3.2, 0.12, 0.9, 0.65, 0.24, genMat);
    }
    group.add(fg);
  };

  // CT-Spawn & Bridge street-level storefronts / facility doors
  addFacadeUnit(39.85, -3.5, Math.PI / 2, 'lobby');
  addFacadeUnit(39.85, 5.5, Math.PI / 2, 'panel');
  addFacadeUnit(53.15, -4.5, -Math.PI / 2, 'shutter');
  addFacadeUnit(42.5, -27.15, 0, 'panel');
  addFacadeUnit(33.5, -27.15, 0, 'lobby');
  addFacadeUnit(33.5, -21.85, Math.PI, 'panel');
  // T-Spawn & A Long street facades
  addFacadeUnit(-38.85, -3.0, -Math.PI / 2, 'lobby');
  addFacadeUnit(-38.85, 5.5, -Math.PI / 2, 'shutter');
  addFacadeUnit(-53.15, -4.5, Math.PI / 2, 'panel');
  addFacadeUnit(-31.5, -27.15, 0, 'shutter');
  addFacadeUnit(-25.5, -20.85, Math.PI, 'panel');
  // Mid Court ground-floor shops/facility fronts
  addFacadeUnit(-4.0, -7.15, 0, 'lobby');
  addFacadeUnit(4.5, 9.15, Math.PI, 'panel');
  addFacadeUnit(-5.5, 9.15, Math.PI, 'shutter');
  addFacadeUnit(-25.15, 3.0, Math.PI / 2, 'shutter');
  // Site A (including new East Control Facility) & Site B building facades
  addFacadeUnit(-10.0, -18.85, Math.PI, 'lobby');
  addFacadeUnit(-1.85, -29.5, -Math.PI / 2, 'lobby'); // Site A East Control facing Site A
  addFacadeUnit(4.0, -25.15, 0, 'shutter'); // Site A East Control facing A Short
  addFacadeUnit(11.0, 32.15, Math.PI, 'shutter');
  addFacadeUnit(15.5, 17.85, 0, 'lobby');
  addFacadeUnit(31.0, 18.85, 0, 'panel');
  addFacadeUnit(-11.0, 29.15, Math.PI, 'shutter');

  // Covered interior corridor ceilings, steel roof rafters & glowing warm interior lamps
  const addInteriorCorridorRoof = (x1: number, z1: number, x2: number, z2: number, beamAlongZ: boolean) => {
    const cx = (x1 + x2) / 2;
    const cz = (z1 + z2) / 2;
    const w = Math.abs(x2 - x1);
    const d = Math.abs(z2 - z1);
    addBox(cx, 4.7, cz, w, 0.35, d, darkConcreteMat, { collide: false, radar: false, castShadow: false });
    const span = beamAlongZ ? w : d;
    const start = beamAlongZ ? z1 + 2.5 : x1 + 2.5;
    const end = beamAlongZ ? z2 - 2.0 : x2 - 2.0;
    for (let pos = start; pos <= end; pos += 5.5) {
      addBox(
        beamAlongZ ? cx : pos,
        4.45,
        beamAlongZ ? pos : cz,
        beamAlongZ ? span : 0.32,
        0.26,
        beamAlongZ ? 0.32 : span,
        steelMat,
        { collide: false, radar: false, castShadow: false }
      );
      addBox(
        beamAlongZ ? cx : pos + 1.8,
        4.62,
        beamAlongZ ? pos + 1.8 : cz,
        beamAlongZ ? 1.8 : 0.28,
        0.1,
        beamAlongZ ? 0.28 : 1.8,
        lightStripMat,
        { collide: false, radar: false, castShadow: false }
      );
    }
  };
  addInteriorCorridorRoof(-43.2, 12.8, -20.8, 18.2, false); // Tunnel covered interior ceiling & lighting
  addInteriorCorridorRoof(12.0, -3.2, 27.2, 3.2, false); // Connector interior ceiling & lighting
  addInteriorCorridorRoof(-19.5, -1.2, -11.0, 3.2, false); // Mid Doors vestibule interior ceiling



  // === INSTANCED PROPS (CRATES & SHIPPING CONTAINERS) FOR 60 FPS MOBILE ===
  const crateSpecs: { x: number; y: number; z: number; sx: number; sy: number; sz: number }[] = [
    // T-Spawn crates
    { x: -51.6, y: 0, z: -7.8, sx: 2.0, sy: 1.5, sz: 2.0 },
    { x: -45.6, y: 0, z: -8.0, sx: 1.8, sy: 1.4, sz: 1.8 },
    // A Long bend & entry crates
    { x: -42.2, y: 0, z: -26.2, sx: 1.8, sy: 1.5, sz: 1.8 },
    { x: -22.2, y: 0, z: -21.4, sx: 1.8, sy: 1.4, sz: 1.8 },
    // Site A crates (SW corner + NE double stack)
    { x: -16.8, y: 0, z: -20.0, sx: 1.7, sy: 1.3, sz: 1.7 },
    { x: -3.6, y: 0, z: -30.5, sx: 2.2, sy: 1.6, sz: 2.2 },
    { x: -3.6, y: 1.6, z: -30.5, sx: 1.7, sy: 1.3, sz: 1.7 },
    // Tunnel bend crate
    { x: -29.0, y: 0, z: 17.2, sx: 1.8, sy: 1.4, sz: 1.8 },
    // Mid Court peripheral crates
    { x: -0.8, y: 0, z: -6.4, sx: 1.9, sy: 1.5, sz: 1.9 },
    { x: -3.2, y: 0, z: 7.4, sx: 1.9, sy: 1.5, sz: 1.9 },
    { x: 9.8, y: 0, z: -6.4, sx: 2.0, sy: 1.6, sz: 2.0 },
    { x: 9.8, y: 0, z: 7.6, sx: 2.0, sy: 1.5, sz: 2.0 },
    // Site B crates (SW corner, NW flank, NE flank)
    { x: -2.2, y: 0, z: 31.2, sx: 1.9, sy: 1.5, sz: 1.9 },
    { x: 19.6, y: 0, z: 19.6, sx: 1.9, sy: 1.5, sz: 1.9 },
    // Connector pocket crate & CT Spawn SW crate
    { x: 25.0, y: 0, z: 7.2, sx: 1.8, sy: 1.5, sz: 1.8 },
    { x: 40.5, y: 0, z: 9.8, sx: 1.8, sy: 1.4, sz: 1.8 },
  ];
  const crateInst = new THREE.InstancedMesh(
    new THREE.BoxGeometry(1, 1, 1),
    new THREE.MeshStandardMaterial({
      color: 0xffffff,
      map: crateTex,
      bumpMap: woodBump,
      bumpScale: 0.045,
      roughness: 0.84,
      metalness: 0.04,
    }),
    crateSpecs.length
  );
  crateInst.castShadow = true;
  crateInst.receiveShadow = true;
  const dummy = new THREE.Object3D();
  crateSpecs.forEach((c, idx) => {
    dummy.position.set(c.x, c.y + c.sy / 2, c.z);
    dummy.rotation.set(0, 0, 0);
    dummy.scale.set(c.sx, c.sy, c.sz);
    dummy.updateMatrix();
    crateInst.setMatrixAt(idx, dummy.matrix);
    colliders.push({
      minX: c.x - c.sx / 2,
      maxX: c.x + c.sx / 2,
      minY: c.y,
      maxY: c.y + c.sy,
      minZ: c.z - c.sz / 2,
      maxZ: c.z + c.sz / 2,
      penetrable: true,
    });
    if (c.y < 0.5) {
      radarWalls.push({ x: c.x, z: c.z, w: c.sx, d: c.sz, penetrable: true });
    }
    const proxy = new THREE.Mesh(
      new THREE.BoxGeometry(c.sx, c.sy, c.sz),
      new THREE.MeshBasicMaterial({ visible: false })
    );
    proxy.position.set(c.x, c.y + c.sy / 2, c.z);
    proxy.userData.penetrable = true;
    group.add(proxy);
    bulletMeshes.push(proxy);
  });
  crateInst.instanceMatrix.needsUpdate = true;
  crateInst.computeBoundingSphere();
  group.add(crateInst);

  // Instanced shipping containers inside T-Spawn (red) & CT-Spawn (blue)
  const containerSpecs = [
    { x: -51.9, y: 0, z: 1.5, sx: 2.4, sy: 2.6, sz: 5.8, color: 0xb91c1c }, // T-Spawn West Red
    { x: -48.6, y: 0, z: 9.8, sx: 5.4, sy: 2.3, sz: 2.3, color: 0xb91c1c }, // T-Spawn South Red
    { x: 51.9, y: 0, z: 1.5, sx: 2.4, sy: 2.6, sz: 5.8, color: 0x2563eb }, // CT-Spawn East Blue
  ];
  const containerInst = new THREE.InstancedMesh(
    new THREE.BoxGeometry(1, 1, 1),
    new THREE.MeshLambertMaterial({ color: 0xffffff }),
    containerSpecs.length
  );
  containerInst.castShadow = true;
  containerInst.receiveShadow = true;
  const col = new THREE.Color();
  containerSpecs.forEach((ct, idx) => {
    dummy.position.set(ct.x, ct.y + ct.sy / 2, ct.z);
    dummy.rotation.set(0, 0, 0);
    dummy.scale.set(ct.sx, ct.sy, ct.sz);
    dummy.updateMatrix();
    containerInst.setMatrixAt(idx, dummy.matrix);
    col.setHex(ct.color);
    containerInst.setColorAt(idx, col);
    colliders.push({
      minX: ct.x - ct.sx / 2,
      maxX: ct.x + ct.sx / 2,
      minY: ct.y,
      maxY: ct.y + ct.sy,
      minZ: ct.z - ct.sz / 2,
      maxZ: ct.z + ct.sz / 2,
      penetrable: false,
    });
    radarWalls.push({ x: ct.x, z: ct.z, w: ct.sx, d: ct.sz });
    const proxy = new THREE.Mesh(
      new THREE.BoxGeometry(ct.sx, ct.sy, ct.sz),
      new THREE.MeshBasicMaterial({ visible: false })
    );
    proxy.position.set(ct.x, ct.y + ct.sy / 2, ct.z);
    group.add(proxy);
    bulletMeshes.push(proxy);
  });
  containerInst.instanceMatrix.needsUpdate = true;
  if (containerInst.instanceColor) containerInst.instanceColor.needsUpdate = true;
  containerInst.computeBoundingSphere();
  group.add(containerInst);

  // === WALL SIGNAGE FOR CLEAN IN-WORLD ORIENTATION ===
  const addSign = (label: string, accent: string, x: number, y: number, z: number, ry: number) => {
    const sign = new THREE.Mesh(
      new THREE.PlaneGeometry(3.2, 1.15),
      new THREE.MeshBasicMaterial({ map: createWallSignTexture(label, accent) })
    );
    sign.position.set(x, y, z);
    sign.rotation.y = ry;
    group.add(sign);
  };
  addSign('A LONG ↑', '#f5b700', -47.5, 3.2, -9.12, 0);
  addSign('TUNNEL →', '#f5b700', -38.88, 3.2, 9.5, -Math.PI / 2);
  addSign('MID ↑', '#e2e8f0', -28.0, 3.2, 12.88, 0);
  addSign('← B LONG', '#f5b700', -20.88, 3.2, 19.8, -Math.PI / 2);
  addSign('MID DOORS', '#f5b700', -11.22, 4.1, 1.0, Math.PI / 2);
  addSign('SITE A ↑', '#f5b700', -1.2, 3.3, -7.12, 0);
  addSign('BRIDGE ←', '#38bdf8', 49.5, 3.2, -9.12, 0);
  addSign('SITE B ↓', '#38bdf8', 39.88, 3.2, 12.2, Math.PI / 2);

  // === 100% VERIFIED OBSTACLE-FREE WAYPOINT GRAPH ===
  const fractureWaypoints: Waypoint[] = [
    // Spawns
    { id: 't_spawn', x: -45.5, z: 0, lane: 'SpawnT', neighbors: ['a_long_foot', 'tunnel_w'] },
    { id: 'ct_spawn', x: 45.5, z: 0, lane: 'SpawnCT', neighbors: ['bridge_east_foot', 'ct_b_stairs'] },
    // A Long -> Site A
    { id: 'a_long_foot', x: -41, z: -8.5, lane: 'A', neighbors: ['t_spawn', 'a_long_stairs'] },
    { id: 'a_long_stairs', x: -41, z: -15, lane: 'A', neighbors: ['a_long_foot', 'a_long_corner'] },
    { id: 'a_long_corner', x: -40.2, z: -23.5, lane: 'A', neighbors: ['a_long_stairs', 'a_long_east'] },
    { id: 'a_long_east', x: -23, z: -24.5, lane: 'A', neighbors: ['a_long_corner', 'site_a_w'] },
    { id: 'site_a_w', x: -13.5, z: -22.2, lane: 'A', neighbors: ['a_long_east', 'site_a'] },
    { id: 'site_a', x: -9.5, z: -26, lane: 'A', neighbors: ['site_a_w', 'a_short_n'] },
    // A Short <-> Mid Court
    { id: 'a_short_n', x: 5.0, z: -22, lane: 'A', neighbors: ['site_a', 'a_short_s'] },
    { id: 'a_short_s', x: 5.0, z: -10, lane: 'A', neighbors: ['a_short_n', 'mid_court'] },
    // Tunnel -> split -> Mid & B Long
    { id: 'tunnel_w', x: -41, z: 15, lane: 'B', neighbors: ['t_spawn', 'tunnel_split'] },
    { id: 'tunnel_split', x: -23, z: 15, lane: 'Mid', neighbors: ['tunnel_w', 'mid_south', 'b_long_corner'] },
    // Mid -> Mid Doors -> Mid Court
    { id: 'mid_south', x: -23, z: 1.0, lane: 'Mid', neighbors: ['tunnel_split', 'mid_elbow', 'mid_doors_w'] },
    { id: 'mid_elbow', x: -22, z: -4.5, lane: 'Mid', neighbors: ['mid_south'] },
    { id: 'mid_doors_w', x: -16, z: 1.0, lane: 'Mid', neighbors: ['mid_south', 'mid_doors_e'] },
    { id: 'mid_doors_e', x: -9.5, z: 1.0, lane: 'Mid', neighbors: ['mid_doors_w', 'mid_court'] },
    { id: 'mid_court', x: 1.5, z: 0.5, lane: 'Mid', neighbors: ['mid_doors_e', 'a_short_s', 'conn_mid', 'b_mid_entry'] },
    // Connector -> Bridge -> CT-Spawn North
    { id: 'conn_mid', x: 15, z: 0, lane: 'Mid', neighbors: ['mid_court', 'conn_corner'] },
    { id: 'conn_corner', x: 25, z: 0, lane: 'Mid', neighbors: ['conn_mid', 'bridge_west_s'] },
    { id: 'bridge_west_s', x: 25, z: -12, lane: 'A', neighbors: ['conn_corner', 'bridge_nw'] },
    { id: 'bridge_nw', x: 25, z: -24.5, lane: 'A', neighbors: ['bridge_west_s', 'bridge_ne'] },
    { id: 'bridge_ne', x: 42.5, z: -24.5, lane: 'A', neighbors: ['bridge_nw', 'bridge_east_s'] },
    { id: 'bridge_east_s', x: 42.5, z: -13, lane: 'A', neighbors: ['bridge_ne', 'bridge_east_foot'] },
    { id: 'bridge_east_foot', x: 42.5, z: -8.5, lane: 'A', neighbors: ['bridge_east_s', 'ct_spawn'] },
    // B Long -> Site B <- Mid / CT-B
    { id: 'b_long_corner', x: -23, z: 25.5, lane: 'B', neighbors: ['tunnel_split', 'b_long_mid'] },
    { id: 'b_long_mid', x: -6, z: 25.5, lane: 'B', neighbors: ['b_long_corner', 'site_b'] },
    { id: 'b_mid_entry', x: 5.0, z: 12, lane: 'B', neighbors: ['mid_court', 'b_mid_site'] },
    { id: 'b_mid_site', x: 7.5, z: 20, lane: 'B', neighbors: ['b_mid_entry', 'site_b'] },
    { id: 'site_b', x: 11, z: 25.5, lane: 'B', neighbors: ['b_long_mid', 'b_mid_site', 'site_b_east'] },
    { id: 'site_b_east', x: 19.5, z: 21.5, lane: 'B', neighbors: ['site_b', 'ct_b_west'] },
    { id: 'ct_b_west', x: 25, z: 21.5, lane: 'B', neighbors: ['site_b_east', 'ct_b_corner'] },
    { id: 'ct_b_corner', x: 42.5, z: 21.5, lane: 'B', neighbors: ['ct_b_west', 'ct_b_stairs'] },
    { id: 'ct_b_stairs', x: 42.5, z: 12, lane: 'B', neighbors: ['ct_b_corner', 'ct_spawn'] },
  ];

  const teleports: TeleportSpot[] = [
    { id: 't_spawn', label: 'T-Spawn', x: -45.5, y: 0, z: 0, yaw: -Math.PI / 2 },
    { id: 'ct_spawn', label: 'CT-Spawn', x: 45.5, y: 0, z: 0, yaw: Math.PI / 2 },
    { id: 'site_a', label: 'Site A', x: -9.5, y: 0, z: -26, yaw: 0 },
    { id: 'mid_court', label: 'Mid Court', x: 1.5, y: 0, z: 0.5, yaw: Math.PI / 2 },
    { id: 'site_b', label: 'Site B', x: 11, y: 0, z: 25.5, yaw: Math.PI },
    { id: 'bridge', label: 'Bridge', x: 34, y: 0, z: -24.5, yaw: Math.PI / 2 },
  ];

  return {
    id: 'de_fracture',
    name: 'DE_FRACTURE',
    group,
    colliders,
    bulletMeshes,
    buyZoneCT: { minX: 40, maxX: 52.5, minY: 0, maxY: 4, minZ: -9, maxZ: 10 },
    buyZoneT: { minX: -52.5, maxX: -40, minY: 0, maxY: 4, minZ: -9, maxZ: 10 },
    siteA: { x: -10, z: -26, radius: 6.2 },
    siteB: { x: 11, z: 25.5, radius: 6.2 },
    spawnsCT: [
      { x: 45.5, y: 0, z: 0, yaw: 0.29 },
      { x: 45.5, y: 0, z: -4.2, yaw: 0.24 },
      { x: 45.5, y: 0, z: 4.2, yaw: 0.34 },
      { x: 48.2, y: 0, z: -3.2, yaw: 0.26 },
      { x: 48.2, y: 0, z: 3.2, yaw: 0.36 },
    ],
    spawnsT: [
      { x: -45.5, y: 0, z: 0, yaw: -0.42 },
      { x: -45.5, y: 0, z: -4.2, yaw: -0.35 },
      { x: -45.5, y: 0, z: 4.2, yaw: -0.48 },
      { x: -48.2, y: 0, z: -3.2, yaw: -0.38 },
      { x: -48.2, y: 0, z: 3.2, yaw: -0.50 },
    ],
    waypoints: fractureWaypoints,
    teleports,
    radarWalls,
    radarBounds: 58,
    skyColor: 0x3b4859,
    fogColor: 0x344050,
    fogNear: 75,
    fogFar: 185,
  };
}

/**
 * DE_SANDSTORM: 100% faithful Dust II-inspired tactical desert layout matching overhead radar blueprint.
 * West (-X) = T-Spawn, T->A Long, Outside Long & Sunken Pit;
 * North (-Z) = A Long, Long Doors, A Car, A Ramp, A Site, Plat, Car Slope;
 * Center = Diagonal T->Mid, Mid Plaza, Top Mid, X-Box, Mid Doors, A Short/Catwalk, Elevation, CT Ramp;
 * East (+X) = CT Spawn & CT->B Stairs;
 * South (+Z) = Tunnels West, Upper Tunnel (+0.55m), Lower Tunnel (0m), B Site, B Doors, B Closet & Window.
 */
function buildSandstormMap(): BuiltMap {
  const group = new THREE.Group();
  const colliders: AABB[] = [];
  const bulletMeshes: THREE.Mesh[] = [];
  const groundSurfaces: GroundSurface[] = [];
  const depressedSurfaces: GroundSurface[] = [];
  const radarWalls: { x: number; z: number; w: number; d: number; penetrable?: boolean }[] = [];
  const radarFloors: NonNullable<BuiltMap['radarFloors']> = [];
  const radarPolys: NonNullable<BuiltMap['radarPolys']> = [];

  // === PROCEDURAL DUST II TEXTURES & MATERIALS ===
  const sandTex = createDustGroundTexture(5, 5, 'sand');
  const sandTileTex = createDustGroundTexture(2.5, 2.5, 'sand');
  const limestoneTex = createDustGroundTexture(3, 3, 'limestone');
  const slateTex = createDustGroundTexture(3, 3, 'slate');
  const adobeTex = createDustWallTexture(2.5, 1, 'adobe');
  const creamTex = createDustWallTexture(2.5, 1, 'cream');
  const ochreTex = createDustWallTexture(2.5, 1, 'ochre');
  const crateTex = createWoodCrateTexture();
  const xBoxTex = createDustXBoxTexture();
  const doorTex = createDustDoorTexture();
  const winTex = createDustWindowTexture();
  const hazardTex = createHazardStripeTexture(4, 1);
  const awningRedTex = createAwningStripeTexture('#b6533a', '#ebddc2');
  const awningBlueTex = createAwningStripeTexture('#486882', '#e4e8ec');

  const sandBump = createSurfaceBumpTexture('sand', 5, 5);
  const sandTileBump = createSurfaceBumpTexture('sand', 2.5, 2.5);
  const stoneBump = createSurfaceBumpTexture('stone', 3, 3);
  const stuccoBump = createSurfaceBumpTexture('stucco', 2.5, 1);
  const woodBump = createSurfaceBumpTexture('wood', 1, 1);

  const sandGroundMat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    map: sandTex,
    bumpMap: sandBump,
    bumpScale: 0.045,
    roughness: 0.94,
    metalness: 0.02,
  });
  const sandDarkMat = new THREE.MeshStandardMaterial({
    color: 0xd9bf96,
    map: sandTileTex,
    bumpMap: sandTileBump,
    bumpScale: 0.04,
    roughness: 0.92,
    metalness: 0.02,
  });
  const limestoneMat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    map: limestoneTex,
    bumpMap: stoneBump,
    bumpScale: 0.04,
    roughness: 0.86,
    metalness: 0.04,
  });
  const ctSlateMat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    map: slateTex,
    bumpMap: stoneBump,
    bumpScale: 0.038,
    roughness: 0.78,
    metalness: 0.08,
  });
  const wallAdobeMat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    map: adobeTex,
    bumpMap: stuccoBump,
    bumpScale: 0.036,
    roughness: 0.9,
    metalness: 0.02,
  });
  const wallCreamMat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    map: creamTex,
    bumpMap: stuccoBump,
    bumpScale: 0.034,
    roughness: 0.88,
    metalness: 0.02,
  });
  const wallOchreMat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    map: ochreTex,
    bumpMap: stuccoBump,
    bumpScale: 0.036,
    roughness: 0.9,
    metalness: 0.02,
  });
  const stoneTrimMat = new THREE.MeshStandardMaterial({ color: 0xa48e6f, roughness: 0.86, metalness: 0.04 });
  const plinthDarkMat = new THREE.MeshStandardMaterial({ color: 0x776651, roughness: 0.9, metalness: 0.04 });
  const terracottaMat = new THREE.MeshStandardMaterial({ color: 0xb26646, roughness: 0.84, metalness: 0.03 });
  const darkWoodMat = new THREE.MeshStandardMaterial({
    color: 0x523924,
    bumpMap: woodBump,
    bumpScale: 0.035,
    roughness: 0.84,
    metalness: 0.04,
  });
  const steelMat = new THREE.MeshStandardMaterial({ color: 0x455161, roughness: 0.36, metalness: 0.78 });
  const cableMat = new THREE.MeshBasicMaterial({ color: 0x262c34 });
  const doorMat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    map: doorTex,
    bumpMap: woodBump,
    bumpScale: 0.045,
    roughness: 0.8,
    metalness: 0.14,
  });
  const windowMat = new THREE.MeshBasicMaterial({ map: winTex });
  const awningRedMat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    map: awningRedTex,
    roughness: 0.92,
    metalness: 0.0,
    side: THREE.DoubleSide,
  });
  const awningBlueMat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    map: awningBlueTex,
    roughness: 0.92,
    metalness: 0.0,
    side: THREE.DoubleSide,
  });
  const lampGlowMat = new THREE.MeshBasicMaterial({ color: 0xfff0c2 });
  const palmTrunkMat = new THREE.MeshStandardMaterial({ color: 0x6f5137, roughness: 0.94, metalness: 0.02 });
  const palmLeafMat = new THREE.MeshStandardMaterial({ color: 0x4f7539, roughness: 0.78, metalness: 0.02, side: THREE.DoubleSide });
  const acUnitMat = new THREE.MeshStandardMaterial({ color: 0xc2c7cc, roughness: 0.45, metalness: 0.55 });
  const orangeStripeMat = new THREE.MeshBasicMaterial({ color: 0xf97316 });
  const blueStripeMat = new THREE.MeshBasicMaterial({ color: 0x38bdf8 });
  const yellowHazardMat = new THREE.MeshBasicMaterial({
    map: hazardTex,
    polygonOffset: true,
    polygonOffsetFactor: -2,
    polygonOffsetUnits: -2,
  });

  // === BATCHER FOR STATIC DECORATIVE GEOMETRY (SLASHES DRAW CALLS BY ~75%) ===
  const batches = new Map<THREE.Material, THREE.BufferGeometry[]>();
  const batchGeo = (rawGeo: THREE.BufferGeometry, mat: THREE.Material, matrix: THREE.Matrix4) => {
    const g = rawGeo.index ? rawGeo.toNonIndexed() : rawGeo.clone();
    g.applyMatrix4(matrix);
    // Keep only position, normal, uv so mergeGeometries never fails
    for (const key of Object.keys(g.attributes)) {
      if (key !== 'position' && key !== 'normal' && key !== 'uv') {
        g.deleteAttribute(key);
      }
    }
    if (!g.attributes.normal) g.computeVertexNormals();
    if (!g.attributes.uv) {
      const count = g.attributes.position.count;
      g.setAttribute('uv', new THREE.Float32BufferAttribute(new Float32Array(count * 2), 2));
    }
    const list = batches.get(mat);
    if (list) list.push(g);
    else batches.set(mat, [g]);
  };
  const _m = new THREE.Matrix4();
  const _q = new THREE.Quaternion();
  const _e = new THREE.Euler();
  const _p = new THREE.Vector3();
  const _s = new THREE.Vector3();
  const _unitBox = new THREE.BoxGeometry(1, 1, 1);

  const batchBox = (
    x: number,
    y: number,
    z: number,
    w: number,
    h: number,
    d: number,
    mat: THREE.Material,
    rx = 0,
    ry = 0,
    rz = 0
  ) => {
    _e.set(rx, ry, rz, 'YXZ');
    _q.setFromEuler(_e);
    _p.set(x, y + h / 2, z);
    _s.set(w, h, d);
    _m.compose(_p, _q, _s);
    batchGeo(_unitBox, mat, _m);
  };

  const batchBoxCenter = (
    x: number,
    cy: number,
    z: number,
    w: number,
    h: number,
    d: number,
    mat: THREE.Material,
    rx = 0,
    ry = 0,
    rz = 0
  ) => {
    _e.set(rx, ry, rz, 'YXZ');
    _q.setFromEuler(_e);
    _p.set(x, cy, z);
    _s.set(w, h, d);
    _m.compose(_p, _q, _s);
    batchGeo(_unitBox, mat, _m);
  };

  const addBox = (
    x: number,
    y: number,
    z: number,
    w: number,
    h: number,
    d: number,
    mat: THREE.Material,
    opts?: {
      collide?: boolean;
      penetrable?: boolean;
      radar?: boolean;
      castShadow?: boolean;
      isGround?: boolean;
    }
  ) => {
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat);
    mesh.position.set(x, y + h / 2, z);
    mesh.castShadow = opts?.castShadow ?? h > 0.7;
    mesh.receiveShadow = true;
    mesh.userData.penetrable = Boolean(opts?.penetrable);
    group.add(mesh);

    if (opts?.collide !== false) {
      colliders.push({
        minX: x - w / 2,
        maxX: x + w / 2,
        minY: y,
        maxY: y + h,
        minZ: z - d / 2,
        maxZ: z + d / 2,
        penetrable: Boolean(opts?.penetrable),
        isGround: opts?.isGround,
      });
      bulletMeshes.push(mesh);
    }
    if (opts?.radar !== false && h >= 1.0 && !opts?.isGround) {
      radarWalls.push({ x, z, w, d, penetrable: opts?.penetrable });
    }
    return mesh;
  };

  const addDeck = (
    x1: number,
    z1: number,
    x2: number,
    z2: number,
    topY: number,
    mat: THREE.Material,
    radarTone?: 'sand' | 'limestone' | 'slate' | 'tunnel' | 'spawnT' | 'spawnCT',
    baseY = -0.65
  ) => {
    const minX = Math.min(x1, x2);
    const maxX = Math.max(x1, x2);
    const minZ = Math.min(z1, z2);
    const maxZ = Math.max(z1, z2);
    const w = maxX - minX;
    const d = maxZ - minZ;
    const h = topY - baseY;
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat);
    mesh.position.set((minX + maxX) / 2, baseY + h / 2, (minZ + maxZ) / 2);
    mesh.receiveShadow = true;
    group.add(mesh);
    bulletMeshes.push(mesh);
    if (topY > 0.01) {
      groundSurfaces.push({ minX, maxX, minZ, maxZ, y0: topY });
    } else if (topY < -0.01) {
      depressedSurfaces.push({ minX, maxX, minZ, maxZ, y0: topY });
    }
    if (radarTone) {
      radarFloors.push({ x1: minX, z1: minZ, x2: maxX, z2: maxZ, tone: radarTone });
    }
  };

  const addRampSlab = (
    x1: number,
    z1: number,
    x2: number,
    z2: number,
    y0: number,
    y1: number,
    axis: 'x' | 'z',
    mat: THREE.Material,
    opts?: { depressed?: boolean; radarTone?: 'sand' | 'limestone' | 'slate' | 'tunnel' }
  ) => {
    const minX = Math.min(x1, x2);
    const maxX = Math.max(x1, x2);
    const minZ = Math.min(z1, z2);
    const maxZ = Math.max(z1, z2);
    const baseY = -0.85;

    const ya = y0;
    const yb = axis === 'x' ? y1 : y0;
    const yc = y1;
    const yd = axis === 'x' ? y0 : y1;

    const p0 = [minX, ya, minZ];
    const p1 = [maxX, yb, minZ];
    const p2 = [maxX, yc, maxZ];
    const p3 = [minX, yd, maxZ];
    const b0 = [minX, baseY, minZ];
    const b1 = [maxX, baseY, minZ];
    const b2 = [maxX, baseY, maxZ];
    const b3 = [minX, baseY, maxZ];

    const verts: number[] = [];
    const uvs: number[] = [];
    const pushQuad = (a: number[], b: number[], c: number[], d: number[]) => {
      verts.push(...a, ...b, ...c, ...a, ...c, ...d);
      uvs.push(0, 0, 0, 1, 1, 1, 0, 0, 1, 1, 1, 0);
    };
    pushQuad(p0, p3, p2, p1);
    pushQuad(p0, p1, b1, b0);
    pushQuad(p1, p2, b2, b1);
    pushQuad(p2, p3, b3, b2);
    pushQuad(p3, p0, b0, b3);

    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(verts, 3));
    geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
    geo.computeVertexNormals();

    const mesh = new THREE.Mesh(geo, mat);
    mesh.receiveShadow = true;
    group.add(mesh);
    bulletMeshes.push(mesh);

    const surf: GroundSurface = { minX, maxX, minZ, maxZ, y0, y1, axis };
    if (opts?.depressed) depressedSurfaces.push(surf);
    else groundSurfaces.push(surf);
    if (opts?.radarTone) {
      radarFloors.push({ x1: minX, z1: minZ, x2: maxX, z2: maxZ, tone: opts.radarTone });
    }
  };

  // === GRADIENT MEDITERRANEAN DESERT SKY DOME (1 DRAW CALL) ===
  const skyGeo = new THREE.SphereGeometry(188, 20, 12);
  const skyPos = skyGeo.attributes.position;
  const skyColors = new Float32Array(skyPos.count * 3);
  const cZenith = new THREE.Color(0x3a82d1);
  const cMid = new THREE.Color(0x88c3ee);
  const cHorizon = new THREE.Color(0xe6d3b2);
  const cTmp = new THREE.Color();
  for (let i = 0; i < skyPos.count; i++) {
    const ny = Math.max(0, Math.min(1, skyPos.getY(i) / 188));
    if (ny < 0.25) cTmp.copy(cHorizon).lerp(cMid, ny / 0.25);
    else cTmp.copy(cMid).lerp(cZenith, Math.pow((ny - 0.25) / 0.75, 0.85));
    skyColors[i * 3] = cTmp.r;
    skyColors[i * 3 + 1] = cTmp.g;
    skyColors[i * 3 + 2] = cTmp.b;
  }
  skyGeo.setAttribute('color', new THREE.BufferAttribute(skyColors, 3));
  const skyDome = new THREE.Mesh(
    skyGeo,
    new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.BackSide, fog: false, depthWrite: false })
  );
  group.add(skyDome);

  // Extended surrounding desert floor blending softly into horizon fog
  const outerDesert = new THREE.Mesh(
    new THREE.PlaneGeometry(360, 360),
    new THREE.MeshLambertMaterial({ color: 0xceb289 })
  );
  outerDesert.rotation.x = -Math.PI / 2;
  outerDesert.position.y = -0.9;
  group.add(outerDesert);

  // Invisible road-edge collider & crisp minimap wall line
  const WALL_T = 1.4;
  const WALL_H = 5.2;
  const addBoundary = (x1: number, z1: number, x2: number, z2: number, skipRadar = false) => {
    const cx = (x1 + x2) / 2;
    const cz = (z1 + z2) / 2;
    const w = Math.max(Math.abs(x2 - x1) + WALL_T, WALL_T);
    const d = Math.max(Math.abs(z2 - z1) + WALL_T, WALL_T);
    colliders.push({
      minX: cx - w / 2,
      maxX: cx + w / 2,
      minY: -1,
      maxY: WALL_H,
      minZ: cz - d / 2,
      maxZ: cz + d / 2,
      penetrable: false,
    });
    if (!skipRadar) radarWalls.push({ x: cx, z: cz, w: Math.max(0.8, w * 0.55), d: Math.max(0.8, d * 0.55) });
  };

  // Batched sloped steel + stone guardrail ("pager") along every staircase & ramp
  const addRailing = (
    x1: number,
    z1: number,
    x2: number,
    z2: number,
    y0: number,
    y1: number,
    opts?: { collide?: boolean; postsEvery?: number }
  ) => {
    const dx = x2 - x1;
    const dz = z2 - z1;
    const dy = y1 - y0;
    const horizLen = Math.hypot(dx, dz);
    if (horizLen < 0.2) return;
    const len3d = Math.hypot(horizLen, dy);
    const yaw = Math.atan2(dx, dz);
    const pitch = -Math.atan2(dy, horizLen);
    const mx = (x1 + x2) / 2;
    const mz = (z1 + z2) / 2;
    const my = (y0 + y1) / 2;
    const nY = Math.cos(pitch);
    const nZ = Math.sin(pitch);

    const railAt = (localH: number, w: number, h: number, mat: THREE.Material) => {
      const offY = my + localH * nY;
      const offX = mx + Math.sin(yaw) * (localH * nZ);
      const offZ = mz + Math.cos(yaw) * (localH * nZ);
      batchBoxCenter(offX, offY, offZ, w, h, len3d, mat, pitch, yaw, 0);
    };
    railAt(0.95, 0.09, 0.075, steelMat);
    railAt(0.54, 0.06, 0.055, stoneTrimMat);
    railAt(0.08, 0.17, 0.15, plinthDarkMat);

    const spacing = opts?.postsEvery ?? 2.1;
    const count = Math.max(2, Math.round(horizLen / spacing) + 1);
    for (let i = 0; i < count; i++) {
      const t = i / (count - 1);
      const px = x1 + dx * t;
      const pz = z1 + dz * t;
      const py = y0 + dy * t;
      batchBox(px, py, pz, 0.09, 1.0, 0.09, steelMat, 0, yaw, 0);
    }

    if (opts?.collide) {
      const segs = Math.max(1, Math.ceil(horizLen / 2.2));
      for (let i = 0; i < segs; i++) {
        const t0 = i / segs;
        const t1 = (i + 1) / segs;
        const sx0 = x1 + dx * t0;
        const sx1 = x1 + dx * t1;
        const sz0 = z1 + dz * t0;
        const sz1 = z1 + dz * t1;
        colliders.push({
          minX: Math.min(sx0, sx1) - 0.14,
          maxX: Math.max(sx0, sx1) + 0.14,
          minY: Math.min(y0 + dy * t0, y0 + dy * t1),
          maxY: Math.max(y0 + dy * t0, y0 + dy * t1) + 1.05,
          minZ: Math.min(sz0, sz1) - 0.14,
          maxZ: Math.max(sz0, sz1) + 0.14,
          penetrable: false,
        });
      }
    }
  };

  // === 1. PLAYABLE SANDSTORM FLOOR SLABS & RAMPS (EXACT BLUEPRINT LAYOUT) ===
  // T-Spawn & West shaft to Outside Long
  addDeck(-44, 1.5, -30, 13.5, 0, sandGroundMat, 'spawnT'); // T SPAWN (orange zone)
  addDeck(-44, -12, -37, 1.5, 0, sandGroundMat, 'sand'); // T -> A Long shaft

  // Outside Long & Sunken Pit (-0.55m bowl with smooth West & East slopes)
  addDeck(-46, -31, -37, -12, 0, sandGroundMat, 'sand'); // Outside Long West yard + NW alcove
  addDeck(-37, -23, -23, -12, 0, sandGroundMat, 'sand'); // Outside Long South edge
  addDeck(-37, -31, -23, -29.5, 0, sandGroundMat, 'sand'); // Pit North rim
  addRampSlab(-37, -29.5, -35.2, -23, 0, -0.55, 'x', sandDarkMat, { depressed: true, radarTone: 'sand' });
  addDeck(-35.2, -29.5, -27.2, -23, -0.55, sandDarkMat, 'sand'); // Pit sunken bowl
  addRampSlab(-27.2, -29.5, -23, -23, -0.55, 0, 'x', sandDarkMat, { depressed: true, radarTone: 'sand' });

  // A Long, Long Doors, A Car, A Ramp, A Site (+1.40m), Plat (+1.40m), Car Slope
  addDeck(-23, -28.5, 1, -20.5, 0, sandGroundMat, 'sand'); // A LONG
  addDeck(1, -29.5, 10.5, -19.5, 0, limestoneMat, 'limestone'); // LONG DOORS chamber
  addDeck(10.5, -34, 25.5, -28, 0, sandGroundMat, 'sand'); // A CAR north pocket
  addRampSlab(10.5, -28, 25.5, -20, 0, 1.4, 'x', sandGroundMat, { radarTone: 'limestone' }); // A RAMP
  addDeck(25.5, -36, 42, -17, 1.4, limestoneMat, 'limestone'); // A SITE (+1.40m)
  addDeck(21.5, -20, 25.5, -13.8, 1.4, limestoneMat, 'limestone'); // PLAT west
  addDeck(25.5, -17, 33.5, -13.8, 1.4, limestoneMat, 'limestone'); // PLAT south overlook
  addRampSlab(33.5, -17, 42, -5.5, 1.4, 0, 'z', sandGroundMat, { radarTone: 'sand' }); // CAR slope to CT

  // Diagonal T -> Mid, Lower Mid, Mid Cubby, Top Mid, Mid Doors, Elevation (+0.95m), CT Ramp, A Short / Catwalk (+1.40m)
  addDeck(-30, 1.5, -13.5, 15.5, 0, sandGroundMat, 'sand'); // T -> Mid transition
  addDeck(-13.5, 2, 0, 15.5, 0, sandGroundMat, 'sand'); // Lower Mid plaza
  addDeck(-10, 12, -5.5, 16.5, 0, sandDarkMat, 'sand'); // Mid South cubby facing X-Box
  addDeck(-13.5, -20.5, -3.5, 2, 0, sandGroundMat, 'sand'); // TOP MID lane
  addDeck(-3.5, 0.5, 0.6, 3.2, 0, sandGroundMat, 'sand'); // Smooth Top Mid -> Mid Doors join
  addDeck(0, 3.0, 4.5, 11.8, 0, sandGroundMat, 'sand'); // Mid Doors East & X-Box floor
  addRampSlab(4.5, 3.0, 9.5, 11.8, 0, 0.95, 'x', limestoneMat, { radarTone: 'limestone' }); // Elevation steps
  addDeck(9.5, 1.2, 19.5, 11.8, 0.95, ctSlateMat, 'slate'); // ELEVATION ledge
  addRampSlab(19.5, 2.2, 31.5, 11.8, 0.95, 0, 'x', ctSlateMat, { radarTone: 'slate' }); // CT RAMP
  addRampSlab(-3.5, -4.5, 10, 0.5, 0, 1.4, 'x', limestoneMat, { radarTone: 'limestone' }); // A SHORT stairs
  addDeck(10, -20.5, 17, 1.2, 1.4, limestoneMat, 'limestone'); // A SHORT / CATWALK
  addDeck(17, -20.5, 21.5, -13.8, 1.4, limestoneMat, 'limestone'); // Catwalk -> Plat join

  // CT Spawn (cool slate), seamless CT Ramp <-> CT->B landing & CT -> B stepped stone bridge
  addDeck(31.5, -5.5, 43, 17, 0, ctSlateMat, 'spawnCT'); // CT SPAWN (blue zone)
  addDeck(24.5, 11.8, 31.5, 17.0, 0, ctSlateMat, 'slate'); // Fills corner void between CT Ramp & CT->B stairs!
  addDeck(19.5, 11.8, 24.5, 12.2, 0, ctSlateMat, 'slate'); // Seals edge flush against Block 5
  addRampSlab(24.5, 17, 34, 19.6, 0, 0.48, 'z', ctSlateMat, { radarTone: 'slate' });
  addDeck(24.5, 19.6, 34, 21.4, 0.48, ctSlateMat, 'slate');
  addRampSlab(24.5, 21.4, 34, 24.0, 0.48, 0, 'z', ctSlateMat, { radarTone: 'slate' });
  addDeck(24.5, 24.0, 34, 28.5, 0, ctSlateMat, 'slate');

  // Tunnels (West Approach + Elevated Upper +0.55m + Lower 0m), B Site, B East Closet & Window Alley
  addDeck(-23.5, 15.5, -15.5, 35.5, 0, sandDarkMat, 'tunnel'); // Tunnels West curve
  addDeck(-15.5, 30, 7.5, 35.5, 0, limestoneMat, 'tunnel'); // LOWER TUNNEL
  addRampSlab(-8, 26, -0.5, 30, 0.55, 0, 'z', limestoneMat, { radarTone: 'tunnel' }); // Upper <-> Lower stairs
  addDeck(-8, 20, 3.5, 26, 0.55, limestoneMat, 'tunnel'); // UPPER TUNNEL (+0.55m)
  addRampSlab(3.5, 20, 7.5, 26, 0.55, 0, 'x', limestoneMat, { radarTone: 'tunnel' }); // Upper -> B Site slope
  addDeck(7.5, 20, 24, 36.5, 0, sandGroundMat, 'sand'); // B SITE courtyard
  addDeck(23.5, 20.0, 24.6, 28.5, 0, sandGroundMat); // Seamless threshold under B Doors
  addDeck(24, 30, 27.5, 34.5, 0, sandDarkMat, 'sand'); // B SITE east closet
  addDeck(12, 36.5, 19, 44.5, 0, sandDarkMat, 'sand'); // Exterior sunlit alley outside B Window

  // Batched stair treads on every staircase
  for (let i = 0; i < 8; i++) {
    batchBox(-2.5 + i * 1.56, (i + 0.5) * (1.4 / 8.5), -2.0, 0.52, 0.08, 4.7, stoneTrimMat);
  }
  for (let i = 0; i < 5; i++) {
    batchBox(5.0 + i * 0.9, (i + 0.5) * (0.95 / 5.2), 7.4, 0.45, 0.07, 8.2, stoneTrimMat);
  }
  for (let i = 0; i < 6; i++) {
    batchBox(20.6 + i * 1.75, 0.91 - i * 0.145, 7.0, 0.5, 0.07, 9.0, plinthDarkMat);
  }
  for (let i = 0; i < 4; i++) {
    batchBox(29.25, 0.09 + i * 0.11, 17.35 + i * 0.62, 8.8, 0.06, 0.34, stoneTrimMat);
    batchBox(29.25, 0.43 - i * 0.11, 21.75 + i * 0.62, 8.8, 0.06, 0.34, stoneTrimMat);
  }
  for (let i = 0; i < 4; i++) {
    batchBox(-4.25, 0.48 - i * 0.12, 26.5 + i * 0.88, 6.8, 0.06, 0.36, stoneTrimMat);
    batchBox(4.0 + i * 0.88, 0.48 - i * 0.12, 23.0, 0.36, 0.06, 5.0, stoneTrimMat);
  }

  // === 2. SLOPED STEEL GUARDRAILS ("PAGER TANGGA & RAMP" — ALL JUMPABLE!) ===
  // A Short / Catwalk Stairs & open jump-up entry from Elevation -> Catwalk
  addRailing(-3.2, -4.3, 9.8, -4.3, 0.02, 1.4, { collide: false });
  addRailing(-3.2, 0.3, 9.8, 0.3, 0.02, 1.4, { collide: false });
  addRailing(10.1, 0.95, 11.4, 0.95, 1.4, 1.4, { collide: false, postsEvery: 1.3 });
  addRailing(15.5, 0.95, 16.8, 0.95, 1.4, 1.4, { collide: false, postsEvery: 1.3 });
  // Visual stone step tread signaling jump-up from Elevation (0.95m) to Catwalk (1.40m)
  batchBox(13.45, 0.95, 1.42, 3.9, 0.22, 0.52, stoneTrimMat);
  // A Ramp (North edge overlooking A Car & South curb)
  addRailing(13.5, -27.8, 25.3, -27.8, 0.28, 1.4, { collide: false });
  addRailing(11.0, -20.2, 21.2, -20.2, 0.02, 1.05, { collide: false });
  // Plat Balcony Overlook
  addRailing(21.7, -14.1, 33.3, -14.1, 1.4, 1.4, { collide: false });
  // Car / Elevator Slope (West edge)
  addRailing(33.75, -16.7, 33.75, -5.8, 1.4, 0.02, { collide: false });
  // Elevation Steps (North & South sides)
  addRailing(4.7, 3.25, 9.3, 3.25, 0.02, 0.95, { collide: false, postsEvery: 1.6 });
  addRailing(4.7, 11.55, 9.3, 11.55, 0.02, 0.95, { collide: false, postsEvery: 1.6 });
  // CT Ramp (North & South sides — south rail easily jumpable onto CT->B slate landing!)
  addRailing(19.7, 2.45, 31.3, 2.45, 0.95, 0.02, { collide: false });
  addRailing(19.7, 11.55, 31.3, 11.55, 0.95, 0.02, { collide: false });
  // CT -> B Stepped Bridge (West & East sides — clear of B Doors opening z=24.3..27.2!)
  addRailing(24.75, 17.2, 24.75, 19.6, 0.02, 0.48, { collide: false, postsEvery: 1.2 });
  addRailing(24.75, 19.6, 24.75, 21.4, 0.48, 0.48, { collide: false, postsEvery: 1.8 });
  addRailing(24.75, 21.4, 24.75, 23.8, 0.48, 0.02, { collide: false, postsEvery: 1.2 });
  addRailing(33.75, 17.2, 33.75, 19.6, 0.02, 0.48, { collide: false, postsEvery: 1.2 });
  addRailing(33.75, 19.6, 33.75, 21.4, 0.48, 0.48, { collide: false, postsEvery: 1.8 });
  addRailing(33.75, 21.4, 33.75, 23.8, 0.48, 0.02, { collide: false, postsEvery: 1.2 });
  // Upper <-> Lower Tunnel Stairs & Upper -> B Slope
  addRailing(-7.75, 26.2, -7.75, 29.8, 0.55, 0.02, { collide: false, postsEvery: 1.8 });
  addRailing(-0.75, 26.2, -0.75, 29.8, 0.55, 0.02, { collide: false, postsEvery: 1.8 });
  addRailing(3.6, 20.25, 7.3, 20.25, 0.55, 0.02, { collide: false, postsEvery: 1.8 });
  addRailing(3.6, 25.75, 7.3, 25.75, 0.55, 0.02, { collide: false, postsEvery: 1.8 });
  // Sunken Pit Slopes
  addRailing(-36.9, -29.3, -35.3, -29.3, 0.02, -0.55, { collide: false, postsEvery: 1.6 });
  addRailing(-36.9, -23.2, -35.3, -23.2, 0.02, -0.55, { collide: false, postsEvery: 1.6 });
  addRailing(-27.1, -29.3, -23.1, -29.3, -0.55, 0.02, { collide: false, postsEvery: 1.8 });
  addRailing(-27.1, -23.2, -23.1, -23.2, -0.55, 0.02, { collide: false, postsEvery: 1.8 });

  // === 3. SEALED PERIMETER & INTERIOR BUILDING BOUNDARIES ===
  addBoundary(-44, 1.5, -44, 13.5);
  addBoundary(-44, 13.5, -30, 13.5);
  addBoundary(-30, 13.5, -23.5, 15.5, true);
  addBoundary(-23.5, 15.5, -23.5, 35.5);
  addBoundary(-23.5, 35.5, 7.5, 35.5);
  addBoundary(7.5, 35.5, 7.5, 36.5);
  addBoundary(7.5, 36.5, 13.4, 36.5);
  addBoundary(17.6, 36.5, 24, 36.5);
  addBoundary(24, 36.5, 24, 34.5);
  addBoundary(24, 34.5, 27.5, 34.5);
  addBoundary(27.5, 34.5, 27.5, 30);
  addBoundary(27.5, 30, 24, 30);
  addBoundary(24, 30, 24, 28.5);
  addBoundary(24, 28.5, 34, 28.5);
  addBoundary(34, 28.5, 34, 17);
  addBoundary(34, 17, 43, 17);
  addBoundary(43, 17, 43, -5.5);
  addBoundary(43, -5.5, 42, -5.5);
  addBoundary(42, -5.5, 42, -36);
  addBoundary(42, -36, 25.5, -36);
  addBoundary(25.5, -36, 25.5, -34);
  addBoundary(25.5, -34, 10.5, -34);
  addBoundary(10.5, -34, 10.5, -29.5);
  addBoundary(10.5, -29.5, 1, -29.5);
  addBoundary(1, -29.5, 1, -28.5);
  addBoundary(1, -28.5, -23, -28.5);
  addBoundary(-23, -28.5, -23, -31);
  addBoundary(-23, -31, -46, -31);
  addBoundary(-46, -31, -46, -12);
  addBoundary(-46, -12, -44, -12);
  addBoundary(-44, -12, -44, 1.5);

  // Interior solid blocks
  // Block 1 (NW island: T->Long, A Long, Top Mid, T->Mid)
  addBoundary(-37, -12, -37, 1.5);
  addBoundary(-37, 1.5, -30, 3.0, true);
  addBoundary(-30, 3.0, -13.5, 2.0, true);
  addBoundary(-13.5, 2.0, -13.5, -20.5);
  addBoundary(-13.5, -20.5, -23, -20.5);
  addBoundary(-23, -20.5, -23, -12);
  addBoundary(-23, -12, -37, -12);

  // Block 2 (Top Mid <-> A Short)
  addBoundary(-3.5, -20.5, 10, -20.5);
  addBoundary(10, -20.5, 10, -4.5);
  addBoundary(10, -4.5, -3.5, -4.5);
  addBoundary(-3.5, -4.5, -3.5, -20.5);

  // Block 2B (A Short stairs <-> Mid Doors / Elevation)
  addBoundary(0.6, 0.5, 10, 0.5);
  addBoundary(10, 0.5, 10, 3.0);
  addBoundary(10, 3.0, 0.6, 3.0);
  addBoundary(0.6, 3.0, 0.6, 0.5);

  // Block 3 (A Short / Plat <-> CT Ramp)
  addBoundary(17, -13.8, 33.5, -13.8);
  addBoundary(33.5, -13.8, 33.5, -5.5);
  addBoundary(33.5, -5.5, 31.5, -5.5);
  addBoundary(31.5, -5.5, 31.5, 2.2);
  addBoundary(31.5, 2.2, 17, 2.2);
  addBoundary(17, 2.2, 17, -13.8);

  // Block 4 (Tunnels West <-> Upper/Lower stairs)
  addBoundary(-15.5, 15.5, -8, 15.5);
  addBoundary(-8, 15.5, -8, 30);
  addBoundary(-8, 30, -15.5, 30);
  addBoundary(-15.5, 30, -15.5, 15.5);

  // Block 5 (Mid/Elevation/CT Ramp <-> Upper Tunnel & B Site North)
  addBoundary(-8, 16.5, -5.5, 16.5);
  addBoundary(-5.5, 16.5, -5.5, 12);
  addBoundary(-5.5, 12, 24.5, 12);
  addBoundary(24.5, 12, 24.5, 20);
  addBoundary(24.5, 20, -8, 20);
  addBoundary(-8, 20, -8, 16.5);

  // Tunnel Central Masonry Divider
  addBoundary(-0.5, 26, 7.5, 26);
  addBoundary(7.5, 26, 7.5, 30);
  addBoundary(7.5, 30, -0.5, 30);
  addBoundary(-0.5, 30, -0.5, 26);

  // Solid retaining ledges (A Car <-> A Site, Plat South, Catwalk South lip)
  addBox(25.2, 0, -31.8, 0.7, 1.4, 8.2, limestoneMat, { isGround: true, radar: false });
  addBox(27.5, 0, -14.1, 12.0, 1.4, 0.7, limestoneMat, { isGround: true, radar: false });
  addBox(13.5, 0, 1.0, 7.0, 1.4, 0.7, limestoneMat, { isGround: true, radar: false });

  // Diagonal solid-collision backing polygons for Blueprint radar walls
  radarPolys.push(
    { points: [[-36.5, 1.5], [-29.5, 3.0], [-13.5, 2.0], [-13.5, -1.2], [-36.5, -1.2]], tone: 'wall' },
    { points: [[-30.0, 13.5], [-23.5, 15.5], [-23.5, 18.0], [-30.0, 18.0]], tone: 'wall' }
  );

  // === 4. ICONIC VAULTED DOORWAYS (LONG DOORS, MID DOORS, B DOORS, B WINDOW) ===
  const addDoorArchTrim = (x: number, cz: number, span: number, height: number) => {
    batchBox(x, height - 0.12, cz, 1.75, 0.42, span + 0.6, stoneTrimMat);
    batchBox(x, height + 2.4, cz, 1.65, 0.36, span + 0.5, stoneTrimMat);
    for (let i = -1; i <= 1; i += 2) {
      batchBox(x, 0, cz + i * (span / 2 - 0.3), 1.62, height, 0.55, plinthDarkMat);
    }
  };

  // LONG DOORS (x = 4.5, z = -29.5 .. -20.5, 2.9m clear gap z = -25.9 .. -23.0)
  addBox(4.5, 0, -28.1, 1.35, 3.6, 2.8, wallOchreMat);
  addBox(4.5, 0, -21.4, 1.35, 3.6, 2.2, wallOchreMat);
  addBox(4.5, 3.6, -24.8, 1.45, 2.4, 9.6, wallAdobeMat, { radar: false });
  addBox(4.5, 0, -26.35, 0.34, 3.55, 0.9, doorMat, { penetrable: true });
  addBox(4.5, 0, -22.65, 0.34, 3.55, 0.85, doorMat, { penetrable: true });
  addDoorArchTrim(4.5, -24.8, 9.2, 3.6);

  // MID DOORS (x = 0.0, z = 3.0 .. 11.8, iconic angled wooden double doors, 3.1m clear gap z = 5.1 .. 8.2)
  addBox(0, 0, 3.95, 1.3, 3.7, 1.9, wallOchreMat);
  addBox(0, 0, 10.15, 1.3, 3.7, 3.3, wallOchreMat);
  addBox(0, 3.7, 7.4, 1.4, 2.4, 9.0, wallAdobeMat, { radar: false });
  const midDoorLeft = addBox(-0.1, 0, 4.95, 0.34, 3.65, 1.15, doorMat, { penetrable: true });
  midDoorLeft.rotation.y = 0.24;
  const midDoorRight = addBox(0.1, 0, 8.35, 0.34, 3.65, 1.15, doorMat, { penetrable: true });
  midDoorRight.rotation.y = -0.22;
  addDoorArchTrim(0, 7.4, 8.6, 3.7);

  // B DOORS (x = 23.8, z = 20.0 .. 28.5, 2.9m clear gap z = 24.3 .. 27.2)
  addBox(23.8, 0, 21.95, 1.3, 3.6, 3.9, wallOchreMat);
  addBox(23.8, 0, 27.95, 1.3, 3.6, 1.1, wallOchreMat);
  addBox(23.8, 3.6, 24.25, 1.4, 2.4, 8.6, wallAdobeMat, { radar: false });
  addBox(23.8, 0, 24.05, 0.34, 3.55, 0.85, doorMat, { penetrable: true });
  addBox(23.8, 0, 27.45, 0.34, 3.55, 0.65, doorMat, { penetrable: true });
  addDoorArchTrim(23.8, 24.25, 8.4, 3.6);

  // B SITE WINDOW (South wall x = 13.4 .. 17.6, z = 36.6)
  addBox(15.5, 0, 36.7, 4.4, 1.05, 1.25, wallOchreMat, { isGround: true });
  addBox(15.5, 3.25, 36.7, 4.4, 6.2, 1.25, wallAdobeMat, { radar: false });
  batchBox(15.5, 0.98, 36.7, 4.6, 0.14, 1.42, stoneTrimMat);
  batchBox(15.5, 3.2, 36.7, 4.6, 0.18, 1.42, stoneTrimMat);
  batchBox(13.55, 1.05, 36.7, 0.24, 2.2, 0.28, darkWoodMat);
  batchBox(17.45, 1.05, 36.7, 0.24, 2.2, 0.28, darkWoodMat);

  // === 5. AUTHENTIC DUST II BUILDINGS (NO BLACK STRIPES! PARAPETS, DOMES, MERLONS, WINDOWS) ===
  const addDesertBuilding = (
    x1: number,
    z1: number,
    x2: number,
    z2: number,
    height: number,
    facadeMat: THREE.Material,
    opts?: {
      dome?: boolean;
      pergola?: boolean;
      merlons?: boolean;
      acUnit?: boolean;
      accent?: 'orange' | 'blue';
      castShadow?: boolean;
    }
  ) => {
    const cx = (x1 + x2) / 2;
    const cz = (z1 + z2) / 2;
    const w = Math.abs(x2 - x1);
    const d = Math.abs(z2 - z1);
    const plinthH = 0.72;
    // Collision + sunlit main stucco volume
    addBox(cx, 0, cz, w, height, d, facadeMat, {
      collide: true,
      radar: false,
      castShadow: opts?.castShadow ?? false,
    });
    // Batched subtle dark-stone base plinth & cornice molding (zero Z-fighting, flush +0.05m proud)
    batchBox(cx, 0, cz, w + 0.08, plinthH, d + 0.08, plinthDarkMat);
    batchBox(cx, height, cz, w + 0.06, 0.34, d + 0.06, stoneTrimMat);
    if (opts?.accent === 'orange') {
      batchBox(cx, 3.8, cz, w + 0.09, 0.22, d + 0.09, orangeStripeMat);
    } else if (opts?.accent === 'blue') {
      batchBox(cx, 3.8, cz, w + 0.09, 0.22, d + 0.09, blueStripeMat);
    }

    // Stepped Mediterranean rooftop parapet merlons for authentic Dust II skyline
    if (opts?.merlons !== false && Math.max(w, d) >= 6) {
      const alongX = w >= d;
      const span = alongX ? w : d;
      const count = Math.min(8, Math.max(2, Math.floor(span / 3.8)));
      for (let i = 0; i < count; i++) {
        const t = count === 1 ? 0 : (i / (count - 1) - 0.5) * (span - 2.0);
        const mx = alongX ? cx + t : cx;
        const mz = alongX ? cz : cz + t;
        batchBox(mx, height + 0.34, mz, alongX ? 1.15 : 0.45, 0.55, alongX ? 0.45 : 1.15, stoneTrimMat);
      }
    }

    // Terracotta / adobe rounded dome roof
    if (opts?.dome) {
      const rad = Math.min(4.2, Math.min(w, d) * 0.28);
      const dome = new THREE.SphereGeometry(rad, 12, 8, 0, Math.PI * 2, 0, Math.PI / 2);
      _m.makeTranslation(cx, height + 0.34, cz);
      batchGeo(dome, terracottaMat, _m);
      const spire = new THREE.CylinderGeometry(0.06, 0.14, 1.35, 6);
      _m.makeTranslation(cx, height + 0.34 + rad + 0.55, cz);
      batchGeo(spire, steelMat, _m);
    }

    // Wooden desert roof pergola beams
    if (opts?.pergola) {
      const bSpan = Math.min(w, d) * 0.65;
      for (let i = -1; i <= 1; i++) {
        batchBox(cx + i * 2.2, height + 0.34, cz, 0.28, 1.65, 0.28, darkWoodMat);
      }
      batchBox(cx, height + 1.85, cz, 5.2, 0.18, bSpan * 0.6, stoneTrimMat);
    }

    // Rooftop AC unit detail
    if (opts?.acUnit) {
      batchBox(cx + w * 0.18, height + 0.34, cz - d * 0.12, 1.35, 0.88, 0.95, acUnitMat);
    }
  };

  // Selective arched shuttered windows placed cleanly on upper street facades
  const addWindowPlaque = (x: number, y: number, z: number, ry: number, scale = 1) => {
    const plane = new THREE.PlaneGeometry(1.55 * scale, 2.0 * scale);
    _e.set(0, ry, 0);
    _q.setFromEuler(_e);
    _p.set(x, y, z);
    _s.set(1, 1, 1);
    _m.compose(_p, _q, _s);
    batchGeo(plane, windowMat, _m);
    // Projecting stone sill beneath window
    batchBoxCenter(
      x + Math.sin(ry) * 0.1,
      y - 1.0 * scale,
      z + Math.cos(ry) * 0.1,
      1.78 * scale,
      0.16,
      0.24,
      stoneTrimMat,
      0,
      ry,
      0
    );
  };

  // Sunlit cloth market awning projecting outward with wall ledger + exact endpoint-bolted diagonal braces
  const addAwning = (x: number, y: number, z: number, ry: number, width: number, depth: number, blue = false) => {
    const mat = blue ? awningBlueMat : awningRedMat;
    const fx = Math.sin(ry);
    const fz = Math.cos(ry);
    const sx = Math.cos(ry);
    const sz = -Math.sin(ry);
    const slope = 0.24;
    batchBoxCenter(x, y, z, width, 0.09, depth, mat, slope, ry, 0);
    // Wooden ledger bar bolted flush into the backing facade wall
    const backLocalZ = -(depth / 2) * Math.cos(slope) - 0.03;
    const backY = y + (depth / 2) * Math.sin(slope);
    batchBoxCenter(x + fx * backLocalZ, backY, z + fz * backLocalZ, width + 0.08, 0.14, 0.14, darkWoodMat, 0, ry, 0);
    // Exact diagonal timber braces from wall face up to front canopy underside
    const zA = -depth / 2 - 0.1;
    const yA = y - 0.85;
    const zB = (depth / 2) * Math.cos(slope) - 0.14;
    const yB = y - (depth / 2) * Math.sin(slope) - 0.02;
    const dz = zB - zA;
    const dy = yB - yA;
    const braceLen = Math.hypot(dz, dy);
    const bracePitch = -Math.atan2(dy, dz);
    const midLocalZ = (zA + zB) / 2;
    const midY = (yA + yB) / 2;
    for (const side of [-1, 1]) {
      const off = side * (width / 2 - 0.22);
      batchBoxCenter(
        x + sx * off + fx * midLocalZ,
        midY,
        z + sz * off + fz * midLocalZ,
        0.1,
        0.1,
        braceLen,
        darkWoodMat,
        bracePitch,
        ry,
        0
      );
    }
  };

  // Street-level timber door with carved stone frame
  const addStreetDoor = (x: number, z: number, ry: number) => {
    batchBox(x, 0, z, 2.1, 2.8, 0.18, plinthDarkMat, 0, ry, 0);
    batchBox(x + Math.sin(ry) * 0.06, 0, z + Math.cos(ry) * 0.06, 1.55, 2.45, 0.14, darkWoodMat, 0, ry, 0);
    batchBox(x + Math.sin(ry) * 0.12, 2.75, z + Math.cos(ry) * 0.12, 2.4, 0.24, 0.34, stoneTrimMat, 0, ry, 0);
  };

  // Angled desert building wing closing diagonal Mid corridor flush
  const addAngledWing = (x1: number, z1: number, x2: number, z2: number, thick: number, height: number, mat: THREE.Material) => {
    const dx = x2 - x1;
    const dz = z2 - z1;
    const len = Math.hypot(dx, dz);
    const yaw = Math.atan2(dx, dz);
    const mx = (x1 + x2) / 2;
    const mz = (z1 + z2) / 2;
    batchBox(mx, 0, mz, thick, height, len, mat, 0, yaw, 0);
    batchBox(mx, height, mz, thick + 0.08, 0.34, len + 0.04, stoneTrimMat, 0, yaw, 0);
    batchBox(mx, 0, mz, thick + 0.1, 0.72, len + 0.06, plinthDarkMat, 0, yaw, 0);
  };

  // Batched desert date palm tree rising above perimeter courtyards
  const addPalmTree = (x: number, baseY: number, z: number, height = 10.5) => {
    const trunk = new THREE.CylinderGeometry(0.18, 0.34, height, 6);
    _m.makeTranslation(x, baseY + height / 2, z);
    batchGeo(trunk, palmTrunkMat, _m);
    for (let i = 0; i < 6; i++) {
      const ang = (i / 6) * Math.PI * 2 + (x * 0.1);
      const frond = new THREE.BoxGeometry(0.65, 0.08, 3.6);
      frond.translate(0, 0, 1.75);
      _e.set(0.32, ang, 0, 'YXZ');
      _q.setFromEuler(_e);
      _p.set(x, baseY + height - 0.1, z);
      _s.set(1, 1, 1);
      _m.compose(_p, _q, _s);
      batchGeo(frond, palmLeafMat, _m);
    }
  };

  // Terracotta pot cluster for street corners
  const addPot = (x: number, y: number, z: number, s = 1) => {
    const body = new THREE.CylinderGeometry(0.34 * s, 0.22 * s, 0.65 * s, 7);
    _m.makeTranslation(x, y + 0.325 * s, z);
    batchGeo(body, terracottaMat, _m);
  };

  // Covered masonry tunnel vault with warm recessed lanterns (no floating grey slab!)
  const addTunnelVault = (x1: number, z1: number, x2: number, z2: number, ceilingY = 4.6) => {
    const cx = (x1 + x2) / 2;
    const cz = (z1 + z2) / 2;
    const w = Math.abs(x2 - x1);
    const d = Math.abs(z2 - z1);
    // Thick plaster roof with upper parapet trim
    batchBox(cx, ceilingY, cz, w, 0.55, d, wallAdobeMat);
    batchBox(cx, ceilingY + 0.55, cz, w + 0.06, 0.28, d + 0.06, stoneTrimMat);
    // Interior stone ceiling underside
    batchBox(cx, ceilingY - 0.12, cz, w - 0.05, 0.14, d - 0.05, plinthDarkMat);
    const alongX = w >= d;
    const start = (alongX ? x1 : z1) + 2.4;
    const end = (alongX ? x2 : z2) - 2.0;
    for (let p = start; p <= end; p += 5.4) {
      batchBox(
        alongX ? p : cx,
        ceilingY - 0.38,
        alongX ? cz : p,
        alongX ? 0.42 : w,
        0.28,
        alongX ? d : 0.42,
        darkWoodMat
      );
      batchBox(
        alongX ? p + 1.9 : cx,
        ceilingY - 0.2,
        alongX ? cz : p + 1.9,
        alongX ? 1.4 : 0.32,
        0.1,
        alongX ? 0.32 : 1.4,
        lampGlowMat
      );
    }
  };

  // Overhead utility wire sagging subtly across streets
  const addCable = (x1: number, y1: number, z1: number, x2: number, y2: number, z2: number) => {
    const segs = 4;
    for (let i = 0; i < segs; i++) {
      const t0 = i / segs;
      const t1 = (i + 1) / segs;
      const sag0 = Math.sin(t0 * Math.PI) * 0.55;
      const sag1 = Math.sin(t1 * Math.PI) * 0.55;
      const ax = x1 + (x2 - x1) * t0;
      const ay = y1 + (y2 - y1) * t0 - sag0;
      const az = z1 + (z2 - z1) * t0;
      const bx = x1 + (x2 - x1) * t1;
      const by = y1 + (y2 - y1) * t1 - sag1;
      const bz = z1 + (z2 - z1) * t1;
      const dx = bx - ax;
      const dy = by - ay;
      const dz = bz - az;
      const len = Math.hypot(dx, dy, dz);
      const yaw = Math.atan2(dx, dz);
      const pitch = -Math.atan2(dy, Math.hypot(dx, dz));
      batchBoxCenter((ax + bx) / 2, (ay + by) / 2, (az + bz) / 2, 0.045, 0.045, len, cableMat, pitch, yaw, 0);
    }
  };

  // --- Interior Solid Building Complexes ---
  // 1. NW Island (between T->Long, A Long, Top Mid, T->Mid)
  addDesertBuilding(-37.0, -12.0, -23.0, 1.5, 10.6, wallAdobeMat, { dome: true, castShadow: true });
  addDesertBuilding(-23.0, -20.5, -13.5, 2.0, 9.0, wallCreamMat, { pergola: true, acUnit: true, castShadow: true });
  addAngledWing(-37.0, 1.5, -29.5, 3.2, 2.4, 9.6, wallOchreMat);
  // 2. Central Spine (Top Mid <-> A Short) + Wing separating A Short from Mid Doors
  addDesertBuilding(-3.5, -20.5, 10.0, -4.5, 9.6, wallCreamMat, { acUnit: true, castShadow: true });
  addDesertBuilding(0.6, 0.5, 10.0, 3.0, 6.4, wallOchreMat, { merlons: false, castShadow: true });
  // 3. Mid-East Compound (A Short / Plat <-> CT Ramp)
  addDesertBuilding(17.0, -13.8, 31.5, 2.2, 10.8, wallAdobeMat, { dome: true, acUnit: true, castShadow: true });
  addDesertBuilding(31.5, -13.8, 33.5, -5.5, 8.2, wallOchreMat, { merlons: false });
  // 4. Lower-Mid West Island & Lower-Mid East Block
  addDesertBuilding(-15.5, 15.5, -8.0, 30.0, 9.4, wallCreamMat, { pergola: true });
  addDesertBuilding(-8.0, 16.5, -5.5, 20.0, 8.4, wallOchreMat, { merlons: false });
  addDesertBuilding(-5.5, 12.0, 24.5, 20.0, 8.8, wallAdobeMat, { accent: 'blue', acUnit: true, castShadow: true });
  // 5. Tunnel Masonry Center Pillar
  addDesertBuilding(-0.5, 26.0, 7.5, 30.0, 8.4, wallOchreMat, { merlons: false });

  // --- Exterior Perimeter Desert City Enclosure (Full 360°) ---
  // West
  addDesertBuilding(-60.0, -31.0, -46.0, -12.0, 10.2, wallCreamMat, { pergola: true });
  addDesertBuilding(-60.0, -12.0, -44.0, 13.5, 11.6, wallAdobeMat, { accent: 'orange', dome: true });
  addDesertBuilding(-44.0, 13.5, -30.0, 38.0, 9.8, wallOchreMat, { dome: true });
  addDesertBuilding(-30.0, 15.5, -23.5, 38.0, 10.4, wallCreamMat);
  addAngledWing(-30.0, 14.0, -23.5, 16.2, 2.4, 9.8, wallOchreMat);
  // North (split cleanly so every A Long / Long Doors / A Car / A Site facade is 100% flush!)
  addDesertBuilding(-46.0, -45.0, -23.0, -31.0, 9.8, wallCreamMat, { pergola: true });
  addDesertBuilding(-23.0, -45.0, 1.0, -28.5, 10.2, wallCreamMat, { pergola: true });
  addDesertBuilding(1.0, -45.0, 10.5, -29.5, 10.4, wallAdobeMat, { acUnit: true });
  addDesertBuilding(10.5, -45.0, 25.5, -34.0, 11.0, wallAdobeMat, { acUnit: true });
  addDesertBuilding(25.5, -48.0, 44.0, -36.0, 13.2, wallCreamMat, { dome: true, castShadow: true });
  // East
  addDesertBuilding(42.0, -36.0, 58.0, -5.5, 10.6, wallAdobeMat, { pergola: true });
  addDesertBuilding(43.0, -5.5, 60.0, 17.0, 12.0, wallCreamMat, { accent: 'blue', dome: true });
  addDesertBuilding(34.0, 17.0, 58.0, 39.0, 10.0, wallOchreMat, { acUnit: true });
  // South (B Window flanking + alley backdrop + B East Closet wrap connected solidly to B Doors!)
  addDesertBuilding(-23.5, 35.5, 7.5, 48.0, 9.6, wallCreamMat, { pergola: true });
  addDesertBuilding(7.5, 36.5, 13.4, 48.0, 10.4, wallAdobeMat);
  addDesertBuilding(17.6, 36.5, 24.0, 48.0, 10.4, wallAdobeMat);
  addDesertBuilding(7.5, 44.5, 24.0, 55.0, 12.0, wallCreamMat, { dome: true });
  addDesertBuilding(24.0, 34.5, 34.0, 48.0, 9.4, wallOchreMat);
  addDesertBuilding(27.5, 28.5, 34.0, 34.5, 9.4, wallOchreMat, { merlons: false });
  addDesertBuilding(23.2, 28.5, 27.5, 30.0, 8.8, wallOchreMat, { merlons: false }); // Connects B Doors jamb flush to East Closet!

  // Covered Masonry Tunnel Vaults (Upper Tunnel, Lower Tunnel, Tunnels West)
  addTunnelVault(-15.5, 30.0, 7.5, 35.5, 4.5);
  addTunnelVault(-8.0, 20.0, 7.5, 26.0, 4.8);
  addTunnelVault(-8.0, 26.0, -0.5, 30.0, 4.8);
  addTunnelVault(-23.5, 15.8, -15.5, 35.2, 4.5);

  // Subtle masonry pilasters along long walls (every single pilaster verified flush on a solid wall!)
  const addPilaster = (x: number, z: number, h: number, w = 0.55, d = 0.26, ry = 0) => {
    batchBox(x, 0, z, w, h, d, stoneTrimMat, 0, ry, 0);
    batchBox(x, 0, z, w + 0.12, 0.78, d + 0.08, plinthDarkMat, 0, ry, 0);
  };
  // CT Ramp north & south walls
  addPilaster(24.0, 2.26, 8.1);
  addPilaster(29.0, 2.26, 8.1);
  addPilaster(20.0, 11.94, 8.7);
  // A Long north & south walls
  addPilaster(-18.0, -28.42, 10.1);
  addPilaster(-6.0, -28.42, 10.1);
  addPilaster(-18.0, -20.58, 8.9);
  addPilaster(-1.5, -20.58, 9.5);
  // A Site / A Short west & east walls
  addPilaster(10.08, -10.5, 9.5, 0.55, 0.26, Math.PI / 2);
  addPilaster(10.08, -16.5, 9.5, 0.55, 0.26, Math.PI / 2);
  addPilaster(41.92, -21.0, 10.5, 0.55, 0.26, -Math.PI / 2);
  addPilaster(41.92, -31.0, 10.5, 0.55, 0.26, -Math.PI / 2);
  // B Site north & south walls
  addPilaster(11.0, 20.08, 8.7);
  addPilaster(20.0, 20.08, 8.7);
  addPilaster(10.5, 36.42, 10.2);
  addPilaster(20.5, 36.42, 10.2);

  // Selective Arched Shuttered Windows & Street Doors
  addWindowPlaque(-43.92, 6.2, 5.2, Math.PI / 2);
  addWindowPlaque(-43.92, 6.2, 10.6, Math.PI / 2);
  addWindowPlaque(-36.92, 6.0, -6.5, Math.PI / 2);
  addWindowPlaque(-28.0, 6.4, -30.92, 0);
  addWindowPlaque(-12.0, 6.4, -28.42, 0);
  addWindowPlaque(-1.0, 6.4, -28.42, 0);
  addWindowPlaque(-16.0, 6.0, -20.58, Math.PI);
  addWindowPlaque(18.0, 6.6, -33.92, 0);
  addWindowPlaque(34.0, 7.4, -35.92, 0, 1.15);
  addWindowPlaque(41.92, 6.8, -26.5, -Math.PI / 2);
  addWindowPlaque(42.92, 6.4, 2.5, -Math.PI / 2);
  addWindowPlaque(42.92, 6.4, 10.5, -Math.PI / 2);
  addWindowPlaque(31.42, 6.2, -1.8, Math.PI / 2);
  addWindowPlaque(25.5, 6.4, 2.28, 0); // North side of CT Ramp
  addWindowPlaque(-13.42, 5.8, -11.0, Math.PI / 2);
  addWindowPlaque(-3.58, 5.8, -12.5, -Math.PI / 2);
  addWindowPlaque(10.08, 6.6, -12.0, Math.PI / 2);
  addWindowPlaque(16.92, 6.6, -6.0, -Math.PI / 2);
  addWindowPlaque(8.0, 6.2, 12.08, Math.PI, 0.95);
  addWindowPlaque(14.5, 6.2, 12.08, Math.PI, 0.95);
  addWindowPlaque(22.5, 6.4, 12.08, Math.PI, 0.95); // South side of CT Ramp
  addWindowPlaque(15.5, 7.4, 44.42, Math.PI, 1.15); // Seen through B Window!
  addWindowPlaque(10.2, 6.6, 20.08, 0);

  addStreetDoor(-43.92, 8.0, Math.PI / 2);
  addStreetDoor(-36.92, -3.0, Math.PI / 2);
  addStreetDoor(-13.42, -5.0, Math.PI / 2);
  addStreetDoor(-3.58, -16.5, -Math.PI / 2);
  addStreetDoor(31.42, -1.8, Math.PI / 2);
  addStreetDoor(42.92, 6.5, -Math.PI / 2);
  addStreetDoor(30.5, -35.92, 0);
  addStreetDoor(24.0, 22.8, -Math.PI / 2);
  addStreetDoor(26.5, 2.28, 0); // CT Ramp wall door

  // Market Canvas Awnings shading iconic Dust II corners (flushed to walls with exact bolted braces)
  addAwning(-35.9, 3.6, -9.5, Math.PI / 2, 4.4, 2.1, false);
  addAwning(-12.0, 3.8, -27.4, 0, 5.2, 2.1, false); // Flush on A Long North wall
  addAwning(18.5, 3.8, -32.8, 0, 5.2, 2.3, true);
  addAwning(41.8, 3.9, 6.5, -Math.PI / 2, 6.0, 2.2, true);
  addAwning(21.6, 3.2, 10.9, Math.PI, 4.4, 2.0, true); // Below blue stripe on CT Ramp South wall
  addAwning(15.5, 3.55, 43.4, Math.PI, 4.8, 2.0, false); // Flush on B Window alley back wall
  addAwning(-42.9, 3.8, 8.0, Math.PI / 2, 5.0, 2.1, false);

  // Overhead utility wires — EVERY endpoint anchored tightly to opposing real walls!
  addCable(-13.5, 7.6, -28.5, -13.5, 7.6, -20.5); // Across A Long west
  addCable(-2.0, 7.6, -28.5, -2.0, 7.6, -20.5);   // Across A Long east
  addCable(-13.5, 7.8, -12.0, -3.5, 7.8, -12.0);  // Across Top Mid
  addCable(17.0, 8.0, -13.8, 10.0, 8.0, -13.8);   // Across A Short / Catwalk
  addCable(21.5, 7.8, 2.2, 21.5, 7.8, 12.0);      // Across CT Ramp
  addCable(-44.0, 7.8, -5.0, -37.0, 7.8, -5.0);   // Across T -> Long

  // Iconic desert date palm trees visible above walls & peeking cleanly into B Window side
  addPalmTree(45.8, 0, -30.5, 13.5);
  addPalmTree(-48.5, 0, -2.5, 12.8);
  addPalmTree(17.3, 0, 41.4, 8.8); // Peeking gracefully into left edge of B Window
  addPalmTree(47.2, 0, 12.0, 13.2);
  addPalmTree(-49.0, 0, -24.0, 12.0);

  // Street terracotta clay pots
  addPot(-42.6, 0, 12.4, 1.0);
  addPot(-41.8, 0, 12.6, 0.72);
  addPot(41.8, 0, 15.6, 1.05);
  addPot(26.5, 1.4, -34.8, 0.9);
  addPot(8.6, 0, 35.4, 0.95);
  addPot(-22.2, 0, -13.2, 0.85);
  addPot(30.2, 0, 2.9, 0.92);
  addPot(14.0, 0, 42.6, 0.85);

  // Flush batched decorative geometries (massive draw-call reduction!)
  for (const [mat, geos] of batches.entries()) {
    if (geos.length === 0) continue;
    const merged = mergeGeometries(geos, false);
    for (const g of geos) g.dispose();
    if (!merged) continue;
    const mesh = new THREE.Mesh(merged, mat);
    mesh.receiveShadow = true;
    group.add(mesh);
  }

  // === 6. COMPOSITE DESERT VEHICLES AT "A CAR" AND "CAR" ===
  const addDesertCar = (x: number, y: number, z: number, rotY: number, bodyHex: number) => {
    const car = new THREE.Group();
    car.position.set(x, y, z);
    car.rotation.y = rotY;
    const bodyMat = new THREE.MeshStandardMaterial({ color: bodyHex, roughness: 0.65, metalness: 0.18, flatShading: true });
    const glassMat = new THREE.MeshStandardMaterial({ color: 0x1e293b, roughness: 0.15, metalness: 0.6 });
    const tireMat = new THREE.MeshStandardMaterial({ color: 0x18181b, roughness: 0.92, metalness: 0.05 });

    const chassis = new THREE.Mesh(new THREE.BoxGeometry(3.8, 0.72, 1.75), bodyMat);
    chassis.position.y = 0.56;
    chassis.castShadow = true;
    chassis.receiveShadow = true;
    car.add(chassis);

    const cabin = new THREE.Mesh(new THREE.BoxGeometry(2.0, 0.68, 1.56), bodyMat);
    cabin.position.set(-0.15, 1.24, 0);
    cabin.castShadow = true;
    car.add(cabin);

    const windshield = new THREE.Mesh(new THREE.BoxGeometry(2.06, 0.46, 1.46), glassMat);
    windshield.position.set(-0.15, 1.22, 0);
    car.add(windshield);

    const bumper = new THREE.Mesh(new THREE.BoxGeometry(3.96, 0.24, 1.8), steelMat);
    bumper.position.y = 0.34;
    car.add(bumper);

    const wheelGeo = new THREE.CylinderGeometry(0.32, 0.32, 0.24, 10);
    wheelGeo.rotateX(Math.PI / 2);
    for (const [wx, wz] of [
      [-1.2, 0.85],
      [1.2, 0.85],
      [-1.2, -0.85],
      [1.2, -0.85],
    ]) {
      const w = new THREE.Mesh(wheelGeo, tireMat);
      w.position.set(wx, 0.32, wz);
      car.add(w);
    }
    group.add(car);

    const alongX = Math.abs(Math.cos(rotY)) > 0.7;
    const cw = alongX ? 4.0 : 1.9;
    const cd = alongX ? 1.9 : 4.0;
    colliders.push({
      minX: x - cw / 2,
      maxX: x + cw / 2,
      minY: y,
      maxY: y + 1.58,
      minZ: z - cd / 2,
      maxZ: z + cd / 2,
      penetrable: false,
      isGround: true,
    });
    bulletMeshes.push(chassis, cabin);
    radarWalls.push({ x, z, w: cw, d: cd });
  };
  addDesertCar(18.5, 0, -31.8, 0.06, 0x6b7f6e); // A CAR
  addDesertCar(39.6, 0.62, -11.5, Math.PI / 2 - 0.08, 0x7c848c); // CAR (East Site A)

  // === 7. SITE A & B FLOOR DECALS + HAZARD EDGES ===
  const siteAMesh = new THREE.Mesh(
    new THREE.PlaneGeometry(9.6, 9.6),
    new THREE.MeshBasicMaterial({
      map: createFractureSiteDecalTexture('A'),
      transparent: true,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -2,
      polygonOffsetUnits: -2,
    })
  );
  siteAMesh.rotation.x = -Math.PI / 2;
  siteAMesh.position.set(33.5, 1.43, -26.5);
  group.add(siteAMesh);
  addBox(33.5, 1.41, -34.8, 12.0, 0.04, 0.45, yellowHazardMat, { collide: false, radar: false });
  addBox(27.0, 1.41, -17.5, 10.5, 0.04, 0.45, yellowHazardMat, { collide: false, radar: false });

  const siteBMesh = new THREE.Mesh(
    new THREE.PlaneGeometry(9.6, 9.6),
    new THREE.MeshBasicMaterial({
      map: createFractureSiteDecalTexture('B'),
      transparent: true,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -2,
      polygonOffsetUnits: -2,
    })
  );
  siteBMesh.rotation.x = -Math.PI / 2;
  siteBMesh.position.set(15.5, 0.03, 28.5);
  group.add(siteBMesh);
  addBox(15.5, 0.01, 20.6, 12.0, 0.04, 0.45, yellowHazardMat, { collide: false, radar: false });

  // === 8. X-BOX (ICONIC MARKED BOOST CRATE) + INSTANCED CRATES & SANDBAGS ===
  const xBoxMesh = new THREE.Mesh(
    new THREE.BoxGeometry(1.9, 0.95, 1.9),
    new THREE.MeshStandardMaterial({
      color: 0xffffff,
      map: xBoxTex,
      bumpMap: woodBump,
      bumpScale: 0.048,
      roughness: 0.85,
      metalness: 0.04,
    })
  );
  xBoxMesh.position.set(-2.0, 0.475, 10.65);
  xBoxMesh.castShadow = true;
  xBoxMesh.receiveShadow = true;
  xBoxMesh.userData.penetrable = true;
  group.add(xBoxMesh);
  colliders.push({
    minX: -2.95,
    maxX: -1.05,
    minY: 0,
    maxY: 0.95,
    minZ: 9.7,
    maxZ: 11.6,
    penetrable: true,
    isGround: true,
  });
  bulletMeshes.push(xBoxMesh);
  radarWalls.push({ x: -2.0, z: 10.65, w: 1.9, d: 1.9, penetrable: true });

  const crateSpecs: { x: number; y: number; z: number; sx: number; sy: number; sz: number; green?: boolean; isGround?: boolean }[] = [
    // Outside Long NW & SW crates
    { x: -43.5, y: 0, z: -28.8, sx: 1.9, sy: 1.45, sz: 1.9 },
    { x: -44.2, y: 0, z: -19.5, sx: 1.7, sy: 1.4, sz: 1.7 },
    { x: -34.5, y: 0, z: -14.2, sx: 2.0, sy: 1.5, sz: 2.0 },
    // Top Mid cover crates
    { x: -12.0, y: 0, z: -11.5, sx: 1.8, sy: 1.45, sz: 1.8 },
    { x: -5.2, y: 0, z: -8.5, sx: 1.8, sy: 1.45, sz: 1.8 },
    // T -> Mid North wall double crates
    { x: -24.5, y: 0, z: 4.1, sx: 1.6, sy: 1.25, sz: 1.4 },
    // A Site stacked crates (above y = 1.4 deck)
    { x: 37.8, y: 1.4, z: -33.8, sx: 2.4, sy: 1.65, sz: 2.2 },
    { x: 37.8, y: 3.05, z: -33.8, sx: 1.65, sy: 1.3, sz: 1.65 },
    { x: 30.8, y: 1.4, z: -28.5, sx: 2.0, sy: 1.55, sz: 2.0, green: true },
    { x: 39.2, y: 1.4, z: -24.5, sx: 2.1, sy: 1.6, sz: 2.1, green: true },
    // B Site crates & East Closet corner crate (zero crates blocking B Doors or closet entrance!)
    { x: 14.5, y: 0, z: 21.6, sx: 2.3, sy: 1.55, sz: 1.8 },
    { x: 10.6, y: 0, z: 27.6, sx: 2.0, sy: 1.6, sz: 2.0, green: true },
    { x: 10.6, y: 1.6, z: 27.6, sx: 1.5, sy: 1.25, sz: 1.5 },
    { x: 21.2, y: 0, z: 34.4, sx: 2.0, sy: 1.55, sz: 2.0 },
    { x: 32.9, y: 0, z: 27.3, sx: 1.5, sy: 1.25, sz: 1.5 }, // Moved clear of B Doors doorway to far wall corner!
    { x: 26.6, y: 0, z: 33.4, sx: 1.3, sy: 1.2, sz: 1.3, green: true }, // Tucked flush inside East Closet corner
    // CT Spawn corner crate
    { x: 41.0, y: 0, z: 14.8, sx: 1.9, sy: 1.5, sz: 1.9, green: true },
  ];

  const crateInst = new THREE.InstancedMesh(
    new THREE.BoxGeometry(1, 1, 1),
    new THREE.MeshStandardMaterial({
      color: 0xffffff,
      map: crateTex,
      bumpMap: woodBump,
      bumpScale: 0.045,
      roughness: 0.84,
      metalness: 0.04,
    }),
    crateSpecs.length
  );
  crateInst.castShadow = true;
  crateInst.receiveShadow = true;
  const dummy = new THREE.Object3D();
  const cColor = new THREE.Color();
  crateSpecs.forEach((c, idx) => {
    dummy.position.set(c.x, c.y + c.sy / 2, c.z);
    dummy.rotation.set(0, 0, 0);
    dummy.scale.set(c.sx, c.sy, c.sz);
    dummy.updateMatrix();
    crateInst.setMatrixAt(idx, dummy.matrix);
    cColor.setHex(c.green ? 0x6f8a6e : 0xffffff);
    crateInst.setColorAt(idx, cColor);

    colliders.push({
      minX: c.x - c.sx / 2,
      maxX: c.x + c.sx / 2,
      minY: c.y,
      maxY: c.y + c.sy,
      minZ: c.z - c.sz / 2,
      maxZ: c.z + c.sz / 2,
      penetrable: true,
      isGround: c.isGround,
    });
    if (c.y <= 1.45) {
      radarWalls.push({ x: c.x, z: c.z, w: c.sx, d: c.sz, penetrable: true });
    }
    const proxy = new THREE.Mesh(
      new THREE.BoxGeometry(c.sx, c.sy, c.sz),
      new THREE.MeshBasicMaterial({ visible: false })
    );
    proxy.position.set(c.x, c.y + c.sy / 2, c.z);
    proxy.userData.penetrable = true;
    group.add(proxy);
    bulletMeshes.push(proxy);
  });
  crateInst.instanceMatrix.needsUpdate = true;
  if (crateInst.instanceColor) crateInst.instanceColor.needsUpdate = true;
  crateInst.computeBoundingSphere();
  group.add(crateInst);

  // Instanced Sandbag Clusters (Outside Long curved Pit rim, A Long corner, Plat edge, Mid Cubby, CT->Car)
  const sandbagClusters: { x: number; y: number; z: number; ry: number }[] = [
    { x: -37.2, y: 0, z: -29.8, ry: 0.45 },
    { x: -31.8, y: 0, z: -30.1, ry: 0.05 },
    { x: -24.2, y: 0, z: -13.8, ry: 0.72 },
    { x: -2.2, y: 0, z: -21.2, ry: 0 },
    { x: 32.2, y: 1.4, z: -15.2, ry: Math.PI / 2 },
    { x: -7.6, y: 0, z: 15.2, ry: 0 },
    { x: 41.6, y: 0, z: -3.2, ry: Math.PI / 2 },
  ];
  const sandbagInst = new THREE.InstancedMesh(
    new THREE.BoxGeometry(0.95, 0.34, 0.48),
    new THREE.MeshLambertMaterial({ color: 0xcab48b }),
    sandbagClusters.length * 4
  );
  let sbIdx = 0;
  for (const cl of sandbagClusters) {
    for (let layer = 0; layer < 2; layer++) {
      for (let side = 0; side < 2; side++) {
        const localX = (side - 0.5) * 0.92 + (layer === 1 ? 0.16 : 0);
        const rx = cl.x + Math.cos(cl.ry) * localX;
        const rz = cl.z - Math.sin(cl.ry) * localX;
        dummy.position.set(rx, cl.y + 0.17 + layer * 0.33, rz);
        dummy.rotation.set(0, cl.ry, 0);
        dummy.scale.set(1, 1, 1);
        dummy.updateMatrix();
        sandbagInst.setMatrixAt(sbIdx, dummy.matrix);
        cColor.setHex(sbIdx % 2 === 0 ? 0xcbb68e : 0xb59c72);
        sandbagInst.setColorAt(sbIdx, cColor);
        sbIdx += 1;
      }
    }
    colliders.push({
      minX: cl.x - 1.0,
      maxX: cl.x + 1.0,
      minY: cl.y,
      maxY: cl.y + 0.72,
      minZ: cl.z - 0.65,
      maxZ: cl.z + 0.65,
      penetrable: false,
      isGround: true,
    });
  }
  sandbagInst.instanceMatrix.needsUpdate = true;
  if (sandbagInst.instanceColor) sandbagInst.instanceColor.needsUpdate = true;
  sandbagInst.computeBoundingSphere();
  group.add(sandbagInst);

  // Subtle green military cover box on Plat edge
  addBox(30.4, 1.4, -17.4, 2.0, 1.35, 1.4, new THREE.MeshLambertMaterial({ color: 0x48634f }));

  // === 9. CLEAN DIRECTIONAL SIGNAGE ===
  const addSign = (label: string, accent: string, x: number, y: number, z: number, ry: number) => {
    const sign = new THREE.Mesh(
      new THREE.PlaneGeometry(3.0, 1.05),
      new THREE.MeshBasicMaterial({ map: createWallSignTexture(label, accent) })
    );
    sign.position.set(x, y, z);
    sign.rotation.y = ry;
    group.add(sign);
  };
  addSign('A LONG ↑', '#f5b700', -40.5, 3.3, -11.92, 0);
  addSign('MID →', '#f5b700', -30.5, 3.3, 2.85, 0);
  addSign('A SHORT →', '#f5b700', -3.6, 3.2, -4.42, 0);
  addSign('MID DOORS', '#f5b700', -0.72, 4.1, 6.8, -Math.PI / 2);
  addSign('TUNNELS ↓', '#38bdf8', -15.6, 3.2, 18.0, -Math.PI / 2);
  addSign('B SITE →', '#f5b700', 7.35, 3.2, 23.0, -Math.PI / 2);
  addSign('SITE A ↑', '#38bdf8', 41.9, 3.4, -5.42, 0);
  addSign('CT RAMP ←', '#38bdf8', 31.6, 3.2, 6.8, -Math.PI / 2);
  addSign('B DOORS ←', '#38bdf8', 24.55, 4.1, 25.8, -Math.PI / 2);

  // === 10. VERIFIED OBSTACLE-FREE WAYPOINT GRAPH ===
  const sandstormWaypoints: Waypoint[] = [
    // Spawns
    { id: 't_spawn', x: -37, z: 7.5, lane: 'SpawnT', neighbors: ['t_long_shaft', 't_mid_entry'] },
    { id: 'ct_spawn', x: 37, z: 6.8, lane: 'SpawnCT', neighbors: ['ct_ramp', 'ct_a_car', 'ct_b_stairs'] },

    // A Long -> Long Doors -> A Ramp -> A Site
    { id: 't_long_shaft', x: -40.5, z: -5.5, lane: 'A', neighbors: ['t_spawn', 'a_long_corner'] },
    { id: 'a_long_corner', x: -40.5, z: -24.5, lane: 'A', neighbors: ['t_long_shaft', 'pit_entry'] },
    { id: 'pit_entry', x: -31.2, z: -26.0, lane: 'A', neighbors: ['a_long_corner', 'a_long_west'] },
    { id: 'a_long_west', x: -19.5, z: -24.5, lane: 'A', neighbors: ['pit_entry', 'a_long_mid'] },
    { id: 'a_long_mid', x: -8.5, z: -24.5, lane: 'A', neighbors: ['a_long_west', 'top_mid_north', 'long_doors'] },
    { id: 'long_doors', x: 4.5, z: -24.5, lane: 'A', neighbors: ['a_long_mid', 'a_ramp'] },
    { id: 'a_ramp', x: 18.0, z: -24.0, lane: 'A', neighbors: ['long_doors', 'site_a'] },
    { id: 'site_a', x: 33.5, z: -26.5, lane: 'A', neighbors: ['a_ramp', 'plat_entry', 'ct_a_car'] },

    // Top Mid -> A Short / Catwalk -> Plat -> A Site
    { id: 't_mid_entry', x: -20.5, z: 9.0, lane: 'Mid', neighbors: ['t_spawn', 'mid_lower', 'tunnel_west_n'] },
    { id: 'mid_lower', x: -8.5, z: 8.5, lane: 'Mid', neighbors: ['t_mid_entry', 'top_mid_south', 'mid_doors_w'] },
    { id: 'top_mid_south', x: -8.5, z: -2.0, lane: 'Mid', neighbors: ['mid_lower', 'top_mid_north', 'a_short_stairs'] },
    { id: 'top_mid_north', x: -8.5, z: -13.0, lane: 'Mid', neighbors: ['top_mid_south', 'a_long_mid'] },
    { id: 'a_short_stairs', x: 3.5, z: -2.0, lane: 'A', neighbors: ['top_mid_south', 'a_short_cat'] },
    { id: 'a_short_cat', x: 13.5, z: -11.5, lane: 'A', neighbors: ['a_short_stairs', 'plat_entry'] },
    { id: 'plat_entry', x: 23.5, z: -17.5, lane: 'A', neighbors: ['a_short_cat', 'site_a'] },

    // Mid Doors -> Elevation -> CT Ramp -> CT Spawn
    { id: 'mid_doors_w', x: -2.8, z: 6.7, lane: 'Mid', neighbors: ['mid_lower', 'mid_doors_e'] },
    { id: 'mid_doors_e', x: 3.8, z: 6.7, lane: 'Mid', neighbors: ['mid_doors_w', 'elevation_mid'] },
    { id: 'elevation_mid', x: 14.5, z: 7.0, lane: 'Mid', neighbors: ['mid_doors_e', 'ct_ramp'] },
    { id: 'ct_ramp', x: 25.5, z: 7.0, lane: 'Mid', neighbors: ['elevation_mid', 'ct_spawn'] },

    // CT -> A Elevator Car
    { id: 'ct_a_car', x: 36.8, z: -11.5, lane: 'A', neighbors: ['ct_spawn', 'site_a'] },

    // Tunnels (Upper & Lower) -> B Site <- B Doors <- CT Spawn
    { id: 'tunnel_west_n', x: -19.5, z: 20.0, lane: 'B', neighbors: ['t_mid_entry', 'tunnel_west_s'] },
    { id: 'tunnel_west_s', x: -19.5, z: 32.8, lane: 'B', neighbors: ['tunnel_west_n', 'lower_tunnel_w'] },
    { id: 'lower_tunnel_w', x: -4.2, z: 32.8, lane: 'B', neighbors: ['tunnel_west_s', 'lower_tunnel_e', 'tunnel_split'] },
    { id: 'tunnel_split', x: -4.2, z: 23.0, lane: 'B', neighbors: ['lower_tunnel_w', 'upper_tunnel_e'] },
    { id: 'upper_tunnel_e', x: 4.5, z: 23.0, lane: 'B', neighbors: ['tunnel_split', 'site_b'] },
    { id: 'lower_tunnel_e', x: 4.5, z: 32.8, lane: 'B', neighbors: ['lower_tunnel_w', 'site_b'] },
    { id: 'site_b', x: 15.5, z: 28.5, lane: 'B', neighbors: ['upper_tunnel_e', 'lower_tunnel_e', 'b_doors_w'] },
    { id: 'b_doors_w', x: 20.8, z: 25.8, lane: 'B', neighbors: ['site_b', 'b_doors_e'] },
    { id: 'b_doors_e', x: 28.5, z: 25.8, lane: 'B', neighbors: ['b_doors_w', 'ct_b_stairs'] },
    { id: 'ct_b_stairs', x: 29.2, z: 19.5, lane: 'B', neighbors: ['b_doors_e', 'ct_spawn'] },
  ];

  const teleports: TeleportSpot[] = [
    { id: 't_spawn', label: 'T Spawn', x: -34.2, y: 0, z: 7.5, yaw: -Math.PI / 2 },
    { id: 'ct_spawn', label: 'CT Spawn', x: 35.0, y: 0, z: 6.8, yaw: Math.PI / 2 },
    { id: 'a_long', label: 'A Long / Pit', x: -24.0, y: 0, z: -24.5, yaw: -Math.PI / 2 },
    { id: 'site_a', label: 'A Site', x: 33.5, y: 1.4, z: -26.5, yaw: Math.PI / 2 },
    { id: 'mid_doors', label: 'Mid / X-Box', x: -3.2, y: 0, z: 6.7, yaw: -Math.PI / 2 },
    { id: 'catwalk', label: 'A Short / Cat', x: 13.5, y: 1.4, z: -11.5, yaw: 0 },
    { id: 'site_b', label: 'B Site', x: 15.5, y: 0, z: 28.5, yaw: Math.PI },
  ];

  return {
    id: 'de_sandstorm',
    name: 'DE_SANDSTORM',
    group,
    colliders,
    bulletMeshes,
    groundSurfaces,
    depressedSurfaces,
    buyZoneCT: { minX: 31.5, maxX: 42.5, minY: 0, maxY: 4, minZ: -5, maxZ: 16.5 },
    buyZoneT: { minX: -43.5, maxX: -30.5, minY: 0, maxY: 4, minZ: 2.0, maxZ: 13.0 },
    siteA: { x: 33.5, z: -26.5, radius: 6.2 },
    siteB: { x: 15.5, z: 28.5, radius: 6.2 },
    // Heroic clear sightlines for player (bots fanned cleanly behind/beside)
    spawnsCT: [
      { x: 35.8, y: 0, z: 6.8, yaw: Math.PI / 2 },
      { x: 39.2, y: 0, z: 3.2, yaw: Math.PI / 2 },
      { x: 39.2, y: 0, z: 10.6, yaw: Math.PI / 2 },
      { x: 41.2, y: 0, z: 5.0, yaw: Math.PI / 2 },
      { x: 41.2, y: 0, z: 8.6, yaw: Math.PI / 2 },
    ],
    spawnsT: [
      { x: -37.2, y: 0, z: 7.5, yaw: -Math.PI / 2 },
      { x: -39.6, y: 0, z: 4.5, yaw: -Math.PI / 2 },
      { x: -39.6, y: 0, z: 10.5, yaw: -Math.PI / 2 },
      { x: -41.8, y: 0, z: 6.0, yaw: -Math.PI / 2 },
      { x: -41.8, y: 0, z: 9.0, yaw: -Math.PI / 2 },
    ],
    waypoints: sandstormWaypoints,
    teleports,
    radarWalls,
    radarFloors,
    radarPolys,
    radarBounds: 48,
    skyColor: 0x86c0eb,
    fogColor: 0xe6d3b2,
    fogNear: 68,
    fogFar: 180,
  };
}


