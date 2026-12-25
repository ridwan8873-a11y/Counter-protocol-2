import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { BOT_NAMES_CT, BOT_NAMES_T, WEAPONS } from './data';
import { buildMap, type BuiltMap } from './maps';
import {
  buildAgentModel,
  buildViewModelArms,
  buildWeaponModel,
  createActorBadgeSprite,
  type AgentModelRefs,
} from './models';
import type {
  ActiveMultiplayerSession,
  MultiplayerRoom,
  NetConnectionMode,
  RoomMember,
  WireActorState,
  WireDamageEvent,
  WireKillFeedEvent,
  WirePacket,
  WireRespawnEvent,
  WireShotFxEvent,
  WireShotPacket,
  WireSnapshotPacket,
} from './net/netTypes';
import { subscribeRoomAndMembers, updateMemberStatus, updateRoomStatusAsHost } from './net/roomService';
import { WebRtcStarMesh } from './net/webrtcMesh';
import {
  BOMB_TIME_SEC,
  FREEZE_TIME_SEC,
  ROUND_TIME_SEC,
  START_MONEY,
  advanceMatchAfterRound,
  calculateRoundEndBonus,
  calculateSpread,
  calculateWeaponDamage,
  clampMoney,
  collidesWithAABB,
  computeBotDeathPose,
  computeBotLodTier,
  computeRatingDelta,
  computeSpatialAudio,
  evaluateArenaWinner,
  findNearestWaypoint,
  findWaypointPath,
  getBombBeepInterval,
  getBotDifficultyStats,
  getFlashIntensity,
  getFxCaps,
  getRankForRating,
  getSurfaceType,
  isSegmentClearAABB,
  pickRandomCTSetup,
  pickRandomTStrat,
  pointHitsAABB,
  resolveFloorHeight,
  sampleSprayPattern,
  validateShotFireRate,
  type TSidedStrat,
} from './rules';
import { soundManager } from './SoundPackManager';
import { createMuzzleFlashTexture, setMaxAnisotropy } from './textures';
import type {
  DamageIndicator,
  Difficulty,
  GameMode,
  GameSettings,
  HitZone,
  HudSnapshot,
  KillFeedEntry,
  MapId,
  RadarActor,
  RoundPhase,
  ScoreboardRow,
  SkinId,
  SoundKey,
  Team,
  TeleportSpot,
  WeaponId,
} from './types';

function detectSoftwareGl(): boolean {
  try {
    const gl = document.createElement('canvas').getContext('webgl2');
    if (!gl) return true;
    const ext = gl.getExtension('WEBGL_debug_renderer_info');
    const param = ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER;
    const gpu = String(gl.getParameter(param));
    gl.getExtension('WEBGL_lose_context')?.loseContext();
    return /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(gpu);
  } catch {
    return true;
  }
}

interface BotActor {
  id: string;
  name: string;
  team: Team;
  hp: number;
  armor: number;
  hasHelmet: boolean;
  alive: boolean;
  money: number;
  kills: number;
  deaths: number;
  x: number;
  y: number;
  z: number;
  yaw: number;
  weapon: WeaponId;
  hasC4: boolean;
  refs: AgentModelRefs;
  waypointId: string;
  nextWaypointId: string;
  fireCooldown: number;
  blindTimer: number;
  walkCycle: number;
  hitFlashTimer: number;
  respawnTimer: number;
  koTimer: number;
  plantProgress: number;
  defuseProgress: number;
  lanePreference: 'A' | 'Mid' | 'B';
  strafeSign: number;
  vx: number;
  vz: number;
  speed: number;
  recoilKick: number;
  strafeTimer: number;
  crouchBlend: number;
  idlePhase: number;
  prevWaypointId: string;
  goalWaypointId: string;
  stuckCheckTimer: number;
  lastCheckX: number;
  lastCheckZ: number;
  stuckCount: number;
  avoidTimer: number;
  avoidDir: 1 | -1;
  role: 'entry' | 'support' | 'lurk' | 'anchor' | 'rotator';
  rotateTimer: number;
  holdTimer: number;
  hasRotated: boolean;
  routePenaltyIds: Set<string>;
  muzzleTimer: number;
  reactionTimer: number;
  hadTarget: boolean;
  footstepAccum: number;
  investigatePos: { x: number; z: number } | null;
  investigateTimer: number;
  prevY: number;
  landDip: number;
  magAmmo: number;
  reloading: boolean;
  reloadTimer: number;
}

interface RemoteHumanActor {
  uid: string;
  name: string;
  isBot: boolean;
  team: Team;
  alive: boolean;
  hp: number;
  armor: number;
  hasHelmet: boolean;
  x: number;
  y: number;
  z: number;
  yaw: number;
  pitch: number;
  targetX: number;
  targetY: number;
  targetZ: number;
  targetYaw: number;
  crouch: boolean;
  crouchBlend: number;
  weapon: WeaponId;
  kills: number;
  deaths: number;
  pingMs: number;
  connectionMode: NetConnectionMode;
  refs: AgentModelRefs;
  walkCycle: number;
  muzzleTimer: number;
  recoilKick: number;
  hitFlashTimer: number;
  lastShotMs: number;
  respawnTimer: number;
  footstepAccum: number;
}

function dampAngle(current: number, target: number, lambda: number, dt: number): number {
  const diff = Math.atan2(Math.sin(target - current), Math.cos(target - current));
  return current + diff * (1 - Math.exp(-lambda * dt));
}

interface ActiveGrenade {
  type: 'smoke' | 'flash' | 'he' | 'molotov' | 'incendiary';
  ownerId: string;
  ownerTeam: Team;
  mesh: THREE.Group;
  pos: THREE.Vector3;
  vel: THREE.Vector3;
  fuse: number;
}

interface ActiveFireZone {
  pos: THREE.Vector3;
  radius: number;
  life: number;
  ownerId: string;
  ownerTeam: Team;
  group: THREE.Group;
  damageTick: number;
}

interface ActiveShell {
  mesh: THREE.Mesh;
  vel: THREE.Vector3;
  rotVel: THREE.Vector3;
  life: number;
}

interface ActiveSmoke {
  pos: THREE.Vector3;
  radius: number;
  life: number;
  group: THREE.Group;
}

interface ActiveParticle {
  mesh: THREE.Mesh;
  vel: THREE.Vector3;
  life: number;
  maxLife: number;
}

interface ActiveTracer {
  line: THREE.Line;
  life: number;
}

export interface MatchCallbacks {
  onHudUpdate: (snap: HudSnapshot) => void;
  onMissionEvent: (event: 'kill' | 'headshot' | 'bomb_action' | 'ak47_win') => void;
  onMatchFinish: (summary: {
    mode: GameMode;
    mapId: MapId;
    result: 'WIN' | 'LOSS' | 'DRAW';
    scoreCT: number;
    scoreT: number;
    playerTeam: Team;
    kills: number;
    deaths: number;
    headshots: number;
    plants: number;
    defuses: number;
    mvpCount: number;
    creditsEarned: number;
    xpEarned: number;
    ratingDelta: number;
  }) => void;
  onPauseRequest: () => void;
  onBuyToggleRequest: () => void;
}

const _vecA = new THREE.Vector3();
const _vecB = new THREE.Vector3();
const _vecC = new THREE.Vector3();
const _rayOrigin = new THREE.Vector3();
const _rayDir = new THREE.Vector3();
const _euler = new THREE.Euler(0, 0, 0, 'YXZ');

export class GameEngine {
  private container: HTMLElement;
  private renderer: THREE.WebGLRenderer;
  private scene: THREE.Scene;
  private camera: THREE.PerspectiveCamera;
  private isSoftwareGl: boolean;
  private frameId = 0;
  private disposed = false;
  private lastFrameMs = 0;
  private hudEmitAccum = 0;

  private map: BuiltMap;
  private mode: GameMode;
  private difficulty: Difficulty;
  private settings: GameSettings;
  private equippedSkins: Record<string, SkinId>;
  private callbacks: MatchCallbacks;

  // Match / Round State
  private paused = false;
  private matchOver = false;
  private phase: RoundPhase = 'freeze';
  private phaseTimer = FREEZE_TIME_SEC;
  private roundNumber = 1;
  private scoreCT = 0;
  private scoreT = 0;
  private lossStreakCT = 0;
  private lossStreakT = 0;
  private halftimeSwapped = false;
  private playerTeam: Team = 'CT';
  private bombPlanted = false;
  private bombTimer = BOMB_TIME_SEC;
  private bombSite: 'A' | 'B' | null = null;
  private bombPos = new THREE.Vector3();
  private bombMesh: THREE.Group;
  private bombBeepTimer = 0;
  private roundBanner: { title: string; subtitle: string; color: string } | null = null;
  private roundEndBannerTimer = 0;
  private roundHighlight: { id: number; title: string; subtitle: string; color: string } | null = null;
  private roundHighlightTimer = 0;
  private nextHighlightId = 1;
  private roundKillsMap = new Map<string, number>();
  private roundHeadshotsMap = new Map<string, number>();
  private roundFirstBloodDone = false;
  private roundPlanterId: string | null = null;
  private roundDefuserId: string | null = null;
  private playerRoundMultiKill = 0;
  private clutchEnemiesAtStart = 0;
  private initialRating = 1120;
  private roundTStrat: TSidedStrat = 'rush_a';
  private roundTargetSite: 'A' | 'B' = 'A';
  private roundFakeSite: 'A' | 'B' | null = null;

  // Player State
  private playerAlive = true;
  private playerPos = new THREE.Vector3(0, 0, 36);
  private playerVel = new THREE.Vector3();
  private playerYaw = 0;
  private playerPitch = 0;
  private playerGrounded = true;
  private playerCrouching = false;
  private playerHP = 100;
  private playerArmor = 0;
  private playerHasHelmet = false;
  private playerHasDefuseKit = false;
  private playerMoney = START_MONEY;
  private playerKills = 0;
  private playerDeaths = 0;
  private playerHeadshots = 0;
  private playerPlants = 0;
  private playerDefuses = 0;
  private playerMvps = 0;
  private playerRespawnTimer = 0;
  private playerUsedAkThisRound = false;
  private noclip = false;

  // Inventory & Weapons
  private activeSlot: 1 | 2 | 3 | 4 | 5 = 2;
  private prevSlot: 1 | 2 | 3 | 4 | 5 = 3;
  private primaryWeapon: WeaponId | null = null;
  private secondaryWeapon: WeaponId | null = 'usps';
  private hasC4 = false;
  private utilities: WeaponId[] = [];
  private activeUtilityIndex = 0;
  private ammoMap = new Map<WeaponId, { mag: number; reserve: number }>();
  private fireCooldown = 0;
  private reloading = false;
  private reloadTimer = 0;
  private reloadDuration = 1;
  private reloadMagOutPlayed = false;
  private reloadMagInPlayed = false;
  private reloadBoltPlayed = false;
  private boltCycleTimer = 0;
  private boltCycleDuration = 0.45;
  private vmKickAmount = 0;
  private scopeLevel: 0 | 1 | 2 = 0;
  private sprayIndex = 0;
  private sprayResetTimer = 0;
  private recoilPitch = 0;
  private recoilYaw = 0;
  private inspectTimer = 0;
  private knifeSwingTimer = 0;
  private weaponBobPhase = 0;
  private idleBreathPhase = 0;
  private currentEyeOffset = 1.62;
  private landingDip = 0;
  private cameraRoll = 0;
  private vmBobBlend = 0;
  private swayX = 0;
  private swayY = 0;
  private drawTimer = 0;
  private jumpBufferTimer = 0;
  private wasGrounded = true;
  private prevPlayerVelY = 0;
  private footstepAccum = 0;
  private plantDefuseProgress = 0;
  private plantDefuseActive = false;

  // Juice & Feedback
  private flashAlpha = 0;
  private damageFlash = 0;
  private killFlash = 0;
  private damageIndicators: DamageIndicator[] = [];
  private nextDamageId = 1;
  private hitMarker: 'none' | 'body' | 'head' | 'kill' = 'none';
  private hitMarkerTimer = 0;
  private radioCallout: { text: string; team: Team } | null = null;
  private radioTimer = 0;
  private defuseRadioSent = false;
  private spectateTargetId: string | null = null;
  private deathCamTimer = 0;
  private deathCamKillerPos = new THREE.Vector3();
  private trauma = 0;
  private hitstopTimer = 0;
  private killFeed: KillFeedEntry[] = [];
  private nextKillId = 1;

  // Viewmodel attached to camera
  private viewModelPivot: THREE.Group;
  private viewModelMesh: THREE.Group | null = null;
  private viewModelArms: THREE.Group | null = null;
  private viewModelMuzzle: THREE.Mesh;
  private viewModelMuzzleTimer = 0;
  private builtViewWeaponKey = '';

  // Entities & FX
  private bots: BotActor[] = [];
  private grenades: ActiveGrenade[] = [];
  private smokes: ActiveSmoke[] = [];
  private fireZones: ActiveFireZone[] = [];
  private shells: ActiveShell[] = [];
  private particles: ActiveParticle[] = [];
  private tracers: ActiveTracer[] = [];
  private bulletDecals: THREE.Mesh[] = [];
  private droppedWeapons: { id: number; weaponId: WeaponId; mesh: THREE.Group; x: number; z: number }[] = [];
  private nextDropId = 1;
  private contextLost = false;
  private lastPointerLockExit = 0;
  private isTouchPrimary =
    typeof window !== 'undefined' &&
    (window.matchMedia('(pointer: coarse)').matches || 'ontouchstart' in window);
  private raycaster = new THREE.Raycaster();
  private sharedParticleGeo = new THREE.BoxGeometry(0.11, 0.11, 0.11);
  private sharedSparkGeo = new THREE.BoxGeometry(0.055, 0.055, 0.055);
  private sharedSparkMat = new THREE.MeshBasicMaterial({ color: 0xfef08a });
  private sharedShellGeo = new THREE.CylinderGeometry(0.008, 0.008, 0.032, 6);
  private sharedShellMat = new THREE.MeshStandardMaterial({
    color: 0xeab308,
    roughness: 0.25,
    metalness: 0.88,
    flatShading: true,
  });
  private sharedDecalGeo = new THREE.PlaneGeometry(0.14, 0.14);
  private sharedDecalMat = new THREE.MeshBasicMaterial({
    color: 0x111318,
    transparent: true,
    opacity: 0.72,
    depthWrite: false,
    polygonOffset: true,
    polygonOffsetFactor: -2,
    polygonOffsetUnits: -2,
  });
  private sharedTracerMat = new THREE.LineBasicMaterial({ color: 0xffd166, transparent: true, opacity: 0.78 });
  private particleMatCache = new Map<number, THREE.MeshBasicMaterial>();
  private lastGyroBeta: number | null = null;
  private lastGyroGamma: number | null = null;

  // Input State
  private keys = new Set<string>();
  private fireHeld = false;
  private interactHeld = false;
  private mouseDragging = false;
  private mouseLastX = 0;
  private mouseLastY = 0;
  private joyX = 0;
  private joyY = 0;

  // FPS Tracking
  private fpsAccum = 0;
  private fpsFrames = 0;
  private fpsDisplay = 60;

  // Hybrid Player-Hosted Multiplayer State
  private mpSession: ActiveMultiplayerSession | null = null;
  private mpRoom: MultiplayerRoom | null = null;
  private isMpHost = false;
  private mpLocalName = 'YOU';
  private mpTickRate: 10 | 15 | 20 | 30 = 20;
  private netMesh: WebRtcStarMesh | null = null;
  private mpRoomUnsub: (() => void) | null = null;
  private mpHeartbeatId = 0;
  private netSnapAccum = 0;
  private netClientAccum = 0;
  private netSeq = 1;
  private netPingMs = 0;
  private netPacketLossPct = 0;
  private netConnectionMode: NetConnectionMode = 'connecting';
  private netMemberSyncAccum = 0;
  private hostDisconnected = false;
  private hostDisconnectReason = '';
  private remoteHumans = new Map<string, RemoteHumanActor>();
  private clientBotProxies = new Map<string, RemoteHumanActor>();
  private arenaScoreLimit = 30;
  private arenaMatchFinished = false;

  constructor(
    container: HTMLElement,
    options: {
      mode: GameMode;
      mapId: MapId;
      difficulty: Difficulty;
      playerTeam?: Team;
      initialRating?: number;
      settings: GameSettings;
      equippedSkins: Record<string, SkinId>;
      multiplayer?: ActiveMultiplayerSession;
      callbacks: MatchCallbacks;
    }
  ) {
    this.container = container;
    this.mode = options.mode;
    this.difficulty = options.difficulty;
    this.playerTeam = options.playerTeam ?? 'CT';
    this.initialRating = options.initialRating ?? 1120;
    this.settings = { ...options.settings };
    this.equippedSkins = { ...options.equippedSkins };
    this.callbacks = options.callbacks;
    this.isSoftwareGl = detectSoftwareGl();

    if (options.multiplayer) {
      this.mpSession = options.multiplayer;
      this.mpRoom = options.multiplayer.room;
      this.isMpHost = options.multiplayer.isHost;
      this.mpLocalName = options.multiplayer.localName || 'YOU';
      this.mpTickRate = options.multiplayer.room.tickRate || this.settings.networkTickRate || 20;
      const me = options.multiplayer.members.find((m) => m.uid === options.multiplayer!.localUid);
      if (me) this.playerTeam = me.team;
      this.netConnectionMode = this.isMpHost ? 'host' : 'connecting';
    }
    this.arenaScoreLimit = this.mode === 'tdm' ? 30 : this.mode === 'ffa' ? 25 : 20;

    this.renderer = new THREE.WebGLRenderer({
      antialias: !this.isSoftwareGl && this.settings.graphics === 'med',
      powerPreference: 'high-performance',
    });
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.08;
    const dprCap = this.settings.graphics === 'low' ? 1.0 : 1.5;
    this.renderer.setPixelRatio(this.isSoftwareGl ? 1 : Math.min(window.devicePixelRatio || 1, dprCap));
    this.renderer.shadowMap.enabled = !this.isSoftwareGl && this.settings.graphics === 'med';
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.renderer.domElement.style.display = 'block';
    this.renderer.domElement.style.width = '100%';
    this.renderer.domElement.style.height = '100%';
    container.appendChild(this.renderer.domElement);

    setMaxAnisotropy(this.renderer.capabilities.getMaxAnisotropy());

    this.scene = new THREE.Scene();
    const pmrem = new THREE.PMREMGenerator(this.renderer);
    this.scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    pmrem.dispose();

    const w = Math.max(1, container.clientWidth);
    const h = Math.max(1, container.clientHeight);
    this.camera = new THREE.PerspectiveCamera(74, w / h, 0.12, 260);
    this.renderer.setSize(w, h);
    this.scene.add(this.camera);

    // Build selected map
    this.map = buildMap(options.mapId);
    this.scene.background = new THREE.Color(this.map.skyColor);
    this.scene.fog = new THREE.Fog(this.map.fogColor, this.map.fogNear, this.map.fogFar);
    this.scene.add(this.map.group);

    // Balanced outdoor daylight rig (<=1 shadow caster, low-res shadow map on mobile)
    const isIndustrial = options.mapId === 'de_fracture';
    const isSandstorm = options.mapId === 'de_sandstorm';
    const isDesert = isSandstorm;
    const hemi = new THREE.HemisphereLight(
      isSandstorm ? 0xc8e4ff : isDesert ? 0xc2e2ff : isIndustrial ? 0xdbeeff : 0xe2eeff,
      isSandstorm ? 0x9e7d54 : isDesert ? 0x9c7b52 : isIndustrial ? 0x7c7a72 : 0x64748b,
      isIndustrial ? 1.0 : isSandstorm ? 0.96 : 0.92
    );
    this.scene.add(hemi);

    const sun = new THREE.DirectionalLight(
      isSandstorm ? 0xfff2cf : isDesert ? 0xfff0cc : isIndustrial ? 0xfff8e6 : 0xffffff,
      1.9
    );
    sun.position.set(isIndustrial ? 38 : isSandstorm ? 34 : 28, 52, isIndustrial ? -28 : isSandstorm ? 22 : 24);
    sun.castShadow = !this.isSoftwareGl && this.settings.graphics === 'med';
    sun.shadow.mapSize.set(1024, 1024);
    sun.shadow.radius = 2;
    const sBound = isIndustrial ? 64 : isSandstorm ? 58 : 52;
    sun.shadow.camera.left = -sBound;
    sun.shadow.camera.right = sBound;
    sun.shadow.camera.top = sBound;
    sun.shadow.camera.bottom = -sBound;
    sun.shadow.bias = -0.0005;
    sun.shadow.normalBias = 0.025;
    this.scene.add(sun);

    const rim = new THREE.DirectionalLight(0x88b4e6, 0.45);
    rim.position.set(-24, 18, -32);
    this.scene.add(rim);

    // Planted C4 mesh
    this.bombMesh = buildWeaponModel('c4', 'default');
    this.bombMesh.visible = false;
    this.scene.add(this.bombMesh);

    // First-person viewmodel pivot
    this.viewModelPivot = new THREE.Group();
    this.viewModelPivot.position.set(0.28, -0.25, -0.5);
    this.camera.add(this.viewModelPivot);

    this.viewModelMuzzle = new THREE.Mesh(
      new THREE.PlaneGeometry(0.26, 0.26),
      new THREE.MeshBasicMaterial({
        map: createMuzzleFlashTexture(),
        transparent: true,
        depthTest: false,
        blending: THREE.AdditiveBlending,
      })
    );
    this.viewModelMuzzle.position.set(0, 0.03, -0.62);
    this.viewModelMuzzle.visible = false;
    this.viewModelPivot.add(this.viewModelMuzzle);

    // Initialize player starting team & economy
    this.resetAmmoForWeapon('usps');
    this.resetAmmoForWeapon('glock18');
    this.resetAmmoForWeapon('deagle');
    this.resetAmmoForWeapon('nova');
    this.resetAmmoForWeapon('mp9');
    this.resetAmmoForWeapon('mac10');
    this.resetAmmoForWeapon('famas');
    this.resetAmmoForWeapon('galil');
    this.resetAmmoForWeapon('ak47');
    this.resetAmmoForWeapon('m4a1s');
    this.resetAmmoForWeapon('awp');

    if (this.mode === 'practice' || this.mode === 'deathmatch' || this.mode === 'tdm' || this.mode === 'ffa') {
      this.playerMoney = 16000;
      this.primaryWeapon = 'ak47';
      this.secondaryWeapon = 'deagle';
      this.playerArmor = 100;
      this.playerHasHelmet = true;
      this.utilities = ['smoke', 'flash', 'he', this.playerTeam === 'T' ? 'molotov' : 'incendiary'];
      this.activeSlot = 1;
    } else {
      this.playerMoney = START_MONEY;
      this.primaryWeapon = null;
      this.secondaryWeapon = this.playerTeam === 'T' ? 'glock18' : 'usps';
      this.activeSlot = 2;
    }

    this.spawnBots();
    if (this.mpSession) {
      this.initMultiplayerNetworking();
    }
    this.startRound(true);

    // Event bindings
    window.addEventListener('keydown', this.onKeyDown);
    window.addEventListener('keyup', this.onKeyUp);
    window.addEventListener('mousemove', this.onMouseMove);
    window.addEventListener('mousedown', this.onMouseDown);
    window.addEventListener('mouseup', this.onMouseUp);
    window.addEventListener('resize', this.onResize);
    window.addEventListener('blur', this.clearInputs);
    window.addEventListener('deviceorientation', this.onDeviceOrientation);
    document.addEventListener('visibilitychange', this.clearInputs);
    document.addEventListener('pointerlockchange', this.onPointerLockChange);
    document.addEventListener('pointerlockerror', this.onPointerLockError);
    this.renderer.domElement.addEventListener('webglcontextlost', this.onContextLost);
    this.renderer.domElement.addEventListener('webglcontextrestored', this.onContextRestored);

    if (!this.isSoftwareGl) {
      this.renderer.compile(this.scene, this.camera);
    }

    this.lastFrameMs = performance.now();
    this.emitHud();
    this.tick();
  }

  private clearInputs = () => {
    this.keys.clear();
    this.fireHeld = false;
    this.interactHeld = false;
    this.mouseDragging = false;
  };

  private onResize = () => {
    if (this.disposed) return;
    const w = Math.max(1, this.container.clientWidth);
    const h = Math.max(1, this.container.clientHeight);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(w, h);
  };

  private onKeyDown = (e: KeyboardEvent) => {
    if (this.disposed) return;
    if (['Space', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Tab'].includes(e.code)) {
      e.preventDefault();
    }
    this.keys.add(e.code);

    if (e.code === 'Escape' || e.code === 'KeyP') {
      this.callbacks.onPauseRequest();
      return;
    }
    if (this.paused || this.matchOver) return;

    if (e.code === 'KeyB') {
      this.callbacks.onBuyToggleRequest();
    } else if (e.code === 'KeyR') {
      this.startReload();
    } else if (e.code === 'KeyF') {
      this.triggerInspect();
    } else if (e.code === 'KeyG') {
      this.dropOrPickupWeapon();
    } else if (e.code === 'KeyE') {
      this.interactHeld = true;
    } else if (e.code === 'KeyQ') {
      this.quickSwap();
    } else if (e.code === 'Space' && !this.playerAlive && this.mode === 'competitive') {
      this.cycleSpectateTarget();
    } else if (e.code === 'Digit1') {
      this.switchSlot(1);
    } else if (e.code === 'Digit2') {
      this.switchSlot(2);
    } else if (e.code === 'Digit3') {
      this.switchSlot(3);
    } else if (e.code === 'Digit4') {
      this.switchSlot(4);
    } else if (e.code === 'Digit5') {
      this.switchSlot(5);
    } else if (e.code === 'ControlLeft' || e.code === 'KeyC') {
      this.playerCrouching = true;
    }
  };

  private onKeyUp = (e: KeyboardEvent) => {
    this.keys.delete(e.code);
    if (e.code === 'KeyE') {
      this.interactHeld = false;
    }
    if (e.code === 'ControlLeft' || e.code === 'KeyC') {
      this.playerCrouching = false;
    }
  };

  private onMouseMove = (e: MouseEvent) => {
    if (this.paused || this.matchOver) return;
    if (document.pointerLockElement === this.renderer.domElement) {
      const sens = 0.0021 * this.settings.touchSensitivity * (this.scopeLevel === 2 ? 0.35 : this.scopeLevel === 1 ? 0.55 : 1);
      this.playerYaw -= e.movementX * sens;
      this.playerPitch = THREE.MathUtils.clamp(this.playerPitch - e.movementY * sens, -1.42, 1.42);
      return;
    }
    if (this.mouseDragging) {
      const dx = e.clientX - this.mouseLastX;
      const dy = e.clientY - this.mouseLastY;
      this.mouseLastX = e.clientX;
      this.mouseLastY = e.clientY;
      this.addLookDelta(dx, dy);
    }
  };

  private onMouseDown = (e: MouseEvent) => {
    if (this.paused || this.matchOver) return;
    const target = e.target as HTMLElement | null;
    if (target && target !== this.renderer.domElement) return;

    soundManager.unlock();
    this.safeRequestPointerLock();

    if (e.button === 0) {
      this.mouseDragging = true;
      this.mouseLastX = e.clientX;
      this.mouseLastY = e.clientY;
      this.fireHeld = true;
      this.tryPrimaryAction();
    } else if (e.button === 2) {
      this.cycleScope();
    }
  };

  private onMouseUp = (e: MouseEvent) => {
    if (e.button === 0) {
      this.fireHeld = false;
      this.mouseDragging = false;
    }
  };

  private onPointerLockChange = () => {
    if (!document.pointerLockElement) {
      this.lastPointerLockExit = performance.now();
    }
  };

  private onPointerLockError = () => {
    // Ignore rejected/blocked pointer lock requests gracefully (mouse drag fallback remains active)
    this.lastPointerLockExit = performance.now();
  };

  private onContextLost = (e: Event) => {
    e.preventDefault();
    this.contextLost = true;
  };

  private onContextRestored = () => {
    this.contextLost = false;
  };

  private safeRequestPointerLock(): void {
    if (this.isTouchPrimary || this.isSoftwareGl) return;
    if (document.pointerLockElement === this.renderer.domElement) return;
    if (performance.now() - this.lastPointerLockExit < 1200) return;
    const dom = this.renderer.domElement;
    if (typeof dom.requestPointerLock !== 'function') return;
    try {
      const maybePromise = dom.requestPointerLock() as unknown as Promise<void> | undefined;
      if (maybePromise && typeof maybePromise.catch === 'function') {
        maybePromise.catch(() => {
          this.lastPointerLockExit = performance.now();
        });
      }
    } catch {
      this.lastPointerLockExit = performance.now();
    }
  }

  private safeExitPointerLock(): void {
    if (!document.pointerLockElement) return;
    try {
      document.exitPointerLock?.();
    } catch {
      // Ignore exit errors when Chromium already released pointer lock
    }
  }

  // === Public Mobile Touch & UI Control API ===
  public setPaused(p: boolean): void {
    this.paused = p;
    if (p) {
      this.clearInputs();
      this.safeExitPointerLock();
    }
  }

  public updateSettings(s: GameSettings): void {
    this.settings = { ...s };
    const dprCap = this.settings.graphics === 'low' ? 1.0 : 1.5;
    this.renderer.setPixelRatio(this.isSoftwareGl ? 1 : Math.min(window.devicePixelRatio || 1, dprCap));
    soundManager.setVolume(s.volume);
    this.netMesh?.updateSettings(s);
    if (s.networkTickRate) {
      this.mpTickRate = s.networkTickRate;
    }
  }

  public setJoystick(x: number, y: number): void {
    this.joyX = THREE.MathUtils.clamp(x, -1, 1);
    this.joyY = THREE.MathUtils.clamp(y, -1, 1);
  }

  public addLookDelta(dx: number, dy: number): void {
    if (this.paused || this.matchOver || !this.playerAlive) return;
    const adsMult =
      this.scopeLevel === 2
        ? this.settings.adsSensitivity * 0.6
        : this.scopeLevel === 1
          ? this.settings.adsSensitivity
          : 1;
    let sens = 0.0042 * this.settings.touchSensitivity * adsMult;
    // Gentle aim-assist slowdown when crosshair passes very close to a visible enemy
    if (this.settings.aimAssist) {
      const nearest = this.findAimAssistTarget();
      if (nearest && nearest.angle < 0.09) {
        sens *= 0.72;
        const yawDiff = Math.atan2(-nearest.dirX, -nearest.dirZ) - this.playerYaw;
        const normYaw = Math.atan2(Math.sin(yawDiff), Math.cos(yawDiff));
        this.playerYaw += normYaw * 0.06;
      }
    }
    this.playerYaw -= dx * sens;
    this.playerPitch = THREE.MathUtils.clamp(this.playerPitch - dy * sens, -1.42, 1.42);
    // Responsive viewmodel lag sway opposing look rotation
    this.swayX = THREE.MathUtils.clamp(this.swayX + dx * sens * 0.65, -0.055, 0.055);
    this.swayY = THREE.MathUtils.clamp(this.swayY - dy * sens * 0.45, -0.04, 0.04);
  }

  private onDeviceOrientation = (e: DeviceOrientationEvent) => {
    if (!this.settings.gyroEnabled || this.paused || this.matchOver || !this.playerAlive) {
      this.lastGyroBeta = null;
      this.lastGyroGamma = null;
      return;
    }
    if (e.beta === null || e.gamma === null) return;
    if (this.lastGyroBeta !== null && this.lastGyroGamma !== null) {
      const dGamma = THREE.MathUtils.clamp(e.gamma - this.lastGyroGamma, -6, 6);
      const dBeta = THREE.MathUtils.clamp(e.beta - this.lastGyroBeta, -6, 6);
      const adsMult = this.scopeLevel > 0 ? this.settings.adsSensitivity : 1;
      const scale = 0.011 * this.settings.touchSensitivity * this.settings.gyroSensitivity * adsMult;
      this.playerYaw -= dGamma * scale;
      this.playerPitch = THREE.MathUtils.clamp(this.playerPitch + dBeta * scale * 0.55, -1.42, 1.42);
    }
    this.lastGyroBeta = e.beta;
    this.lastGyroGamma = e.gamma;
  };

  private findAimAssistTarget(): { angle: number; dirX: number; dirZ: number } | null {
    _euler.set(this.playerPitch, this.playerYaw, 0, 'YXZ');
    const look = new THREE.Vector3(0, 0, -1).applyEuler(_euler).normalize();
    let best: { angle: number; dirX: number; dirZ: number } | null = null;
    const candidates: { x: number; y: number; z: number; team: Team; alive: boolean }[] = [
      ...this.bots,
      ...Array.from(this.remoteHumans.values()),
      ...Array.from(this.clientBotProxies.values()),
    ];
    for (const b of candidates) {
      if (!b.alive) continue;
      if (this.mode !== 'ffa' && b.team === this.playerTeam) continue;
      const toBot = new THREE.Vector3(b.x - this.playerPos.x, b.y + 1.38 - (this.playerPos.y + 1.62), b.z - this.playerPos.z);
      const dist = toBot.length();
      if (dist > 45 || dist < 1.2) continue;
      toBot.divideScalar(dist);
      const dot = THREE.MathUtils.clamp(look.dot(toBot), -1, 1);
      const angle = Math.acos(dot);
      if (angle < 0.11 && (!best || angle < best.angle)) {
        best = { angle, dirX: toBot.x, dirZ: toBot.z };
      }
    }
    return best;
  }

  public selectUtility(index: number): void {
    if (index < 0 || index >= this.utilities.length) return;
    this.activeUtilityIndex = index;
    this.switchSlot(5);
    this.rebuildViewmodel();
  }

  public cycleSpectateTarget(): void {
    const aliveAllies = this.bots.filter((b) => b.alive && b.team === this.playerTeam);
    if (aliveAllies.length === 0) {
      this.spectateTargetId = null;
      return;
    }
    const idx = aliveAllies.findIndex((b) => b.id === this.spectateTargetId);
    this.spectateTargetId = aliveAllies[(idx + 1) % aliveAllies.length].id;
  }

  public dropOrPickupWeapon(): void {
    if (!this.playerAlive || this.paused || this.matchOver) return;
    // Priority 1: Pick up nearby dropped weapon
    const near = this.findNearbyDrop();
    if (near) {
      const def = WEAPONS[near.weaponId];
      // Swap current weapon in that slot onto the floor
      const prev = def.slot === 1 ? this.primaryWeapon : this.secondaryWeapon;
      if (prev) {
        this.spawnDroppedWeapon(prev, this.playerPos.x, this.playerPos.z);
      }
      if (def.slot === 1) {
        this.primaryWeapon = near.weaponId;
        this.resetAmmoForWeapon(near.weaponId);
        this.switchSlot(1);
      } else if (def.slot === 2) {
        this.secondaryWeapon = near.weaponId;
        this.resetAmmoForWeapon(near.weaponId);
        this.switchSlot(2);
      }
      this.removeDroppedWeapon(near.id);
      soundManager.play('pickup', 0.8);
      this.emitHud();
      return;
    }
    // Priority 2: Drop currently held primary/secondary
    if (this.activeSlot === 1 && this.primaryWeapon) {
      this.spawnDroppedWeapon(this.primaryWeapon, this.playerPos.x, this.playerPos.z);
      this.primaryWeapon = null;
      soundManager.play('drop', 0.8);
      this.switchSlot(this.secondaryWeapon ? 2 : 3);
      this.emitHud();
    } else if (this.activeSlot === 2 && this.secondaryWeapon && this.primaryWeapon) {
      this.spawnDroppedWeapon(this.secondaryWeapon, this.playerPos.x, this.playerPos.z);
      this.secondaryWeapon = null;
      soundManager.play('drop', 0.8);
      this.switchSlot(1);
      this.emitHud();
    }
  }

  private findNearbyDrop(): { id: number; weaponId: WeaponId; label: string } | null {
    let best: { id: number; weaponId: WeaponId; dist: number } | null = null;
    for (const d of this.droppedWeapons) {
      const dist = Math.hypot(d.x - this.playerPos.x, d.z - this.playerPos.z);
      if (dist < 2.8 && (!best || dist < best.dist)) {
        best = { id: d.id, weaponId: d.weaponId, dist };
      }
    }
    return best ? { id: best.id, weaponId: best.weaponId, label: WEAPONS[best.weaponId].name } : null;
  }

  private spawnDroppedWeapon(weaponId: WeaponId, x: number, z: number): void {
    if (weaponId === 'knife' || weaponId === 'c4' || WEAPONS[weaponId].category === 'utility') return;
    const mesh = buildWeaponModel(weaponId, 'default');
    const floorY = this.getFloorHeightAt(x, z, 2.5);
    mesh.position.set(x, floorY + 0.24, z);
    mesh.rotation.set(0, Math.random() * Math.PI * 2, Math.PI * 0.48);
    this.scene.add(mesh);
    this.droppedWeapons.push({ id: this.nextDropId++, weaponId, mesh, x, z });
    if (this.droppedWeapons.length > 12) {
      const old = this.droppedWeapons.shift()!;
      this.scene.remove(old.mesh);
    }
  }

  private removeDroppedWeapon(id: number): void {
    const idx = this.droppedWeapons.findIndex((d) => d.id === id);
    if (idx >= 0) {
      this.scene.remove(this.droppedWeapons[idx].mesh);
      this.droppedWeapons.splice(idx, 1);
    }
  }

  private emitRadio(text: string, team: Team = this.playerTeam): void {
    this.radioCallout = { text, team };
    this.radioTimer = 2.8;
    soundManager.play('radio_beep', 0.65);
  }

  public setFireHeld(down: boolean): void {
    soundManager.unlock();
    this.fireHeld = down;
    if (down) this.tryPrimaryAction();
  }

  public setInteractHeld(down: boolean): void {
    this.interactHeld = down;
  }

  public toggleCrouch(): void {
    this.playerCrouching = !this.playerCrouching;
  }

  public jump(): void {
    if (this.noclip) return;
    if (this.playerGrounded) {
      this.playerVel.y = 6.9;
      this.playerGrounded = false;
      this.jumpBufferTimer = 0;
      soundManager.playJump(getSurfaceType(this.map.id, this.playerPos.x, this.playerPos.z, this.playerPos.y));
    } else {
      // Short jump buffer makes touch/keyboard taps just before landing feel crisp
      this.jumpBufferTimer = 0.14;
    }
  }

  public cycleScope(): void {
    const w = this.getActiveWeapon();
    if (!WEAPONS[w].canScope) return;
    if (WEAPONS[w].dualScope) {
      this.scopeLevel = ((this.scopeLevel + 1) % 3) as 0 | 1 | 2;
    } else {
      this.scopeLevel = this.scopeLevel === 0 ? 1 : 0;
    }
    this.updateCameraFov();
  }

  private updateCameraFov(): void {
    const targetFov = this.scopeLevel === 2 ? 19 : this.scopeLevel === 1 ? 38 : 74;
    this.camera.fov = targetFov;
    this.camera.updateProjectionMatrix();
  }

  public triggerInspect(): void {
    this.inspectTimer = 2.4;
    soundManager.play('ui_click', 0.4);
  }

  public quickSwap(): void {
    const target = this.prevSlot;
    this.switchSlot(target);
  }

  public switchSlot(slot: 1 | 2 | 3 | 4 | 5): void {
    if (slot === 1 && !this.primaryWeapon) return;
    if (slot === 2 && !this.secondaryWeapon) return;
    if (slot === 4 && !this.hasC4) return;
    if (slot === 5 && this.utilities.length === 0) return;
    if (slot !== this.activeSlot) {
      this.prevSlot = this.activeSlot;
      this.activeSlot = slot;
      this.reloading = false;
      this.scopeLevel = 0;
      this.updateCameraFov();
      this.inspectTimer = 0;
      this.drawTimer = 0.24;
      this.rebuildViewmodel();
    }
  }

  public startReload(): void {
    if (this.reloading || !this.playerAlive) return;
    const wId = this.getActiveWeapon();
    const def = WEAPONS[wId];
    if (def.magSize <= 1 || def.reloadTime <= 0) return;
    const ammo = this.ammoMap.get(wId);
    if (!ammo || ammo.mag >= def.magSize || ammo.reserve <= 0) return;
    this.reloading = true;
    this.reloadTimer = def.reloadTime;
    this.reloadDuration = Math.max(0.2, def.reloadTime);
    this.reloadMagOutPlayed = false;
    this.reloadMagInPlayed = false;
    this.reloadBoltPlayed = false;
    this.scopeLevel = 0;
    this.updateCameraFov();
  }

  public buyItem(id: WeaponId | 'kevlar_helmet' | 'defuse_kit'): boolean {
    if (!this.isInBuyZone() || (this.mode === 'competitive' && this.phase !== 'freeze' && this.phaseTimer < ROUND_TIME_SEC - 20)) {
      // Allow buying in practice/deathmatch anytime
      if (this.mode === 'competitive' && !this.isInBuyZone()) return false;
    }

    if (id === 'kevlar_helmet') {
      if (this.playerMoney < 1000) return false;
      this.playerMoney -= 1000;
      this.playerArmor = 100;
      this.playerHasHelmet = true;
      soundManager.play('ui_click');
      this.emitHud();
      return true;
    }
    if (id === 'defuse_kit') {
      if (this.playerTeam !== 'CT' || this.playerHasDefuseKit || this.playerMoney < 400) return false;
      this.playerMoney -= 400;
      this.playerHasDefuseKit = true;
      soundManager.play('ui_click');
      this.emitHud();
      return true;
    }

    const def = WEAPONS[id];
    if (!def || this.playerMoney < def.cost) return false;

    if (def.category === 'utility') {
      if (this.utilities.length >= 4) return false;
      this.playerMoney -= def.cost;
      this.utilities.push(id);
      soundManager.play('ui_click');
      this.emitHud();
      return true;
    }

    this.playerMoney -= def.cost;
    this.resetAmmoForWeapon(id);
    if (def.slot === 1) {
      this.primaryWeapon = id;
      this.switchSlot(1);
    } else if (def.slot === 2) {
      this.secondaryWeapon = id;
      this.switchSlot(2);
    }
    soundManager.play('ui_click');
    this.emitHud();
    return true;
  }

  // === Dev / Spectator Tools ===
  public getTeleports(): TeleportSpot[] {
    return this.map.teleports;
  }

  public toggleNoclip(): void {
    this.noclip = !this.noclip;
    this.emitHud();
  }

  public teleportTo(spotId: string): void {
    const spot = this.map.teleports.find((t) => t.id === spotId);
    if (!spot) return;
    this.playerPos.set(spot.x, spot.y, spot.z);
    this.playerYaw = spot.yaw;
    this.playerPitch = 0;
    this.playerVel.set(0, 0, 0);
    this.emitHud();
  }

  public giveMaxMoney(): void {
    this.playerMoney = 16000;
    soundManager.play('ui_click');
    this.emitHud();
  }

  public killAllBotsAndEndRound(): void {
    for (const bot of this.bots) {
      if (bot.alive && bot.team !== this.playerTeam) {
        bot.alive = false;
        bot.hp = 0;
        bot.koTimer = 0.45;
      }
    }
    this.checkRoundWinCondition();
    this.emitHud();
  }

  public spawnTestSmoke(): void {
    const forward = new THREE.Vector3(0, 0, -1).applyEuler(new THREE.Euler(0, this.playerYaw, 0));
    const pos = this.playerPos.clone().add(forward.multiplyScalar(7));
    pos.y = 0.3;
    this.createSmokeCloud(pos);
    soundManager.play('smoke', 0.8);
  }

  public spawnTestFlash(): void {
    const forward = new THREE.Vector3(0, 0, -1).applyEuler(new THREE.Euler(0, this.playerYaw, 0));
    const pos = this.playerPos.clone().add(forward.multiplyScalar(8));
    pos.y = 1.4;
    this.detonateFlash(pos, 'dev', this.playerTeam);
  }

  // === Internal Helpers ===
  private resetAmmoForWeapon(wId: WeaponId): void {
    const def = WEAPONS[wId];
    this.ammoMap.set(wId, { mag: def.magSize, reserve: def.reserveMax });
  }

  private getActiveWeapon(): WeaponId {
    if (this.activeSlot === 1 && this.primaryWeapon) return this.primaryWeapon;
    if (this.activeSlot === 2 && this.secondaryWeapon) return this.secondaryWeapon;
    if (this.activeSlot === 4 && this.hasC4) return 'c4';
    if (this.activeSlot === 5 && this.utilities.length > 0) {
      const idx = Math.min(this.activeUtilityIndex, this.utilities.length - 1);
      return this.utilities[idx];
    }
    return 'knife';
  }

  private rebuildViewmodel(): void {
    const wId = this.getActiveWeapon();
    const skinId = this.equippedSkins[wId] ?? 'default';
    const key = `${wId}:${skinId}:${this.playerTeam}`;
    if (this.builtViewWeaponKey === key && this.viewModelMesh) return;
    this.builtViewWeaponKey = key;

    const disposeGroup = (grp: THREE.Group | null) => {
      if (!grp) return;
      this.viewModelPivot.remove(grp);
      grp.traverse((o) => {
        if ((o as THREE.Mesh).isMesh) {
          const m = o as THREE.Mesh;
          m.geometry.dispose();
          if (Array.isArray(m.material)) m.material.forEach((mm) => mm.dispose());
          else m.material.dispose();
        }
      });
    };
    disposeGroup(this.viewModelMesh);
    disposeGroup(this.viewModelArms);

    this.viewModelMesh = buildWeaponModel(wId, skinId);
    this.viewModelPivot.add(this.viewModelMesh);
    this.viewModelArms = buildViewModelArms(this.playerTeam, wId);
    this.viewModelPivot.add(this.viewModelArms);
  }

  private spawnBots(): void {
    for (const b of this.bots) {
      this.scene.remove(b.refs.group);
    }
    this.bots = [];

    // Online multiplayer clients render host-authoritative bot proxies from WebRTC snapshots
    if (this.mpSession && !this.isMpHost) {
      return;
    }

    const laneCycle: ('A' | 'Mid' | 'B')[] = ['A', 'Mid', 'B', 'A', 'B'];
    const isMp = Boolean(this.mpSession);
    const makeBot = (team: Team, idx: number, rawName: string): BotActor => {
      const id = `${team.toLowerCase()}_${idx}`;
      const name = isMp ? `[BOT] ${rawName}` : rawName;
      const wId: WeaponId = team === 'CT' ? (idx === 1 ? 'awp' : 'm4a1s') : 'ak47';
      const refs = buildAgentModel(team, id, wId);
      if (isMp) {
        refs.group.add(createActorBadgeSprite(name, true, team, this.mode === 'ffa'));
      }
      this.scene.add(refs.group);
      return {
        id,
        name,
        team,
        hp: 100,
        armor: 100,
        hasHelmet: true,
        alive: true,
        money: 800,
        kills: 0,
        deaths: 0,
        x: 0,
        y: 0,
        z: 0,
        yaw: 0,
        weapon: wId,
        hasC4: false,
        refs,
        waypointId: team === 'CT' ? 'ct_spawn' : 't_spawn',
        nextWaypointId: team === 'CT' ? 'ct_mid' : 't_mid',
        fireCooldown: 0,
        blindTimer: 0,
        walkCycle: Math.random() * 6,
        hitFlashTimer: 0,
        respawnTimer: 0,
        koTimer: 0,
        plantProgress: 0,
        defuseProgress: 0,
        lanePreference: laneCycle[idx % laneCycle.length],
        strafeSign: idx % 2 === 0 ? 1 : -1,
        vx: 0,
        vz: 0,
        speed: 0,
        recoilKick: 0,
        strafeTimer: 0.6 + Math.random() * 0.8,
        crouchBlend: 0,
        idlePhase: Math.random() * Math.PI * 2,
        prevWaypointId: '',
        goalWaypointId: idx % 2 === 0 ? 'site_a' : 'site_b',
        stuckCheckTimer: 0.65,
        lastCheckX: 0,
        lastCheckZ: 0,
        stuckCount: 0,
        avoidTimer: 0,
        avoidDir: idx % 2 === 0 ? 1 : -1,
        role: 'support',
        rotateTimer: 12 + Math.random() * 10,
        holdTimer: 0,
        hasRotated: false,
        routePenaltyIds: new Set<string>(),
        muzzleTimer: 0,
        reactionTimer: 0,
        hadTarget: false,
        footstepAccum: 0,
        investigatePos: null,
        investigateTimer: 0,
        prevY: 0,
        landDip: 0,
        magAmmo: WEAPONS[wId]?.magSize ?? 25,
        reloading: false,
        reloadTimer: 0,
      };
    };

    if (this.mode === 'practice') {
      for (let i = 0; i < 5; i++) {
        this.bots.push(makeBot('T', i, BOT_NAMES_T[i]));
      }
      return;
    }

    if (this.mpSession && this.mpRoom) {
      // Host spawns bots to fill empty slots according to room config
      const members = this.mpSession.members;
      const maxTotal = Math.max(2, Math.min(10, this.mpRoom.maxPlayers));
      const freeSlots = Math.max(0, maxTotal - members.length);
      const targetBots = Math.min(this.mpRoom.botCount, freeSlots);
      let ctCount = members.filter((m) => m.team === 'CT').length;
      let tCount = members.filter((m) => m.team === 'T').length;
      let ctIdx = 0;
      let tIdx = 0;
      for (let i = 0; i < targetBots; i++) {
        const tm: Team = ctCount <= tCount ? 'CT' : 'T';
        if (tm === 'CT') {
          ctCount += 1;
          this.bots.push(makeBot('CT', ctIdx, BOT_NAMES_CT[ctIdx % BOT_NAMES_CT.length]));
          ctIdx += 1;
        } else {
          tCount += 1;
          this.bots.push(makeBot('T', tIdx, BOT_NAMES_T[tIdx % BOT_NAMES_T.length]));
          tIdx += 1;
        }
      }
      return;
    }

    // Offline 5v5: 4 teammate bots + 5 enemy bots
    for (let i = 0; i < 4; i++) {
      const names = this.playerTeam === 'CT' ? BOT_NAMES_CT : BOT_NAMES_T;
      this.bots.push(makeBot(this.playerTeam, i, names[i + 1]));
    }
    const enemyTeam: Team = this.playerTeam === 'CT' ? 'T' : 'CT';
    const enemyNames = enemyTeam === 'CT' ? BOT_NAMES_CT : BOT_NAMES_T;
    for (let i = 0; i < 5; i++) {
      this.bots.push(makeBot(enemyTeam, i, enemyNames[i]));
    }
  }

  private startRound(isFirst = false): void {
    this.bombPlanted = false;
    this.bombSite = null;
    this.bombTimer = BOMB_TIME_SEC;
    this.bombMesh.visible = false;
    this.plantDefuseProgress = 0;
    this.plantDefuseActive = false;
    this.playerUsedAkThisRound = false;

    // Clear smokes, fire zones, shells, grenades, bullet decals & dropped weapons
    for (const s of this.smokes) this.scene.remove(s.group);
    this.smokes = [];
    for (const f of this.fireZones) this.scene.remove(f.group);
    this.fireZones = [];
    for (const sh of this.shells) this.scene.remove(sh.mesh);
    this.shells = [];
    for (const g of this.grenades) this.scene.remove(g.mesh);
    this.grenades = [];
    for (const dc of this.bulletDecals) this.scene.remove(dc);
    this.bulletDecals = [];
    for (const p of this.particles) this.scene.remove(p.mesh);
    this.particles = [];
    for (const tr of this.tracers) {
      this.scene.remove(tr.line);
      tr.line.geometry.dispose();
    }
    this.tracers = [];
    for (const dw of this.droppedWeapons) this.scene.remove(dw.mesh);
    this.droppedWeapons = [];
    this.damageIndicators = [];
    this.defuseRadioSent = false;
    this.spectateTargetId = null;
    this.deathCamTimer = 0;
    this.knifeSwingTimer = 0;
    this.roundKillsMap.clear();
    this.roundHeadshotsMap.clear();
    this.roundFirstBloodDone = false;
    this.roundPlanterId = null;
    this.roundDefuserId = null;
    this.playerRoundMultiKill = 0;
    this.clutchEnemiesAtStart = 0;
    this.roundHighlight = null;
    this.roundHighlightTimer = 0;

    if (this.mode === 'competitive') {
      this.phase = 'freeze';
      this.phaseTimer = FREEZE_TIME_SEC;
      this.roundBanner = {
        title: `ROUND ${this.roundNumber}`,
        subtitle: this.playerTeam === 'CT' ? 'DEFEND SITES A & B' : 'PLANT C4 AT A OR B',
        color: '#F5B700',
      };
    } else {
      this.phase = 'live';
      this.phaseTimer = this.mode === 'practice' ? 300 : 180;
      const modeTitle =
        this.mode === 'tdm'
          ? 'TEAM DEATHMATCH'
          : this.mode === 'ffa'
            ? 'FREE FOR ALL'
            : this.mode === 'deathmatch'
              ? 'DEATHMATCH'
              : 'PRACTICE RANGE';
      const modeSub =
        this.mode === 'tdm'
          ? `FIRST TEAM TO ${this.arenaScoreLimit} KILLS`
          : this.mode === 'ffa'
            ? `EVERYONE VS EVERYONE · ${this.arenaScoreLimit} KILLS`
            : this.mode === 'deathmatch'
              ? 'INSTANT RESPAWN'
              : 'TARGETS ACTIVE';
      this.roundBanner = {
        title: modeTitle,
        subtitle: modeSub,
        color: '#F5B700',
      };
    }
    this.roundEndBannerTimer = 2.4;

    // Position player at spawn
    const spawns = this.playerTeam === 'CT' ? this.map.spawnsCT : this.map.spawnsT;
    const pSpawn = spawns[0];
    this.playerPos.set(pSpawn.x, pSpawn.y, pSpawn.z);
    this.playerYaw = pSpawn.yaw;
    this.playerPitch = 0;
    this.playerVel.set(0, 0, 0);
    this.playerAlive = true;
    this.playerHP = 100;
    this.scopeLevel = 0;
    this.updateCameraFov();
    this.reloading = false;
    this.sprayIndex = 0;
    this.recoilPitch = 0;
    this.recoilYaw = 0;
    this.hasC4 = false;

    if (isFirst && this.mode === 'competitive') {
      const starter: WeaponId = this.playerTeam === 'T' ? 'glock18' : 'usps';
      this.secondaryWeapon = starter;
      this.resetAmmoForWeapon(starter);
      this.activeSlot = 2;
    } else if (this.primaryWeapon) {
      this.resetAmmoForWeapon(this.primaryWeapon);
    }
    if (this.secondaryWeapon) {
      this.resetAmmoForWeapon(this.secondaryWeapon);
    }

    // Position bots at team spawns
    let ctIdx = this.playerTeam === 'CT' ? 1 : 0;
    let tIdx = this.playerTeam === 'T' ? 1 : 0;

    // Pick a random T-side tactical call every round (rush, split, or fake-and-rotate!)
    this.roundTStrat = pickRandomTStrat();
    if (this.roundTStrat === 'rush_a' || this.roundTStrat === 'split_a') {
      this.roundTargetSite = 'A';
      this.roundFakeSite = null;
    } else if (this.roundTStrat === 'rush_b' || this.roundTStrat === 'split_b') {
      this.roundTargetSite = 'B';
      this.roundFakeSite = null;
    } else if (this.roundTStrat === 'fake_a_to_b') {
      this.roundTargetSite = 'B';
      this.roundFakeSite = 'A';
    } else {
      this.roundTargetSite = 'A';
      this.roundFakeSite = 'B';
    }

    const pools = this.getMapTacticalPools();
    const tBots = this.bots.filter((b) => b.team === 'T');
    const ctBots = this.bots.filter((b) => b.team === 'CT');

    // Shuffle helper for unpredictable spawns, bomb carrier, roles & site setups
    const shuffle = <T,>(arr: T[]): T[] => {
      const copy = arr.slice();
      for (let i = copy.length - 1; i > 0; i--) {
        const j = Math.floor(Math.random() * (i + 1));
        const tmp = copy[i];
        copy[i] = copy[j];
        copy[j] = tmp;
      }
      return copy;
    };

    // Randomly select C4 carrier among T bots (never always the same bot!)
    let c4Assigned = false;
    const carrierBot =
      this.mode === 'competitive' && tBots.length > 0
        ? tBots[Math.floor(Math.random() * tBots.length)]
        : null;

    const shuffledT = shuffle(tBots);
    const targetWp = this.roundTargetSite === 'B' ? 'site_b' : 'site_a';
    const fakeWp = this.roundFakeSite === 'B' ? 'site_b' : this.roundFakeSite === 'A' ? 'site_a' : null;
    const oppositeWp = this.roundTargetSite === 'B' ? 'site_a' : 'site_b';

    shuffledT.forEach((bot, i) => {
      const isCarrier = carrierBot === bot;
      bot.hasRotated = false;
      bot.holdTimer = 0;
      bot.routePenaltyIds = new Set<string>();
      if (isCarrier) {
        bot.role = 'entry';
        bot.goalWaypointId = fakeWp ?? targetWp;
        bot.rotateTimer = fakeWp ? 7 + Math.random() * 6 : 18 + Math.random() * 14;
        // Randomize carrier's entry lane so it doesn't always rush the exact same door
        if (Math.random() < 0.55) {
          for (const pid of this.pickRandomRoutePenalty(bot.goalWaypointId === 'site_b' ? 'B' : 'A')) {
            bot.routePenaltyIds.add(pid);
          }
        }
      } else if (this.roundTStrat.startsWith('fake_') && fakeWp) {
        if (i < 2) {
          // Sell the fake then rotate to real site
          bot.role = 'rotator';
          bot.goalWaypointId = fakeWp;
          bot.rotateTimer = 8 + Math.random() * 7;
        } else {
          bot.role = 'lurk';
          bot.goalWaypointId = Math.random() < 0.55 ? this.pickRandomFrom(pools.mid, targetWp) : targetWp;
          bot.rotateTimer = 9 + Math.random() * 8;
        }
      } else if (this.roundTStrat.startsWith('split_')) {
        if (i === 0) {
          bot.role = 'lurk';
          bot.goalWaypointId = this.pickRandomFrom(pools.mid, targetWp);
          bot.rotateTimer = 10 + Math.random() * 9;
        } else {
          bot.role = 'support';
          bot.goalWaypointId = targetWp;
          bot.rotateTimer = 16 + Math.random() * 12;
          if (i % 2 === 1) {
            for (const pid of this.pickRandomRoutePenalty(this.roundTargetSite)) {
              bot.routePenaltyIds.add(pid);
            }
          }
        }
      } else {
        // Rush strat: mostly commit, 1 random lurker/flanker
        if (i === shuffledT.length - 1 && Math.random() < 0.72) {
          bot.role = 'lurk';
          bot.goalWaypointId = Math.random() < 0.55 ? this.pickRandomFrom(pools.mid, oppositeWp) : oppositeWp;
          bot.rotateTimer = 10 + Math.random() * 10;
        } else {
          bot.role = 'entry';
          bot.goalWaypointId = targetWp;
          bot.rotateTimer = 18 + Math.random() * 12;
          if (Math.random() < 0.5) {
            for (const pid of this.pickRandomRoutePenalty(this.roundTargetSite)) {
              bot.routePenaltyIds.add(pid);
            }
          }
        }
      }
    });

    // Random CT defensive setup (e.g., 2-1-2, 3-1-1, 1-1-3, 2-2-1, 1-2-2)
    const [countA, countMid] = pickRandomCTSetup();
    const shuffledCT = shuffle(ctBots);
    shuffledCT.forEach((bot, i) => {
      bot.hasRotated = false;
      bot.holdTimer = 0;
      bot.routePenaltyIds = new Set<string>();
      if (i < countA) {
        bot.role = Math.random() < 0.3 ? 'rotator' : 'anchor';
        bot.goalWaypointId = this.pickRandomFrom(pools.siteA, 'site_a');
        bot.rotateTimer = bot.role === 'rotator' ? 12 + Math.random() * 11 : 24 + Math.random() * 14;
        if (Math.random() < 0.45) {
          for (const pid of this.pickRandomRoutePenalty('A')) bot.routePenaltyIds.add(pid);
        }
      } else if (i < countA + countMid) {
        bot.role = 'rotator';
        bot.goalWaypointId = this.pickRandomFrom(pools.mid, 'site_a');
        bot.rotateTimer = 9 + Math.random() * 10;
      } else {
        bot.role = Math.random() < 0.3 ? 'rotator' : 'anchor';
        bot.goalWaypointId = this.pickRandomFrom(pools.siteB, 'site_b');
        bot.rotateTimer = bot.role === 'rotator' ? 12 + Math.random() * 11 : 24 + Math.random() * 14;
        if (Math.random() < 0.45) {
          for (const pid of this.pickRandomRoutePenalty('B')) bot.routePenaltyIds.add(pid);
        }
      }
    });

    for (const bot of this.bots) {
      const sp =
        bot.team === 'CT'
          ? this.map.spawnsCT[ctIdx++ % this.map.spawnsCT.length]
          : this.map.spawnsT[tIdx++ % this.map.spawnsT.length];
      bot.x = sp.x;
      bot.y = sp.y;
      bot.z = sp.z;
      bot.yaw = sp.yaw;
      bot.hp = 100;
      bot.armor = this.roundNumber === 1 && this.mode === 'competitive' ? 0 : 100;
      bot.alive = true;
      bot.koTimer = 0;
      bot.blindTimer = 0;
      bot.fireCooldown = 0.5 + Math.random() * 0.6;
      bot.plantProgress = 0;
      bot.defuseProgress = 0;
      bot.hasC4 = false;
      bot.vx = 0;
      bot.vz = 0;
      bot.speed = 0;
      bot.recoilKick = 0;
      bot.crouchBlend = 0;
      bot.prevY = sp.y;
      bot.landDip = 0;
      bot.reloading = false;
      bot.reloadTimer = 0;
      bot.refs.leftKnee.rotation.x = 0;
      bot.refs.rightKnee.rotation.x = 0;
      bot.refs.headGroup.rotation.set(0, 0, 0);
      bot.refs.upperBody.position.y = 0.88;
      bot.refs.upperBody.rotation.set(0, 0, 0);
      const spawnWpId = bot.team === 'CT' ? 'ct_spawn' : 't_spawn';
      bot.waypointId = spawnWpId;
      bot.prevWaypointId = spawnWpId;
      bot.stuckCheckTimer = 0.65;
      bot.lastCheckX = bot.x;
      bot.lastCheckZ = bot.z;
      bot.stuckCount = 0;
      bot.avoidTimer = 0;
      const initPath = findWaypointPath(this.map.waypoints, spawnWpId, bot.goalWaypointId, {
        randomize: true,
        penaltyIds: bot.routePenaltyIds,
      });
      bot.nextWaypointId =
        initPath.length >= 2
          ? initPath[1]
          : initPath[0] ?? this.map.waypoints.find((w) => w.id === spawnWpId)?.neighbors[0] ?? spawnWpId;
      bot.refs.group.visible = true;
      bot.refs.group.rotation.set(0, bot.yaw, 0);
      bot.refs.group.position.set(bot.x, bot.y, bot.z);

      // Pistol round bots carry team starter pistols; rifle rounds include SMGs/shotguns/eco rifles
      const rRoll = Math.random();
      const botWeapon: WeaponId =
        this.mode === 'competitive' && this.roundNumber === 1
          ? bot.team === 'CT'
            ? 'usps'
            : 'glock18'
          : bot.team === 'CT'
            ? rRoll < 0.14 ? 'nova' : rRoll < 0.34 ? 'famas' : rRoll < 0.5 ? 'mp9' : 'm4a1s'
            : rRoll < 0.14 ? 'nova' : rRoll < 0.34 ? 'galil' : rRoll < 0.5 ? 'mac10' : 'ak47';
      bot.weapon = botWeapon;

      if (carrierBot === bot) {
        bot.hasC4 = true;
        c4Assigned = true;
      }
      bot.refs.c4BackMesh.visible = bot.hasC4;
    }

    // Assign C4 to player if on T side and no bot has it
    if (this.mode === 'competitive' && this.playerTeam === 'T' && !c4Assigned) {
      this.hasC4 = true;
    }
    this.rebuildViewmodel();
    soundManager.play('round_start', 0.65);
    this.emitRadio(
      this.mode === 'competitive'
        ? this.playerTeam === 'CT' ? 'Hold the sites! Move out!' : 'Push a site and plant the bomb!'
        : 'Weapons free!'
    );
  }

  private getMapTacticalPools(): { siteA: string[]; siteB: string[]; mid: string[] } {
    const ids = new Set(this.map.waypoints.map((w) => w.id));
    const keep = (list: string[], fallback: string) => {
      const valid = list.filter((id) => ids.has(id));
      return valid.length > 0 ? valid : [fallback];
    };
    if (this.map.id === 'de_sandstorm') {
      return {
        siteA: keep(['site_a', 'plat_entry', 'a_ramp', 'ct_a_car', 'a_short_cat'], 'site_a'),
        siteB: keep(['site_b', 'upper_tunnel_e', 'b_doors_w', 'lower_tunnel_e', 'b_doors_e'], 'site_b'),
        mid: keep(['mid_lower', 'top_mid_south', 'elevation_mid', 'mid_doors_e', 'ct_ramp'], 'mid_lower'),
      };
    }
    return {
      siteA: keep(['site_a', 'site_a_w', 'a_short_n', 'bridge_nw'], 'site_a'),
      siteB: keep(['site_b', 'b_mid_site', 'site_b_east', 'b_long_mid'], 'site_b'),
      mid: keep(['mid_court', 'mid_doors_e', 'conn_mid', 'tunnel_split'], 'mid_court'),
    };
  }

  private pickRandomFrom(list: string[], fallback: string): string {
    if (list.length === 0) return fallback;
    return list[Math.floor(Math.random() * list.length) % list.length];
  }

  private pickRandomRoutePenalty(site: 'A' | 'B'): string[] {
    const ids = new Set(this.map.waypoints.map((w) => w.id));
    const choices =
      this.map.id === 'de_sandstorm'
        ? site === 'A'
          ? [['a_long_corner'], ['a_short_stairs'], ['ct_a_car'], ['top_mid_north']]
          : [['upper_tunnel_e'], ['lower_tunnel_e'], ['b_doors_e'], ['tunnel_west_n']]
        : site === 'A'
          ? [['a_long_east'], ['a_short_n'], ['bridge_nw']]
          : [['b_long_mid'], ['b_mid_entry'], ['ct_b_west']];
    const picked = choices[Math.floor(Math.random() * choices.length) % choices.length];
    return picked.filter((id) => ids.has(id));
  }

  private isInBuyZone(): boolean {
    if (this.mode !== 'competitive') return true;
    const z = this.playerTeam === 'CT' ? this.map.buyZoneCT : this.map.buyZoneT;
    return (
      this.playerPos.x >= z.minX &&
      this.playerPos.x <= z.maxX &&
      this.playerPos.z >= z.minZ &&
      this.playerPos.z <= z.maxZ
    );
  }

  private tryPrimaryAction(): void {
    if (!this.playerAlive || this.paused || this.matchOver) return;
    if (this.phase === 'freeze') return;
    if (this.reloading || this.fireCooldown > 0) return;

    const wId = this.getActiveWeapon();
    const def = WEAPONS[wId];

    if (def.category === 'utility') {
      const idx = Math.min(this.activeUtilityIndex, this.utilities.length - 1);
      const thrownId = this.utilities[idx] as 'smoke' | 'flash' | 'he' | 'molotov' | 'incendiary';
      this.throwGrenade(thrownId);
      this.emitRadio(
        thrownId === 'smoke'
          ? 'Deploying smoke!'
          : thrownId === 'flash'
            ? 'Throwing flashbang!'
            : thrownId === 'molotov' || thrownId === 'incendiary'
              ? 'Throwing fire!'
              : 'Fire in the hole!'
      );
      this.utilities.splice(idx, 1);
      this.activeUtilityIndex = Math.max(0, Math.min(this.activeUtilityIndex, this.utilities.length - 1));
      this.fireCooldown = 0.45;
      if (this.utilities.length === 0) {
        this.switchSlot(this.primaryWeapon ? 1 : 2);
      } else {
        this.rebuildViewmodel();
      }
      return;
    }

    if (def.category === 'bomb') {
      return;
    }

    if (def.category === 'melee') {
      this.fireCooldown = 1 / def.fireRate;
      this.inspectTimer = 0;
      this.knifeSwingTimer = 0.34;
      soundManager.play('knife', 0.75);
      this.performMeleeStrike();
      return;
    }

    const ammo = this.ammoMap.get(wId);
    if (!ammo || ammo.mag <= 0) {
      this.startReload();
      return;
    }

    ammo.mag -= 1;
    this.fireCooldown = 1 / def.fireRate;
    this.sprayIndex += 1;
    this.sprayResetTimer = 0.38;
    this.inspectTimer = 0;
    if (wId === 'ak47') this.playerUsedAkThisRound = true;

    const spray = sampleSprayPattern(wId, this.sprayIndex);
    soundManager.play(wId as SoundKey, 0.9);
    this.viewModelMuzzle.visible = true;
    this.viewModelMuzzle.rotation.z = Math.random() * Math.PI * 2;
    this.viewModelMuzzleTimer = 0.048;

    // Fire ballistic raycast aligned to crosshair (6 pellets for Nova shotgun)
    const hSpeed = Math.hypot(this.playerVel.x, this.playerVel.z);
    const spreadRad = calculateSpread({
      weapon: def,
      horizontalSpeed: hSpeed,
      grounded: this.playerGrounded,
      crouching: this.playerCrouching,
      scoped: this.scopeLevel > 0,
      scopeLevel: this.scopeLevel,
      sprayIndex: this.sprayIndex,
    });

    const pellets = wId === 'nova' ? 6 : 1;
    const cone = wId === 'nova' ? spreadRad + 0.036 : spreadRad;
    _rayOrigin.copy(this.camera.position);

    for (let p = 0; p < pellets; p++) {
      const jitterX = (Math.random() - 0.5) * cone * 2 + (this.sprayIndex > 1 && p === 0 ? spray.yaw * 0.35 : 0);
      const jitterY = (Math.random() - 0.5) * cone * 2 + (this.sprayIndex > 1 && p === 0 ? spray.pitch * 0.25 : 0);
      _euler.set(this.playerPitch + jitterY, this.playerYaw + jitterX, 0, 'YXZ');
      _rayDir.set(0, 0, -1).applyEuler(_euler).normalize();
      if (this.mpSession && !this.isMpHost) {
        // Client predicts tracer/impact visuals locally & sends shot vector to Host for authoritative damage
        this.resolveShot(_rayOrigin, _rayDir, def, 'player', this.playerTeam, true);
        this.netMesh?.sendToHost(
          {
            t: 'shot',
            seq: this.netSeq++,
            weapon: wId,
            ox: Number(_rayOrigin.x.toFixed(3)),
            oy: Number(_rayOrigin.y.toFixed(3)),
            oz: Number(_rayOrigin.z.toFixed(3)),
            dx: Number(_rayDir.x.toFixed(4)),
            dy: Number(_rayDir.y.toFixed(4)),
            dz: Number(_rayDir.z.toFixed(4)),
          },
          true
        );
      } else {
        const endPt = this.resolveShot(_rayOrigin, _rayDir, def, 'player', this.playerTeam, false);
        if (this.mpSession && this.isMpHost && endPt) {
          this.netMesh?.broadcastFromHost(
            {
              t: 'shotfx',
              shooterId: this.mpSession.localUid,
              weapon: wId,
              ox: Number(_rayOrigin.x.toFixed(2)),
              oy: Number(_rayOrigin.y.toFixed(2)),
              oz: Number(_rayOrigin.z.toFixed(2)),
              ex: Number(endPt.x.toFixed(2)),
              ey: Number(endPt.y.toFixed(2)),
              ez: Number(endPt.z.toFixed(2)),
            },
            false
          );
        }
      }
    }

    this.spawnShellCasing();

    // Apply visual recoil, per-weapon kickback & camera punch AFTER shot leaves the barrel
    this.recoilPitch = spray.pitch > 0 ? spray.pitch : wId === 'awp' || wId === 'nova' ? 0.032 : 0.011;
    this.recoilYaw = spray.yaw;
    this.vmKickAmount =
      wId === 'awp'
        ? 0.125
        : wId === 'nova'
          ? 0.115
          : wId === 'deagle'
            ? 0.095
            : wId === 'ak47' || wId === 'galil'
              ? 0.072
              : wId === 'm4a1s' || wId === 'famas'
                ? 0.048
                : 0.038;
    if (wId === 'awp' || wId === 'nova') {
      this.boltCycleDuration = wId === 'awp' ? 0.62 : 0.44;
      this.boltCycleTimer = this.boltCycleDuration;
      soundManager.playBoltCycle(wId);
    }
    this.trauma = Math.min(0.65, this.trauma + (wId === 'awp' ? 0.38 : wId === 'nova' ? 0.22 : 0.11));

    // Alert nearby enemy bots to gunfire sound (LOS-safe investigation, no wallhack)
    if (wId !== 'm4a1s' && wId !== 'usps' && this.mode !== 'practice') {
      const hearDist = getBotDifficultyStats(this.difficulty).hearsGunfireDist;
      for (const b of this.bots) {
        if (!b.alive || b.team === this.playerTeam) continue;
        const d = Math.hypot(b.x - this.playerPos.x, b.z - this.playerPos.z);
        if (d <= hearDist) {
          b.investigatePos = { x: this.playerPos.x, z: this.playerPos.z };
          b.investigateTimer = 4.2 + Math.random() * 2.5;
        }
      }
    }

    if (wId === 'awp' && this.scopeLevel > 0) {
      this.scopeLevel = 0;
      this.updateCameraFov();
    }
    if (ammo.mag <= 0 && ammo.reserve > 0) {
      this.startReload();
    }
  }

  private performMeleeStrike(): void {
    _euler.set(this.playerPitch, this.playerYaw, 0, 'YXZ');
    _rayDir.set(0, 0, -1).applyEuler(_euler).normalize();
    _rayOrigin.copy(this.camera.position);
    const hitMeshes = this.collectEnemyHitMeshes(this.playerTeam);
    this.raycaster.set(_rayOrigin, _rayDir);
    this.raycaster.near = 0.1;
    this.raycaster.far = WEAPONS.knife.range;
    const hits = this.raycaster.intersectObjects(hitMeshes, false);
    if (hits.length > 0) {
      const h = hits[0];
      const bot = this.bots.find((b) => b.id === h.object.userData.actorId);
      if (bot && bot.alive) {
        this.damageBot(bot, WEAPONS.knife.damage, 0, 'knife', false, false, 'chest');
        this.spawnImpactParticles(h.point, 0xef4444, 6);
      }
    }
  }

  private isHostilePair(teamA: Team, idA: string, teamB: Team, idB: string): boolean {
    if (idA === idB) return false;
    if (this.mode === 'ffa') return true;
    return teamA !== teamB;
  }

  private collectEnemyHitMeshes(attackerTeam: Team, attackerId = 'player'): THREE.Mesh[] {
    const arr: THREE.Mesh[] = [];
    for (const b of this.bots) {
      if (!b.alive || !this.isHostilePair(attackerTeam, attackerId, b.team, b.id)) continue;
      b.refs.group.updateMatrixWorld(true);
      arr.push(...b.refs.hitMeshes);
    }
    for (const rh of this.remoteHumans.values()) {
      if (!rh.alive || !this.isHostilePair(attackerTeam, attackerId, rh.team, rh.uid)) continue;
      rh.refs.group.updateMatrixWorld(true);
      arr.push(...rh.refs.hitMeshes);
    }
    for (const cp of this.clientBotProxies.values()) {
      if (!cp.alive || !this.isHostilePair(attackerTeam, attackerId, cp.team, cp.uid)) continue;
      cp.refs.group.updateMatrixWorld(true);
      arr.push(...cp.refs.hitMeshes);
    }
    return arr;
  }

  private resolveShot(
    origin: THREE.Vector3,
    dir: THREE.Vector3,
    weapon: (typeof WEAPONS)[WeaponId],
    attackerId: string,
    attackerTeam: Team,
    visualOnly = false
  ): THREE.Vector3 {
    this.raycaster.set(origin, dir);
    this.raycaster.near = 0.15;
    this.raycaster.far = weapon.range;

    const enemyMeshes = this.collectEnemyHitMeshes(attackerTeam, attackerId);
    const allTargets: THREE.Object3D[] = [...this.map.bulletMeshes, ...enemyMeshes];
    const hits = this.raycaster.intersectObjects(allTargets, false);

    let tracerEnd = origin.clone().addScaledVector(dir, Math.min(48, weapon.range));
    let wallbang = false;
    let passedWalls = 0;

    for (const hit of hits) {
      const obj = hit.object;
      if (obj.userData.actorId) {
        const actorId = String(obj.userData.actorId);
        const bot = this.bots.find((b) => b.id === actorId);
        const rh = this.remoteHumans.get(actorId) ?? this.clientBotProxies.get(actorId);
        if (bot && bot.alive) {
          const hitZone = (obj.userData.hitZone as HitZone) ?? 'chest';
          tracerEnd = hit.point.clone();
          if (!visualOnly) {
            const dmg = calculateWeaponDamage({
              weapon,
              hitZone,
              targetArmor: bot.armor,
              targetHasHelmet: bot.hasHelmet,
              distance: hit.distance,
              wallbang,
            });
            this.damageBot(
              bot,
              dmg.hpDamage,
              dmg.armorDamage,
              weapon.id,
              hitZone === 'head',
              wallbang,
              hitZone,
              attackerId
            );
          }
          this.spawnImpactParticles(hit.point, hitZone === 'head' ? 0xf5b700 : 0xdc2626, hitZone === 'head' ? 12 : 6);
          break;
        }
        if (rh && rh.alive) {
          const hitZone = (obj.userData.hitZone as HitZone) ?? 'chest';
          tracerEnd = hit.point.clone();
          if (!visualOnly && (!this.mpSession || this.isMpHost)) {
            const dmg = calculateWeaponDamage({
              weapon,
              hitZone,
              targetArmor: rh.armor,
              targetHasHelmet: rh.hasHelmet,
              distance: hit.distance,
              wallbang,
            });
            this.applyAuthoritativeDamageToRemoteHuman(
              rh,
              dmg.hpDamage,
              dmg.armorDamage,
              weapon.id,
              hitZone === 'head',
              wallbang,
              attackerId,
              attackerTeam
            );
          }
          this.spawnImpactParticles(hit.point, hitZone === 'head' ? 0xf5b700 : 0xdc2626, hitZone === 'head' ? 12 : 6);
          break;
        }
      } else {
        // World geometry hit: dust + bright metallic sparks + pooled bullet hole decal
        this.spawnImpactParticles(hit.point, 0xd4b483, 4);
        this.spawnImpactSparks(hit.point, 4);
        if (hit.face && !obj.userData.penetrable) {
          const decal = new THREE.Mesh(this.sharedDecalGeo, this.sharedDecalMat);
          const n = hit.face.normal.clone().transformDirection(obj.matrixWorld);
          decal.position.copy(hit.point).addScaledVector(n, 0.015);
          decal.lookAt(hit.point.clone().add(n));
          this.scene.add(decal);
          this.bulletDecals.push(decal);
          const { maxDecals } = getFxCaps(this.settings.graphics);
          while (this.bulletDecals.length > maxDecals) {
            const old = this.bulletDecals.shift()!;
            this.scene.remove(old);
          }
        }
        if (obj.userData.penetrable && passedWalls < 1 && weapon.penetration > 0.35) {
          wallbang = true;
          passedWalls += 1;
          continue;
        }
        tracerEnd = hit.point.clone();
        break;
      }
    }

    this.spawnTracerLine(origin.clone().addScaledVector(dir, 0.55), tracerEnd);
    return tracerEnd;
  }

  private spawnTracerLine(start: THREE.Vector3, end: THREE.Vector3): void {
    const { maxTracers } = getFxCaps(this.settings.graphics);
    while (this.tracers.length >= maxTracers) {
      const oldTr = this.tracers.shift()!;
      this.scene.remove(oldTr.line);
      oldTr.line.geometry.dispose();
    }
    const geo = new THREE.BufferGeometry().setFromPoints([start, end]);
    const line = new THREE.Line(geo, this.sharedTracerMat);
    this.scene.add(line);
    this.tracers.push({ line, life: 0.065 });
  }

  private damageBot(
    bot: BotActor,
    hpDamage: number,
    armorDamage: number,
    weaponId: WeaponId,
    headshot: boolean,
    wallbang: boolean,
    _zone: HitZone,
    attackerId = 'player'
  ): void {
    bot.hp -= hpDamage;
    bot.armor = Math.max(0, bot.armor - armorDamage);
    bot.hitFlashTimer = 0.06;

    const isPlayerAttacker = attackerId === 'player';
    if (isPlayerAttacker) {
      if (headshot) {
        soundManager.play('headshot', 0.95);
        this.hitMarker = 'head';
      } else {
        soundManager.play('hit', 0.7);
        this.hitMarker = 'body';
      }
      this.hitMarkerTimer = 0.16;
    }

    if (bot.hp <= 0) {
      bot.hp = 0;
      bot.alive = false;
      bot.deaths += 1;
      bot.koTimer = 0.45;
      if (this.mode === 'deathmatch' || this.mode === 'practice' || this.mode === 'tdm' || this.mode === 'ffa') {
        bot.respawnTimer = 2.6;
      }

      const killerHuman = this.remoteHumans.get(attackerId);
      const killerName =
        isPlayerAttacker
          ? this.mpSession ? this.mpLocalName : 'YOU'
          : killerHuman
            ? killerHuman.name
            : this.bots.find((b) => b.id === attackerId)?.name ?? 'BOT';
      const killerTeam =
        isPlayerAttacker
          ? this.playerTeam
          : killerHuman
            ? killerHuman.team
            : this.bots.find((b) => b.id === attackerId)?.team ?? this.playerTeam;

      const kfEntry = {
        killerName,
        killerTeam,
        victimName: bot.name,
        victimTeam: bot.team,
        weaponId,
        headshot,
        wallbang,
      };
      this.pushKillFeed(kfEntry);
      if (this.mpSession && this.isMpHost) {
        this.netMesh?.broadcastFromHost(
          {
            t: 'kill',
            killerName,
            killerTeam,
            victimName: bot.name,
            victimTeam: bot.team,
            weapon: weaponId,
            headshot,
            wallbang,
          },
          true
        );
      }

      if (this.mode === 'tdm') {
        if (killerTeam === 'CT') this.scoreCT += 1;
        else this.scoreT += 1;
      }

      if (isPlayerAttacker) {
        this.playerKills += 1;
        this.roundKillsMap.set('player', (this.roundKillsMap.get('player') ?? 0) + 1);
        if (headshot) {
          this.playerHeadshots += 1;
          this.roundHeadshotsMap.set('player', (this.roundHeadshotsMap.get('player') ?? 0) + 1);
          this.callbacks.onMissionEvent('headshot');
        }
        this.callbacks.onMissionEvent('kill');
        this.playerMoney = clampMoney(this.playerMoney + WEAPONS[weaponId].killReward);
        this.hitMarker = 'kill';
        this.hitMarkerTimer = 0.3;
        this.killFlash = Math.min(0.7, this.killFlash + (headshot ? 0.42 : 0.28));
        this.hitstopTimer = headshot ? 0.045 : 0.025;

        // Round highlight detection: Multi-kills & First Blood
        this.playerRoundMultiKill += 1;
        const firstBlood = !this.roundFirstBloodDone && this.mode === 'competitive';
        if (firstBlood) this.roundFirstBloodDone = true;

        if (this.playerRoundMultiKill >= 5) {
          this.triggerHighlight('ACE!', '5 ELIMINATIONS IN ONE ROUND', '#F5B700');
          soundManager.play('round_win', 0.7);
        } else if (this.playerRoundMultiKill === 4) {
          this.triggerHighlight('QUADRA KILL', `${bot.name} ELIMINATED`, '#F5B700');
        } else if (this.playerRoundMultiKill === 3) {
          this.triggerHighlight('TRIPLE KILL', `${bot.name} ELIMINATED`, '#F5B700');
        } else if (this.playerRoundMultiKill === 2) {
          this.triggerHighlight('DOUBLE KILL', `${bot.name} ELIMINATED`, '#38BDF8');
        } else if (firstBlood) {
          this.triggerHighlight('FIRST BLOOD', `${bot.name} ELIMINATED`, '#F5B700');
        }
      } else {
        const kb = this.bots.find((b) => b.id === attackerId);
        if (kb) kb.kills += 1;
        if (killerHuman) {
          killerHuman.kills += 1;
          this.netMesh?.sendToPeer(
            killerHuman.uid,
            {
              t: 'dmg',
              targetId: bot.id,
              attackerId,
              attackerName: killerName,
              attackerTeam: killerTeam,
              hpDamage,
              armorDamage,
              newHp: 0,
              newArmor: 0,
              weapon: weaponId,
              headshot,
              killed: true,
              ax: bot.x,
              az: bot.z,
            },
            true
          );
        }
        this.roundKillsMap.set(attackerId, (this.roundKillsMap.get(attackerId) ?? 0) + 1);
        if (headshot) {
          this.roundHeadshotsMap.set(attackerId, (this.roundHeadshotsMap.get(attackerId) ?? 0) + 1);
        }
        if (!this.roundFirstBloodDone && this.mode === 'competitive') {
          this.roundFirstBloodDone = true;
        }
      }
      this.checkArenaMatchEnd(false);

      // Check 1vX clutch state when last ally falls
      if (this.mode === 'competitive' && this.playerAlive && bot.team === this.playerTeam) {
        const aliveAllies = this.bots.filter((b) => b.alive && b.team === this.playerTeam).length;
        const aliveEnemies = this.bots.filter((b) => b.alive && b.team !== this.playerTeam).length;
        if (aliveAllies === 0 && aliveEnemies > 0 && this.clutchEnemiesAtStart === 0) {
          this.clutchEnemiesAtStart = aliveEnemies;
        }
      }

      // Drop bot weapon on ground for pickup!
      if (this.mode === 'competitive' || this.mode === 'deathmatch') {
        this.spawnDroppedWeapon(bot.weapon, bot.x, bot.z);
      }

      // If bot dies holding C4 in competitive, transfer or auto-drop near site
      if (bot.hasC4) {
        bot.hasC4 = false;
        bot.refs.c4BackMesh.visible = false;
        const nextT = this.bots.find((b) => b.alive && b.team === 'T');
        if (nextT) {
          nextT.hasC4 = true;
          nextT.refs.c4BackMesh.visible = true;
        }
      }

      this.checkRoundWinCondition();
    }
  }

  private damagePlayer(amount: number, attacker: { id: string; name: string; team: Team; weapon: WeaponId; x: number; y: number; z: number }, headshot: boolean): void {
    if (!this.playerAlive || this.noclip || this.mode === 'practice') return;
    const def = WEAPONS[attacker.weapon];
    const dmg = calculateWeaponDamage({
      weapon: def,
      hitZone: headshot ? 'head' : 'chest',
      targetArmor: this.playerArmor,
      targetHasHelmet: this.playerHasHelmet,
      distance: Math.hypot(attacker.x - this.playerPos.x, attacker.z - this.playerPos.z),
      wallbang: false,
    });
    const finalDmg = Math.min(amount, dmg.hpDamage);
    this.playerHP -= finalDmg;
    this.playerArmor = Math.max(0, this.playerArmor - dmg.armorDamage);
    this.damageFlash = Math.min(0.8, this.damageFlash + 0.35);
    this.trauma = Math.min(0.6, this.trauma + 0.22);

    // Directional hit arc relative to player camera heading
    const dx = attacker.x - this.playerPos.x;
    const dz = attacker.z - this.playerPos.z;
    const worldAngle = Math.atan2(-dx, -dz);
    const relAngle = Math.atan2(Math.sin(worldAngle - this.playerYaw), Math.cos(worldAngle - this.playerYaw));
    this.damageIndicators.push({ id: this.nextDamageId++, angleRad: -relAngle, alpha: 1.0 });
    if (this.damageIndicators.length > 4) this.damageIndicators.shift();

    if (this.playerHP <= 0) {
      this.playerHP = 0;
      this.playerAlive = false;
      this.playerDeaths += 1;
      const attackerBot = this.bots.find((b) => b.id === attacker.id);
      if (attackerBot) attackerBot.kills += 1;
      const attackerHuman = this.remoteHumans.get(attacker.id);
      if (attackerHuman) attackerHuman.kills += 1;
      if (this.mode === 'tdm') {
        if (attacker.team === 'CT') this.scoreCT += 1;
        else this.scoreT += 1;
      }
      this.roundKillsMap.set(attacker.id, (this.roundKillsMap.get(attacker.id) ?? 0) + 1);
      if (!this.roundFirstBloodDone && this.mode === 'competitive') {
        this.roundFirstBloodDone = true;
      }
      this.scopeLevel = 0;
      this.updateCameraFov();
      if (this.mode === 'deathmatch' || this.mode === 'tdm' || this.mode === 'ffa') {
        this.playerRespawnTimer = 2.5;
      } else if (this.mode === 'competitive') {
        this.deathCamTimer = 1.2;
        this.deathCamKillerPos.set(attacker.x, attacker.y + 1.45, attacker.z);
      }
      const victimLabel = this.mpSession ? this.mpLocalName : 'YOU';
      this.pushKillFeed({
        killerName: attacker.name,
        killerTeam: attacker.team,
        victimName: victimLabel,
        victimTeam: this.playerTeam,
        weaponId: attacker.weapon,
        headshot,
        wallbang: false,
      });
      if (this.mpSession && this.isMpHost) {
        this.netMesh?.broadcastFromHost(
          {
            t: 'kill',
            killerName: attacker.name,
            killerTeam: attacker.team,
            victimName: victimLabel,
            victimTeam: this.playerTeam,
            weapon: attacker.weapon,
            headshot,
            wallbang: false,
          },
          true
        );
      }
      this.checkRoundWinCondition();
      this.checkArenaMatchEnd(false);
    }
  }

  private pushKillFeed(entry: Omit<KillFeedEntry, 'id' | 'time'>): void {
    this.killFeed.unshift({
      ...entry,
      id: this.nextKillId++,
      time: performance.now(),
    });
    if (this.killFeed.length > 5) this.killFeed.pop();
  }

  private triggerHighlight(title: string, subtitle: string, color = '#F5B700'): void {
    this.roundHighlight = {
      id: this.nextHighlightId++,
      title,
      subtitle,
      color,
    };
    this.roundHighlightTimer = 2.8;
  }

  private throwGrenade(type: 'smoke' | 'flash' | 'he' | 'molotov' | 'incendiary'): void {
    const mesh = buildWeaponModel(type, 'default');
    mesh.scale.setScalar(1.3);
    const pos = this.camera.position.clone();
    _euler.set(this.playerPitch, this.playerYaw, 0, 'YXZ');
    const dir = new THREE.Vector3(0, 0, -1).applyEuler(_euler).normalize();
    pos.addScaledVector(dir, 0.7);
    const vel = dir.multiplyScalar(17.5);
    vel.y += 4.2;
    mesh.position.copy(pos);
    this.scene.add(mesh);
    this.grenades.push({
      type,
      ownerId: 'player',
      ownerTeam: this.playerTeam,
      mesh,
      pos,
      vel,
      fuse: type === 'flash' ? 1.35 : type === 'he' ? 1.55 : type === 'molotov' || type === 'incendiary' ? 1.9 : 1.7,
    });
    soundManager.play('ui_click', 0.6);
  }

  private createSmokeCloud(center: THREE.Vector3): void {
    const group = new THREE.Group();
    const smokeMat = new THREE.MeshStandardMaterial({
      color: 0xd4dde6,
      roughness: 0.98,
      metalness: 0,
      transparent: true,
      opacity: 0.88,
      flatShading: true,
    });
    for (let i = 0; i < 12; i++) {
      const r = 1.6 + Math.random() * 1.1;
      const puff = new THREE.Mesh(new THREE.IcosahedronGeometry(r, 1), smokeMat);
      const ang = (i / 12) * Math.PI * 2;
      const dist = i < 4 ? Math.random() * 1.1 : 1.6 + Math.random() * 1.2;
      puff.position.set(
        Math.cos(ang) * dist,
        0.9 + Math.random() * 2.1,
        Math.sin(ang) * dist
      );
      group.add(puff);
    }
    const floorY = this.getFloorHeightAt(center.x, center.z, Math.max(center.y, 0.5));
    group.position.set(center.x, floorY, center.z);
    this.scene.add(group);
    this.smokes.push({ pos: new THREE.Vector3(center.x, floorY + 1.5, center.z), radius: 4.3, life: 16, group });

    // Smoke extinguishes any overlapping Molotov/Incendiary fire zones
    for (let i = this.fireZones.length - 1; i >= 0; i--) {
      const f = this.fireZones[i];
      if (Math.hypot(f.pos.x - center.x, f.pos.z - center.z) <= 4.3 + f.radius * 0.7) {
        this.scene.remove(f.group);
        this.fireZones.splice(i, 1);
        this.spawnImpactParticles(f.pos, 0xe2e8f0, 10);
      }
    }
  }

  private createFireZone(center: THREE.Vector3, ownerId: string, ownerTeam: Team): void {
    // Check if smoke already covers destination
    for (const s of this.smokes) {
      if (Math.hypot(s.pos.x - center.x, s.pos.z - center.z) <= s.radius + 1.8) {
        this.spawnImpactParticles(center, 0xe2e8f0, 10);
        return;
      }
    }
    if (this.fireZones.length >= 3) {
      const old = this.fireZones.shift()!;
      this.scene.remove(old.group);
    }
    const group = new THREE.Group();
    const scorch = new THREE.Mesh(
      new THREE.CircleGeometry(3.4, 14),
      new THREE.MeshBasicMaterial({ color: 0x1c120c, transparent: true, opacity: 0.62, depthWrite: false })
    );
    scorch.rotation.x = -Math.PI / 2;
    scorch.position.y = 0.025;
    group.add(scorch);

    const flameColors = [0xf97316, 0xef4444, 0xfacc15];
    for (let i = 0; i < 8; i++) {
      const ang = (i / 8) * Math.PI * 2 + Math.random() * 0.4;
      const dist = i === 0 ? 0 : 0.9 + Math.random() * 2.1;
      const flame = new THREE.Mesh(
        new THREE.ConeGeometry(0.45 + Math.random() * 0.25, 1.15 + Math.random() * 0.55, 5),
        new THREE.MeshBasicMaterial({ color: flameColors[i % flameColors.length], transparent: true, opacity: 0.85 })
      );
      flame.position.set(Math.cos(ang) * dist, 0.55, Math.sin(ang) * dist);
      flame.name = 'flame_cone';
      group.add(flame);
    }
    const floorY = this.getFloorHeightAt(center.x, center.z, Math.max(center.y, 0.5));
    group.position.set(center.x, floorY, center.z);
    this.scene.add(group);
    this.fireZones.push({
      pos: new THREE.Vector3(center.x, floorY + 0.2, center.z),
      radius: 3.6,
      life: 7.0,
      ownerId,
      ownerTeam,
      group,
      damageTick: 0.25,
    });
  }

  private damagePlayerFromFire(dmg: number, ownerId: string): void {
    if (!this.playerAlive || this.noclip || this.mode === 'practice' || this.phase === 'round_end') return;
    this.playerHP -= dmg;
    this.damageFlash = Math.min(0.65, this.damageFlash + 0.16);
    if (this.playerHP <= 0) {
      this.playerHP = 0;
      this.playerAlive = false;
      this.playerDeaths += 1;
      this.scopeLevel = 0;
      this.updateCameraFov();
      if (this.mode === 'deathmatch') this.playerRespawnTimer = 2.5;
      else if (this.mode === 'competitive') {
        this.deathCamTimer = 1.0;
        this.deathCamKillerPos.copy(this.playerPos).add(new THREE.Vector3(0, 0.8, 0));
      }
      this.pushKillFeed({
        killerName: ownerId === 'player' ? 'YOU' : 'FIRE',
        killerTeam: ownerId === 'player' ? this.playerTeam : this.playerTeam === 'CT' ? 'T' : 'CT',
        victimName: 'YOU',
        victimTeam: this.playerTeam,
        weaponId: this.playerTeam === 'CT' ? 'molotov' : 'incendiary',
        headshot: false,
        wallbang: false,
      });
      this.checkRoundWinCondition();
    }
  }

  private spawnShellCasing(): void {
    const { maxShells } = getFxCaps(this.settings.graphics);
    while (this.shells.length >= maxShells) {
      const oldest = this.shells.shift()!;
      this.scene.remove(oldest.mesh);
    }
    const mesh = new THREE.Mesh(this.sharedShellGeo, this.sharedShellMat);
    const camRight = new THREE.Vector3(1, 0, 0).applyQuaternion(this.camera.quaternion);
    const camUp = new THREE.Vector3(0, 1, 0).applyQuaternion(this.camera.quaternion);
    const camFwd = new THREE.Vector3(0, 0, -1).applyQuaternion(this.camera.quaternion);
    mesh.position
      .copy(this.camera.position)
      .addScaledVector(camRight, 0.25)
      .addScaledVector(camUp, -0.14)
      .addScaledVector(camFwd, 0.36);
    mesh.rotation.set(Math.random() * 3, Math.random() * 3, Math.random() * 3);
    this.scene.add(mesh);

    const vel = new THREE.Vector3()
      .addScaledVector(camRight, 2.2 + Math.random() * 0.9)
      .addScaledVector(camUp, 1.7 + Math.random() * 0.7)
      .addScaledVector(camFwd, (Math.random() - 0.5) * 0.9);
    this.shells.push({
      mesh,
      vel,
      rotVel: new THREE.Vector3((Math.random() - 0.5) * 18, (Math.random() - 0.5) * 18, (Math.random() - 0.5) * 18),
      life: 1.5,
    });
  }

  private spawnImpactSparks(pos: THREE.Vector3, count: number): void {
    const caps = getFxCaps(this.settings.graphics);
    const actualCount = Math.max(1, Math.round(count * caps.particleScale));
    for (let i = 0; i < actualCount; i++) {
      while (this.particles.length >= caps.maxParticles) {
        const oldest = this.particles.shift()!;
        this.scene.remove(oldest.mesh);
      }
      const mesh = new THREE.Mesh(this.sharedSparkGeo, this.sharedSparkMat);
      mesh.position.copy(pos);
      this.scene.add(mesh);
      this.particles.push({
        mesh,
        vel: new THREE.Vector3(
          (Math.random() - 0.5) * 9,
          Math.random() * 5.2 + 1.4,
          (Math.random() - 0.5) * 9
        ),
        life: 0.18 + Math.random() * 0.14,
        maxLife: 0.32,
      });
    }
  }

  private detonateFlash(pos: THREE.Vector3, _ownerId: string, _ownerTeam: Team): void {
    soundManager.play('flash', 0.95);
    this.spawnImpactParticles(pos, 0xffffff, 14);

    // Check player facing flash
    if (this.playerAlive) {
      const toFlash = _vecA.subVectors(pos, this.camera.position);
      const dist = toFlash.length();
      toFlash.normalize();
      const camFwd = _vecB.set(0, 0, -1).applyQuaternion(this.camera.quaternion);
      const dot = toFlash.dot(camFwd);
      const los = this.hasClearWorldLOS(this.camera.position, pos);
      const strength = getFlashIntensity(dist, dot, los);
      if (strength > 0.08) {
        this.flashAlpha = Math.max(this.flashAlpha, strength);
      }
    }

    // Blind bots facing flash
    for (const bot of this.bots) {
      if (!bot.alive) continue;
      const d = Math.hypot(bot.x - pos.x, bot.z - pos.z);
      if (d < 22) {
        bot.blindTimer = Math.max(bot.blindTimer, 3.2 * (1 - d / 22));
      }
    }
  }

  private detonateHE(pos: THREE.Vector3, ownerId: string, ownerTeam: Team): void {
    soundManager.play('he', 1.0);
    this.spawnImpactParticles(pos, 0xf97316, 22);
    this.trauma = Math.min(0.8, this.trauma + 0.35);

    const maxR = 9.5;
    for (const bot of this.bots) {
      if (!bot.alive || bot.team === ownerTeam) continue;
      const d = Math.hypot(bot.x - pos.x, bot.z - pos.z);
      if (d < maxR) {
        const dmg = Math.round(WEAPONS.he.damage * (1 - d / maxR));
        this.damageBot(bot, Math.max(8, dmg), 12, 'he', false, false, 'chest', ownerId);
      }
    }
  }

  private getParticleMaterial(colorHex: number): THREE.MeshBasicMaterial {
    let mat = this.particleMatCache.get(colorHex);
    if (!mat) {
      mat = new THREE.MeshBasicMaterial({ color: colorHex });
      this.particleMatCache.set(colorHex, mat);
    }
    return mat;
  }

  private spawnImpactParticles(pos: THREE.Vector3, colorHex: number, count: number): void {
    const caps = getFxCaps(this.settings.graphics);
    const actualCount = Math.max(1, Math.round(count * caps.particleScale));
    const mat = this.getParticleMaterial(colorHex);
    for (let i = 0; i < actualCount; i++) {
      while (this.particles.length >= caps.maxParticles) {
        const oldest = this.particles.shift()!;
        this.scene.remove(oldest.mesh);
      }
      const mesh = new THREE.Mesh(this.sharedParticleGeo, mat);
      mesh.position.copy(pos);
      this.scene.add(mesh);
      this.particles.push({
        mesh,
        vel: new THREE.Vector3(
          (Math.random() - 0.5) * 6,
          Math.random() * 4.5 + 1.2,
          (Math.random() - 0.5) * 6
        ),
        life: 0.35 + Math.random() * 0.25,
        maxLife: 0.6,
      });
    }
  }

  private isBlockedBySmoke(p1: THREE.Vector3, p2: THREE.Vector3): boolean {
    for (const s of this.smokes) {
      const seg = _vecA.subVectors(p2, p1);
      const lenSq = seg.lengthSq();
      if (lenSq < 0.001) continue;
      const t = THREE.MathUtils.clamp(_vecB.subVectors(s.pos, p1).dot(seg) / lenSq, 0, 1);
      const closest = _vecC.copy(p1).addScaledVector(seg, t);
      if (closest.distanceTo(s.pos) < s.radius * 0.92) {
        return true;
      }
    }
    return false;
  }

  private hasClearWorldLOS(from: THREE.Vector3, to: THREE.Vector3): boolean {
    const dir = _vecC.subVectors(to, from);
    const dist = dir.length();
    if (dist < 0.2) return true;
    dir.divideScalar(dist);
    this.raycaster.set(from, dir);
    this.raycaster.near = 0.2;
    this.raycaster.far = dist - 0.25;
    const hits = this.raycaster.intersectObjects(this.map.bulletMeshes, false);
    return hits.length === 0;
  }

  private checkRoundWinCondition(): void {
    if (this.mode !== 'competitive' || this.phase === 'round_end' || this.matchOver) return;

    const aliveCT =
      (this.playerTeam === 'CT' && this.playerAlive ? 1 : 0) +
      this.bots.filter((b) => b.alive && b.team === 'CT').length;
    const aliveT =
      (this.playerTeam === 'T' && this.playerAlive ? 1 : 0) +
      this.bots.filter((b) => b.alive && b.team === 'T').length;

    if (aliveT === 0 && !this.bombPlanted) {
      this.finishRound('CT', 'elim');
    } else if (aliveCT === 0) {
      this.finishRound('T', 'elim');
    }
  }

  private finishRound(winner: Team, reason: 'elim' | 'bomb_exploded' | 'bomb_defused' | 'time'): void {
    if (this.phase === 'round_end' || this.matchOver) return;
    this.phase = 'round_end';
    this.phaseTimer = 3.2;

    const playerWon = winner === this.playerTeam;
    if (playerWon) {
      soundManager.play('round_win', 0.8);
      if (this.playerUsedAkThisRound) {
        this.callbacks.onMissionEvent('ak47_win');
      }
      if (this.clutchEnemiesAtStart >= 2 && this.playerAlive) {
        this.triggerHighlight(`1v${this.clutchEnemiesAtStart} CLUTCH!`, 'SOLO VICTORY', '#38BDF8');
      }
    } else {
      soundManager.play('round_loss', 0.8);
    }

    // Determine true Round MVP on the winning team
    const candidates: { id: string; name: string; score: number }[] = [];
    if (this.playerTeam === winner) {
      const pk = this.roundKillsMap.get('player') ?? 0;
      const phs = this.roundHeadshotsMap.get('player') ?? 0;
      const obj = (this.roundPlanterId === 'player' ? 140 : 0) + (this.roundDefuserId === 'player' ? 180 : 0);
      candidates.push({ id: 'player', name: 'YOU', score: pk * 100 + phs * 25 + obj + 1 });
    }
    for (const b of this.bots) {
      if (b.team !== winner) continue;
      const bk = this.roundKillsMap.get(b.id) ?? 0;
      const bhs = this.roundHeadshotsMap.get(b.id) ?? 0;
      const obj = (this.roundPlanterId === b.id ? 140 : 0) + (this.roundDefuserId === b.id ? 180 : 0);
      candidates.push({ id: b.id, name: b.name, score: bk * 100 + bhs * 25 + obj });
    }
    candidates.sort((a, b) => b.score - a.score);
    const roundMvp = candidates[0] ?? { id: 'player', name: playerWon ? 'YOU' : winner, score: 0 };
    if (roundMvp.id === 'player') {
      this.playerMvps += 1;
    }

    const bonus = calculateRoundEndBonus(
      playerWon,
      this.playerTeam === 'CT' ? this.lossStreakCT + 1 : this.lossStreakT + 1,
      reason,
      this.playerTeam
    );
    this.playerMoney = clampMoney(this.playerMoney + bonus);

    const reasonText =
      reason === 'bomb_exploded'
        ? 'TARGET DESTROYED'
        : reason === 'bomb_defused'
          ? 'BOMB DEFUSED'
          : reason === 'time'
            ? 'TIME EXPIRED'
            : `${winner} ELIMINATED OPPONENTS`;
    const subtitle = `${reasonText} · MVP: ${roundMvp.name}`;

    this.roundBanner = {
      title: winner === 'CT' ? 'COUNTER-TERRORISTS WIN' : 'TERRORISTS WIN',
      subtitle,
      color: winner === 'CT' ? '#38BDF8' : '#F5B700',
    };
    this.roundEndBannerTimer = 3.0;

    const next = advanceMatchAfterRound(
      {
        roundNumber: this.roundNumber,
        scoreCT: this.scoreCT,
        scoreT: this.scoreT,
        playerTeam: this.playerTeam,
        lossStreakCT: this.lossStreakCT,
        lossStreakT: this.lossStreakT,
        halftimeSwapped: this.halftimeSwapped,
      },
      winner
    );

    this.scoreCT = next.scoreCT;
    this.scoreT = next.scoreT;
    this.roundNumber = next.roundNumber;
    this.lossStreakCT = next.lossStreakCT;
    this.lossStreakT = next.lossStreakT;
    this.halftimeSwapped = next.halftimeSwapped;

    if (next.triggeredHalftime) {
      this.playerTeam = next.playerTeam;
      this.playerMoney = START_MONEY;
      this.primaryWeapon = null;
      this.secondaryWeapon = this.playerTeam === 'T' ? 'glock18' : 'usps';
      this.playerArmor = 0;
      this.playerHasHelmet = false;
      this.playerHasDefuseKit = false;
      this.utilities = [];
      this.roundBanner = {
        title: 'HALFTIME — SIDE SWITCH',
        subtitle: `NOW PLAYING ${this.playerTeam}`,
        color: '#F5B700',
      };
      this.spawnBots();
    }

    if (next.matchOver) {
      this.matchOver = true;
      const pScore = this.playerTeam === 'CT' ? this.scoreCT : this.scoreT;
      const eScore = this.playerTeam === 'CT' ? this.scoreT : this.scoreCT;
      const result: 'WIN' | 'LOSS' | 'DRAW' = pScore > eScore ? 'WIN' : pScore < eScore ? 'LOSS' : 'DRAW';
      const creditsEarned = (result === 'WIN' ? 420 : 200) + this.playerKills * 15;
      const xpEarned = (result === 'WIN' ? 300 : 160) + this.playerKills * 10;
      const ratingDelta = computeRatingDelta(result, this.playerKills, this.playerDeaths, this.playerMvps);
      this.safeExitPointerLock();
      this.callbacks.onMatchFinish({
        mode: this.mode,
        mapId: this.map.id,
        result,
        scoreCT: this.scoreCT,
        scoreT: this.scoreT,
        playerTeam: this.playerTeam,
        kills: this.playerKills,
        deaths: this.playerDeaths,
        headshots: this.playerHeadshots,
        plants: this.playerPlants,
        defuses: this.playerDefuses,
        mvpCount: this.playerMvps,
        creditsEarned,
        xpEarned,
        ratingDelta,
      });
    }
  }

  private getSiteUnderPoint(x: number, z: number): 'A' | 'B' | null {
    if (Math.hypot(x - this.map.siteA.x, z - this.map.siteA.z) <= this.map.siteA.radius) return 'A';
    if (Math.hypot(x - this.map.siteB.x, z - this.map.siteB.z) <= this.map.siteB.radius) return 'B';
    return null;
  }

  private updatePlayer(dt: number): void {
    if (!this.playerAlive) {
      if (this.mode === 'deathmatch' || this.mode === 'tdm' || this.mode === 'ffa') {
        this.playerRespawnTimer -= dt;
        if (this.playerRespawnTimer <= 0 && (!this.mpSession || this.isMpHost)) {
          const allSpawns = [...this.map.spawnsCT, ...this.map.spawnsT];
          const sp =
            this.mode === 'tdm'
              ? (this.playerTeam === 'CT' ? this.map.spawnsCT : this.map.spawnsT)[
                  Math.floor(Math.random() * this.map.spawnsCT.length)
                ]
              : allSpawns[Math.floor(Math.random() * allSpawns.length)];
          this.playerPos.set(sp.x, sp.y, sp.z);
          this.playerYaw = sp.yaw;
          this.playerHP = 100;
          this.playerArmor = 100;
          this.playerAlive = true;
        }
      }
      return;
    }

    // Inputs
    let moveFwd = (this.keys.has('KeyW') || this.keys.has('ArrowUp') ? 1 : 0) - (this.keys.has('KeyS') || this.keys.has('ArrowDown') ? 1 : 0);
    let moveRight = (this.keys.has('KeyD') || this.keys.has('ArrowRight') ? 1 : 0) - (this.keys.has('KeyA') || this.keys.has('ArrowLeft') ? 1 : 0);
    moveFwd += -this.joyY;
    moveRight += this.joyX;

    const inputLen = Math.hypot(moveFwd, moveRight);
    if (inputLen > 1) {
      moveFwd /= inputLen;
      moveRight /= inputLen;
    }

    if (this.noclip) {
      const speed = 16;
      const fwdVec = _vecA.set(0, 0, -1).applyEuler(_euler.set(this.playerPitch, this.playerYaw, 0, 'YXZ'));
      const rightVec = _vecB.set(1, 0, 0).applyEuler(_euler.set(0, this.playerYaw, 0, 'YXZ'));
      this.playerPos.addScaledVector(fwdVec, moveFwd * speed * dt);
      this.playerPos.addScaledVector(rightVec, moveRight * speed * dt);
      if (this.keys.has('Space')) this.playerPos.y += speed * dt;
      if (this.keys.has('ControlLeft')) this.playerPos.y -= speed * dt;
      return;
    }

    const wDef = WEAPONS[this.getActiveWeapon()];
    let maxSpeed = wDef.moveSpeed;
    if (this.playerCrouching) maxSpeed *= 0.54;
    if (this.keys.has('ShiftLeft')) maxSpeed *= 0.6;
    if (this.scopeLevel > 0) maxSpeed *= 0.52;
    if (this.phase === 'freeze') maxSpeed = 0;

    const sinY = Math.sin(this.playerYaw);
    const cosY = Math.cos(this.playerYaw);
    const wishX = (-sinY * moveFwd + cosY * moveRight) * maxSpeed;
    const wishZ = (-cosY * moveFwd - sinY * moveRight) * maxSpeed;

    // Crisp counter-strafing acceleration / friction
    const accel = inputLen > 0.05 ? 18 : 22;
    this.playerVel.x = THREE.MathUtils.damp(this.playerVel.x, wishX, accel, dt);
    this.playerVel.z = THREE.MathUtils.damp(this.playerVel.z, wishZ, accel, dt);

    // Jump buffer countdown & crisp grounded jump
    if (this.jumpBufferTimer > 0) this.jumpBufferTimer -= dt;
    if ((this.keys.has('Space') || this.jumpBufferTimer > 0) && this.playerGrounded && this.phase !== 'freeze') {
      this.playerVel.y = 6.9;
      this.playerGrounded = false;
      this.jumpBufferTimer = 0;
      soundManager.playJump(getSurfaceType(this.map.id, this.playerPos.x, this.playerPos.z, this.playerPos.y));
    }

    this.prevPlayerVelY = this.playerVel.y;
    this.wasGrounded = this.playerGrounded;
    this.playerVel.y -= 18.5 * dt;

    // Move & resolve horizontal AABB collisions separately on X and Z for smooth wall sliding
    const r = 0.42;
    const height = this.playerCrouching ? 1.25 : 1.75;
    const nextX = this.playerPos.x + this.playerVel.x * dt;
    if (!this.collidesAABB(nextX, this.playerPos.y, this.playerPos.z, r, height)) {
      this.playerPos.x = nextX;
    } else {
      this.playerVel.x = 0;
    }
    const nextZ = this.playerPos.z + this.playerVel.z * dt;
    if (!this.collidesAABB(this.playerPos.x, this.playerPos.y, nextZ, r, height)) {
      this.playerPos.z = nextZ;
    } else {
      this.playerVel.z = 0;
    }

    this.playerPos.y += this.playerVel.y * dt;
    const floorY = this.getFloorHeightAt(this.playerPos.x, this.playerPos.z, this.playerPos.y);
    if (this.wasGrounded && this.playerVel.y <= 0.5 && Math.abs(floorY - this.playerPos.y) <= 0.52) {
      // Smoothly glue to ascending/descending ramps and low steps
      this.playerPos.y = floorY;
      this.playerVel.y = 0;
      this.playerGrounded = true;
    } else if (this.playerPos.y <= floorY) {
      this.playerPos.y = floorY;
      if (!this.wasGrounded && this.prevPlayerVelY < -2.4) {
        const impact = Math.min(1.15, Math.abs(this.prevPlayerVelY) * 0.11);
        this.landingDip = Math.min(0.14, Math.abs(this.prevPlayerVelY) * 0.015);
        soundManager.playLand(
          getSurfaceType(this.map.id, this.playerPos.x, this.playerPos.z, this.playerPos.y),
          impact
        );
      }
      this.playerVel.y = 0;
      this.playerGrounded = true;
    } else {
      this.playerGrounded = false;
    }

    // Distance-synced weapon bob, idle breathing & surface-aware footsteps
    this.idleBreathPhase += dt * 1.8;
    const hSpeed = Math.hypot(this.playerVel.x, this.playerVel.z);
    const targetBobBlend = this.playerGrounded ? THREE.MathUtils.clamp((hSpeed - 0.6) / 4.2, 0, 1) : 0;
    this.vmBobBlend = THREE.MathUtils.damp(this.vmBobBlend, targetBobBlend, 11, dt);
    if (this.playerGrounded && hSpeed > 0.9) {
      this.weaponBobPhase += hSpeed * dt * (this.playerCrouching ? 2.15 : 1.82);
      this.footstepAccum += hSpeed * dt;
      if (this.footstepAccum > 2.65 && !this.keys.has('ShiftLeft') && !this.playerCrouching) {
        this.footstepAccum = 0;
        soundManager.playFootstep(
          getSurfaceType(this.map.id, this.playerPos.x, this.playerPos.z, this.playerPos.y),
          0.48,
          0
        );
      }
    }

    // Handle continuous automatic fire
    if (this.fireHeld && WEAPONS[this.getActiveWeapon()].automatic) {
      this.tryPrimaryAction();
    }

    // Reload timer with phased mechanical audio (mag_out -> mag_in -> bolt)
    if (this.reloading) {
      this.reloadTimer -= dt;
      const progress = 1 - Math.max(0, this.reloadTimer) / Math.max(0.1, this.reloadDuration);
      if (!this.reloadMagOutPlayed && progress >= 0.14) {
        this.reloadMagOutPlayed = true;
        soundManager.playReloadPhase('mag_out');
      }
      if (!this.reloadMagInPlayed && progress >= 0.56) {
        this.reloadMagInPlayed = true;
        soundManager.playReloadPhase('mag_in');
      }
      if (!this.reloadBoltPlayed && progress >= 0.82) {
        this.reloadBoltPlayed = true;
        soundManager.playReloadPhase('bolt');
      }
      if (this.reloadTimer <= 0) {
        this.reloading = false;
        const wId = this.getActiveWeapon();
        const def = WEAPONS[wId];
        const ammo = this.ammoMap.get(wId);
        if (ammo) {
          const needed = def.magSize - ammo.mag;
          const take = Math.min(needed, ammo.reserve);
          ammo.mag += take;
          ammo.reserve -= take;
        }
      }
    }

    // Plant / Defuse interaction
    this.plantDefuseActive = false;
    if (this.mode === 'competitive' && this.phase !== 'freeze' && this.phase !== 'round_end') {
      const site = this.getSiteUnderPoint(this.playerPos.x, this.playerPos.z);
      const canPlant = this.playerTeam === 'T' && this.hasC4 && !this.bombPlanted && site !== null;
      const distToBomb = Math.hypot(this.playerPos.x - this.bombPos.x, this.playerPos.z - this.bombPos.z);
      const canDefuse = this.playerTeam === 'CT' && this.bombPlanted && distToBomb < 3.4;

      if (this.interactHeld && canPlant && site) {
        this.plantDefuseActive = true;
        this.plantDefuseProgress += dt / 3.0;
        if (this.plantDefuseProgress >= 1) {
          this.plantBomb(site, this.playerPos.x, this.playerPos.z, 'player');
          this.plantDefuseProgress = 0;
        }
      } else if (this.interactHeld && canDefuse) {
        if (!this.defuseRadioSent) {
          this.defuseRadioSent = true;
          this.emitRadio('Defusing the bomb!');
        }
        this.plantDefuseActive = true;
        const defuseTime = this.playerHasDefuseKit ? 2.8 : 5.2;
        this.plantDefuseProgress += dt / defuseTime;
        if (this.plantDefuseProgress >= 1) {
          this.playerDefuses += 1;
          this.roundDefuserId = 'player';
          this.callbacks.onMissionEvent('bomb_action');
          soundManager.play('bomb_defused', 0.9);
          this.finishRound('CT', 'bomb_defused');
          this.plantDefuseProgress = 0;
        }
      } else {
        this.plantDefuseProgress = Math.max(0, this.plantDefuseProgress - dt * 2);
      }
    }
  }

  private plantBomb(site: 'A' | 'B', x: number, z: number, planter: string): void {
    this.bombPlanted = true;
    this.bombSite = site;
    this.bombTimer = BOMB_TIME_SEC;
    this.bombBeepTimer = 0.8;
    const floorY = this.getFloorHeightAt(x, z, 2.5);
    this.bombPos.set(x, floorY + 0.05, z);
    this.bombMesh.position.copy(this.bombPos);
    this.bombMesh.visible = true;
    this.phase = 'bomb_planted';
    this.roundPlanterId = planter;
    soundManager.play('bomb_planted', 0.9);
    this.emitRadio(`Bomb has been planted at Site ${site}!`);

    if (planter === 'player') {
      this.hasC4 = false;
      this.playerPlants += 1;
      this.playerMoney = clampMoney(this.playerMoney + 300);
      this.callbacks.onMissionEvent('bomb_action');
      this.switchSlot(this.primaryWeapon ? 1 : 2);
    }
  }

  private getFloorHeightAt(x: number, z: number, curY: number): number {
    return resolveFloorHeight(
      x,
      z,
      curY,
      this.map.colliders,
      this.map.groundSurfaces,
      this.map.depressedSurfaces
    );
  }

  private collidesAABB(x: number, y: number, z: number, r: number, h: number): boolean {
    return collidesWithAABB(x, y, z, r, h, this.map.colliders);
  }

  private updateBots(dt: number): void {
    const stats = getBotDifficultyStats(this.difficulty);
    const accuracy = stats.accuracy;
    const botSpeed = stats.speed;

    for (const bot of this.bots) {
      if (!bot.alive) {
        if (bot.koTimer > 0) {
          bot.koTimer -= dt;
          const dp = computeBotDeathPose(1 - Math.max(0, bot.koTimer) / 0.45);
          bot.refs.group.rotation.x = dp.bodyPitch;
          bot.refs.leftKnee.rotation.x = dp.kneeBend;
          bot.refs.rightKnee.rotation.x = dp.kneeBend * 0.72;
          bot.refs.upperBody.position.y = Math.max(0.4, 0.88 - dp.hipDrop);
          bot.refs.headGroup.rotation.x = dp.headPitch;
          bot.refs.weaponPivot.rotation.x = dp.weaponDrop;
          if (bot.koTimer <= 0) bot.refs.group.visible = false;
        }
        if (this.mode === 'deathmatch' || this.mode === 'practice' || this.mode === 'tdm' || this.mode === 'ffa') {
          bot.respawnTimer -= dt;
          if (bot.respawnTimer <= 0) {
            const spPool = this.mode === 'tdm' ? (bot.team === 'CT' ? this.map.spawnsCT : this.map.spawnsT) : [...this.map.spawnsCT, ...this.map.spawnsT];
            const sp = spPool[Math.floor(Math.random() * spPool.length)];
            const rx = sp.x + (Math.random() - 0.5) * 2.4;
            const rz = sp.z + (Math.random() - 0.5) * 2.4;
            if (!this.collidesAABB(rx, sp.y, rz, 0.42, 1.7)) {
              bot.x = rx;
              bot.z = rz;
            } else {
              bot.x = sp.x;
              bot.z = sp.z;
            }
            bot.y = this.getFloorHeightAt(bot.x, bot.z, sp.y + 0.5);
            bot.hp = 100;
            bot.alive = true;
            bot.refs.group.visible = true;
            bot.refs.group.rotation.x = 0;
            bot.vx = 0;
            bot.vz = 0;
            bot.speed = 0;
            bot.recoilKick = 0;
            bot.crouchBlend = 0;
            bot.prevY = bot.y;
            bot.landDip = 0;
            bot.reloading = false;
            bot.reloadTimer = 0;
            bot.magAmmo = WEAPONS[bot.weapon]?.magSize ?? 25;
            bot.refs.leftKnee.rotation.x = 0;
            bot.refs.rightKnee.rotation.x = 0;
            bot.refs.headGroup.rotation.set(0, 0, 0);
            bot.refs.upperBody.position.y = 0.88;
            bot.refs.upperBody.rotation.set(0, 0, 0);
            const near = findNearestWaypoint(this.map.waypoints, bot.x, bot.z, this.map.colliders, 0.42);
            bot.waypointId = near.id;
            bot.prevWaypointId = '';
            bot.nextWaypointId = near.neighbors[0] ?? near.id;
            bot.stuckCheckTimer = 0.65;
            bot.lastCheckX = bot.x;
            bot.lastCheckZ = bot.z;
            bot.stuckCount = 0;
            bot.avoidTimer = 0;
          }
        }
        continue;
      }

      // Hit flash & animation timers decay
      if (bot.hitFlashTimer > 0) {
        bot.hitFlashTimer -= dt;
        (bot.refs.torsoMesh.material as THREE.MeshStandardMaterial).emissive.setHex(
          bot.hitFlashTimer > 0 ? 0xffffff : 0x000000
        );
      }
      if (bot.blindTimer > 0) bot.blindTimer -= dt;
      if (bot.fireCooldown > 0) bot.fireCooldown -= dt;
      if (bot.muzzleTimer > 0) {
        bot.muzzleTimer -= dt;
        if (bot.muzzleTimer <= 0) bot.refs.muzzleFlash.visible = false;
      }
      if (bot.investigateTimer > 0) {
        bot.investigateTimer -= dt;
        if (bot.investigateTimer <= 0) bot.investigatePos = null;
      }
      if (bot.reloading) {
        bot.reloadTimer -= dt;
        if (bot.reloadTimer <= 0) {
          bot.reloading = false;
          bot.magAmmo = WEAPONS[bot.weapon]?.magSize ?? 25;
        }
      }
      bot.recoilKick = THREE.MathUtils.damp(bot.recoilKick, 0, 14, dt);
      bot.landDip = THREE.MathUtils.damp(bot.landDip, 0, 12, dt);
      bot.idlePhase += dt * 2.1;

      if (this.phase === 'freeze') {
        // Gentle idle breathing during freeze time instead of frozen statues
        bot.refs.upperBody.position.y = 0.88 + Math.sin(bot.idlePhase) * 0.014;
        bot.refs.upperBody.rotation.set(0, Math.sin(bot.idlePhase * 0.5) * 0.04, 0);
        bot.refs.weaponPivot.position.set(0.24, 0.44, -0.2);
        bot.refs.weaponPivot.rotation.set(0, 0, 0);
        bot.refs.leftLeg.rotation.x = THREE.MathUtils.damp(bot.refs.leftLeg.rotation.x, 0, 10, dt);
        bot.refs.rightLeg.rotation.x = THREE.MathUtils.damp(bot.refs.rightLeg.rotation.x, 0, 10, dt);
        bot.refs.group.position.set(bot.x, bot.y, bot.z);
        bot.refs.group.rotation.y = bot.yaw;
        continue;
      }

      // Acquire nearest visible enemy (blocked by walls & smoke!)
      let targetPos: THREE.Vector3 | null = null;
      let targetIsPlayer = false;
      let targetBot: BotActor | null = null;
      let bestDist = 36;

      if (bot.blindTimer <= 0.15) {
        const botEye = _vecA.set(bot.x, bot.y + 1.5, bot.z);

        // Check host player
        if (this.playerAlive && this.isHostilePair(bot.team, bot.id, this.playerTeam, 'player') && !this.noclip) {
          const pEye = _vecB.set(this.playerPos.x, this.playerPos.y + (this.playerCrouching ? 1.05 : 1.5), this.playerPos.z);
          const d = botEye.distanceTo(pEye);
          if (d < bestDist && !this.isBlockedBySmoke(botEye, pEye) && this.hasClearWorldLOS(botEye, pEye)) {
            bestDist = d;
            targetPos = pEye.clone();
            targetIsPlayer = true;
          }
        }

        // Check remote online human players (host-authoritative)
        let targetRemoteHuman: RemoteHumanActor | null = null;
        for (const rh of this.remoteHumans.values()) {
          if (!rh.alive || !this.isHostilePair(bot.team, bot.id, rh.team, rh.uid)) continue;
          const rEye = _vecB.set(rh.x, rh.y + (rh.crouch ? 1.05 : 1.5), rh.z);
          const d = botEye.distanceTo(rEye);
          if (d < bestDist && !this.isBlockedBySmoke(botEye, rEye) && this.hasClearWorldLOS(botEye, rEye)) {
            bestDist = d;
            targetPos = rEye.clone();
            targetIsPlayer = false;
            targetRemoteHuman = rh;
          }
        }

        // Check enemy bots
        for (const other of this.bots) {
          if (!other.alive || !this.isHostilePair(bot.team, bot.id, other.team, other.id)) continue;
          const oEye = _vecB.set(other.x, other.y + 1.5, other.z);
          const d = botEye.distanceTo(oEye);
          if (d < bestDist && !this.isBlockedBySmoke(botEye, oEye) && this.hasClearWorldLOS(botEye, oEye)) {
            bestDist = d;
            targetPos = oEye.clone();
            targetIsPlayer = false;
            targetBot = other;
            targetRemoteHuman = null;
          }
        }
        (bot as unknown as { _targetRemoteHuman?: RemoteHumanActor | null })._targetRemoteHuman = targetRemoteHuman;
      }

      let wishX = 0;
      let wishZ = 0;
      let targetYaw = bot.yaw;
      let wantCrouch = false;

      let isStationaryTask = false;
      if (targetPos && this.mode !== 'practice') {
        const dx = targetPos.x - bot.x;
        const dz = targetPos.z - bot.z;
        targetYaw = Math.atan2(-dx, -dz);
        bot.stuckCount = 0;
        bot.stuckCheckTimer = 0.65;
        bot.lastCheckX = bot.x;
        bot.lastCheckZ = bot.z;
        bot.investigatePos = null;
        bot.investigateTimer = 0;

        if (!bot.hadTarget) {
          bot.hadTarget = true;
          bot.reactionTimer = stats.reactionTime * (0.85 + Math.random() * 0.35);
        } else if (bot.reactionTimer > 0) {
          bot.reactionTimer -= dt;
        }

        // Tactical jiggle-strafe scaled by difficulty
        if (stats.strafeSpeed > 0) {
          bot.strafeTimer -= dt;
          if (bot.strafeTimer <= 0) {
            bot.strafeSign *= -1;
            bot.strafeTimer = (this.difficulty === 'expert' ? 0.38 : 0.55) + Math.random() * 0.65;
          }
          const strafeDist = Math.hypot(dx, dz) || 1;
          const rx = -dz / strafeDist;
          const rz = dx / strafeDist;
          wishX = rx * bot.strafeSign * stats.strafeSpeed;
          wishZ = rz * bot.strafeSign * stats.strafeSpeed;
        }
        wantCrouch = bestDist > 12 && bot.fireCooldown > 0 && this.difficulty !== 'easy';
        isStationaryTask = true;

        if (!bot.reloading && bot.fireCooldown <= 0 && bot.reactionTimer <= 0) {
          if (bot.magAmmo <= 0) {
            bot.reloading = true;
            bot.reloadTimer = Math.max(1.4, WEAPONS[bot.weapon]?.reloadTime ?? 1.9);
          } else {
            bot.magAmmo -= 1;
            bot.fireCooldown = stats.fireIntervalMin + Math.random() * stats.fireIntervalRand;
            bot.recoilKick = 0.095;
            bot.refs.muzzleFlash.visible = true;
            bot.muzzleTimer = 0.055;
            const sp = computeSpatialAudio(
              this.playerPos.x,
              this.playerPos.z,
              this.playerYaw,
              bot.x,
              bot.z,
              52
            );
            if (sp.gain > 0.02) {
              soundManager.play(
                bot.weapon as 'ak47' | 'm4a1s' | 'awp' | 'usps',
                0.38 * sp.gain,
                0.06,
                sp.pan
              );
            }

            const targetHuman = (bot as unknown as { _targetRemoteHuman?: RemoteHumanActor | null })._targetRemoteHuman ?? null;
            if (Math.random() < accuracy) {
              const hs = Math.random() < stats.headshotChance;
              if (targetIsPlayer) {
                this.damagePlayer(hs ? 52 : 16, bot, hs);
              } else if (targetHuman) {
                const bDef = WEAPONS[bot.weapon];
                const bDmg = calculateWeaponDamage({
                  weapon: bDef,
                  hitZone: hs ? 'head' : 'chest',
                  targetArmor: targetHuman.armor,
                  targetHasHelmet: targetHuman.hasHelmet,
                  distance: bestDist,
                  wallbang: false,
                });
                this.applyAuthoritativeDamageToRemoteHuman(
                  targetHuman,
                  Math.min(hs ? 52 : 18, bDmg.hpDamage),
                  bDmg.armorDamage,
                  bot.weapon,
                  hs,
                  false,
                  bot.id,
                  bot.team
                );
              } else if (targetBot) {
                this.damageBot(targetBot, hs ? 75 : 24, 6, bot.weapon, hs, false, hs ? 'head' : 'chest', bot.id);
              }
            }
          }
        }
      } else {
        bot.hadTarget = false;
        // Smart randomized tactical waypoint routing (fake-and-rotate, multi-angle retakes, post-plant guards!)
        let goalX = bot.x;
        let goalZ = bot.z;
        let hasDirectGoal = false;
        const pools = this.getMapTacticalPools();

        const stepAlongPath = (goalId: string, usePenalty = true) => {
          const wpCur = this.map.waypoints.find((w) => w.id === bot.nextWaypointId);
          if (!wpCur || Math.hypot(bot.x - wpCur.x, bot.z - wpCur.z) < 2.25) {
            const nearest = findNearestWaypoint(this.map.waypoints, bot.x, bot.z, this.map.colliders, 0.42);
            const path = findWaypointPath(this.map.waypoints, nearest.id, goalId, {
              randomize: true,
              penaltyIds: usePenalty ? bot.routePenaltyIds : undefined,
            });
            if (path.length >= 2) {
              bot.prevWaypointId = bot.waypointId;
              bot.waypointId = path[0];
              bot.nextWaypointId = path[1];
            } else if (path.length === 1) {
              bot.nextWaypointId = path[0];
            }
          }
        };

        if (this.bombPlanted && bot.team === 'CT' && this.mode === 'competitive') {
          const distToBomb = Math.hypot(bot.x - this.bombPos.x, bot.z - this.bombPos.z);
          if (distToBomb < 2.8) {
            isStationaryTask = true;
            wantCrouch = true;
            bot.defuseProgress += dt / 5.5;
            if (bot.defuseProgress >= 1) {
              this.roundDefuserId = bot.id;
              soundManager.play('bomb_defused', 0.9);
              this.finishRound('CT', 'bomb_defused');
            }
          } else if (
            distToBomb < 10.5 &&
            isSegmentClearAABB(bot.x, bot.z, this.bombPos.x, this.bombPos.z, this.map.colliders, 0.42, 1.7, 0.35, bot.y)
          ) {
            goalX = this.bombPos.x;
            goalZ = this.bombPos.z;
            hasDirectGoal = true;
          } else {
            const bombWpId = this.bombSite === 'B' ? 'site_b' : 'site_a';
            stepAlongPath(bombWpId, true);
          }
        } else if (this.bombPlanted && bot.team === 'T' && this.mode === 'competitive') {
          // Post-plant: surviving T bots guard the planted site from varied angles & shuffle positions
          const guardPool = this.bombSite === 'B' ? pools.siteB : pools.siteA;
          if (!guardPool.includes(bot.goalWaypointId)) {
            bot.goalWaypointId = this.pickRandomFrom(guardPool, this.bombSite === 'B' ? 'site_b' : 'site_a');
            bot.holdTimer = 4 + Math.random() * 5;
          }
          const goalWp = this.map.waypoints.find((w) => w.id === bot.goalWaypointId);
          if (goalWp && Math.hypot(bot.x - goalWp.x, bot.z - goalWp.z) < 2.6) {
            bot.holdTimer -= dt;
            if (bot.holdTimer > 0) {
              isStationaryTask = true;
              wantCrouch = Math.sin(bot.idlePhase) > 0.25;
            } else {
              bot.goalWaypointId = this.pickRandomFrom(guardPool, this.bombSite === 'B' ? 'site_b' : 'site_a');
              bot.holdTimer = 4 + Math.random() * 6;
            }
          } else {
            stepAlongPath(bot.goalWaypointId, true);
          }
        } else if (bot.hasC4 && !this.bombPlanted && this.getSiteUnderPoint(bot.x, bot.z)) {
          const site = this.getSiteUnderPoint(bot.x, bot.z)!;
          // If this is a fake strat and we haven't rotated yet, sometimes abort fake and rotate early!
          if (
            this.roundFakeSite &&
            site === this.roundFakeSite &&
            !bot.hasRotated &&
            bot.rotateTimer <= 2.5
          ) {
            bot.hasRotated = true;
            bot.goalWaypointId = this.roundTargetSite === 'B' ? 'site_b' : 'site_a';
            bot.routePenaltyIds = new Set(this.pickRandomRoutePenalty(this.roundTargetSite));
            stepAlongPath(bot.goalWaypointId, true);
          } else {
            isStationaryTask = true;
            wantCrouch = true;
            bot.plantProgress += dt / 3.0;
            if (bot.plantProgress >= 1) {
              bot.hasC4 = false;
              bot.refs.c4BackMesh.visible = false;
              this.plantBomb(site, bot.x, bot.z, bot.id);
            }
          }
        } else if (bot.hasC4 && !this.bombPlanted) {
          // Fake-and-rotate or spontaneous mid-round audible switch to opposite site
          bot.rotateTimer -= dt;
          if (bot.rotateTimer <= 0 && !bot.hasRotated) {
            bot.hasRotated = true;
            const switchTo =
              this.roundFakeSite && bot.goalWaypointId === (this.roundFakeSite === 'B' ? 'site_b' : 'site_a')
                ? this.roundTargetSite
                : Math.random() < 0.45
                  ? (bot.goalWaypointId === 'site_b' ? 'A' : 'B')
                  : (bot.goalWaypointId === 'site_b' ? 'B' : 'A');
            bot.goalWaypointId = switchTo === 'B' ? 'site_b' : 'site_a';
            bot.routePenaltyIds = new Set(this.pickRandomRoutePenalty(switchTo));
            const nearest = findNearestWaypoint(this.map.waypoints, bot.x, bot.z, this.map.colliders, 0.42);
            const path = findWaypointPath(this.map.waypoints, nearest.id, bot.goalWaypointId, {
              randomize: true,
              penaltyIds: bot.routePenaltyIds,
            });
            if (path.length >= 2) bot.nextWaypointId = path[1];
          }
          const targetWpId = bot.goalWaypointId === 'site_b' ? 'site_b' : 'site_a';
          stepAlongPath(targetWpId, true);
        } else {
          // Non-carrier T, CT defenders, Deathmatch & Practice bots dynamically rotate or investigate gunfire
          if (bot.investigatePos && !bot.hasC4 && this.difficulty !== 'easy') {
            const dInv = Math.hypot(bot.investigatePos.x - bot.x, bot.investigatePos.z - bot.z);
            if (dInv < 3.0) {
              bot.investigatePos = null;
              bot.investigateTimer = 0;
            } else {
              const invWp = findNearestWaypoint(
                this.map.waypoints,
                bot.investigatePos.x,
                bot.investigatePos.z,
                this.map.colliders,
                0.42
              );
              bot.goalWaypointId = invWp.id;
            }
          }
          bot.rotateTimer -= dt;
          if (bot.rotateTimer <= 0 && !bot.investigatePos) {
            bot.hasRotated = true;
            const allTargets = [...pools.siteA, ...pools.siteB, ...pools.mid];
            const filtered = allTargets.filter((id) => id !== bot.goalWaypointId);
            bot.goalWaypointId = this.pickRandomFrom(filtered.length > 0 ? filtered : allTargets, 'site_a');
            const penaltySite: 'A' | 'B' = Math.random() < 0.5 ? 'A' : 'B';
            bot.routePenaltyIds = new Set(
              Math.random() < 0.55 ? this.pickRandomRoutePenalty(penaltySite) : []
            );
            bot.rotateTimer = this.mode === 'competitive' ? 11 + Math.random() * 11 : 7 + Math.random() * 8;
            const nearest = findNearestWaypoint(this.map.waypoints, bot.x, bot.z, this.map.colliders, 0.42);
            const path = findWaypointPath(this.map.waypoints, nearest.id, bot.goalWaypointId, {
              randomize: true,
              penaltyIds: bot.routePenaltyIds,
            });
            if (path.length >= 2) bot.nextWaypointId = path[1];
          }

          const goalWp = this.map.waypoints.find((w) => w.id === bot.goalWaypointId);
          if (goalWp && Math.hypot(bot.x - goalWp.x, bot.z - goalWp.z) < 2.5) {
            bot.holdTimer -= dt;
            if (bot.holdTimer > 0 && this.mode === 'competitive') {
              isStationaryTask = true;
              wantCrouch = Math.sin(bot.idlePhase) > 0.35;
            } else {
              // Pick a fresh random rotation target after holding angle
              const choices =
                bot.team === 'CT'
                  ? Math.random() < 0.5
                    ? [...pools.siteA, ...pools.siteB]
                    : pools.mid
                  : [...pools.siteA, ...pools.siteB, ...pools.mid];
              const nextPool = choices.filter((id) => id !== bot.goalWaypointId);
              bot.goalWaypointId = this.pickRandomFrom(nextPool.length > 0 ? nextPool : choices, 'site_a');
              bot.holdTimer = 2.0 + Math.random() * 3.8;
              stepAlongPath(bot.goalWaypointId, true);
            }
          } else {
            stepAlongPath(bot.goalWaypointId, true);
          }
        }

        if (!isStationaryTask) {
          if (!hasDirectGoal) {
            const wp = this.map.waypoints.find((w) => w.id === bot.nextWaypointId) ?? this.map.waypoints[0];
            goalX = wp.x;
            goalZ = wp.z;
          }

          const dx = goalX - bot.x;
          const dz = goalZ - bot.z;
          const dist = Math.hypot(dx, dz);
          if (dist > 0.35) {
            let nx = dx / dist;
            let nz = dz / dist;

            // Obstacle-avoidance whisker steering so bots smoothly slide around crates & doorways
            const probeX = bot.x + nx * 0.95;
            const probeZ = bot.z + nz * 0.95;
            const blockedAhead = pointHitsAABB(probeX, probeZ, this.map.colliders, 0.42, 1.7, bot.y);

            if (bot.avoidTimer > 0) {
              bot.avoidTimer -= dt;
              const rx = -nz * bot.avoidDir;
              const rz = nx * bot.avoidDir;
              nx = nx * 0.35 + rx * 0.94;
              nz = nz * 0.35 + rz * 0.94;
              const nLen = Math.hypot(nx, nz) || 1;
              nx /= nLen;
              nz /= nLen;
            } else if (blockedAhead) {
              const leftX = -nz;
              const leftZ = nx;
              const leftClear = !pointHitsAABB(bot.x + leftX * 1.15, bot.z + leftZ * 1.15, this.map.colliders, 0.42, 1.7, bot.y);
              const rightClear = !pointHitsAABB(bot.x - leftX * 1.15, bot.z - leftZ * 1.15, this.map.colliders, 0.42, 1.7, bot.y);
              if (leftClear && !rightClear) bot.avoidDir = 1;
              else if (rightClear && !leftClear) bot.avoidDir = -1;
              bot.avoidTimer = 0.42;
              nx = leftX * bot.avoidDir;
              nz = leftZ * bot.avoidDir;
            }

            targetYaw = Math.atan2(-nx, -nz);
            wishX = nx * botSpeed;
            wishZ = nz * botSpeed;
          }
        }
      }

      // Gentle doorway-friendly separation so bots file through cleanly without wedging
      for (const other of this.bots) {
        if (other === bot || !other.alive) continue;
        const sdx = bot.x - other.x;
        const sdz = bot.z - other.z;
        const sd = Math.hypot(sdx, sdz);
        if (sd > 0.01 && sd < 1.05) {
          const push = (1.05 - sd) * 1.45;
          const px = (sdx / sd) * push;
          const pz = (sdz / sd) * push;
          if (!pointHitsAABB(bot.x + px * 0.15, bot.z + pz * 0.15, this.map.colliders, 0.42, 1.7, bot.y)) {
            wishX += px;
            wishZ += pz;
          }
        }
      }

      // Smooth damped velocity & shortest-arc turning (eliminates robotic snapping!)
      const turnRate = targetPos ? 12 : 7.5;
      bot.yaw = dampAngle(bot.yaw, targetYaw, turnRate, dt);
      bot.vx = THREE.MathUtils.damp(bot.vx, wishX, targetPos ? 11 : 8, dt);
      bot.vz = THREE.MathUtils.damp(bot.vz, wishZ, targetPos ? 11 : 8, dt);

      const stepX = bot.x + bot.vx * dt;
      const stepZ = bot.z + bot.vz * dt;
      let hitX = false;
      let hitZ = false;
      if (!this.collidesAABB(stepX, bot.y, bot.z, 0.42, 1.7)) bot.x = stepX;
      else {
        bot.vx = 0;
        hitX = true;
      }
      if (!this.collidesAABB(bot.x, bot.y, stepZ, 0.42, 1.7)) bot.z = stepZ;
      else {
        bot.vz = 0;
        hitZ = true;
      }

      // Slide nudge perpendicular to blocked wall so corners never snag
      if (!isStationaryTask && (hitX || hitZ)) {
        const slideSpeed = botSpeed * 0.55;
        if (hitX && !hitZ && Math.abs(bot.vz) < 0.8) {
          const s = bot.avoidDir * slideSpeed * dt;
          if (!this.collidesAABB(bot.x, bot.y, bot.z + s, 0.42, 1.7)) bot.z += s;
        } else if (hitZ && !hitX && Math.abs(bot.vx) < 0.8) {
          const s = bot.avoidDir * slideSpeed * dt;
          if (!this.collidesAABB(bot.x + s, bot.y, bot.z, 0.42, 1.7)) bot.x += s;
        }
      }

      const botFloorY = this.getFloorHeightAt(bot.x, bot.z, bot.y);
      bot.y = THREE.MathUtils.damp(bot.y, botFloorY, 16, dt);

      // Periodic stuck detection & guaranteed self-recovery
      if (!isStationaryTask && Math.hypot(wishX, wishZ) > 0.8) {
        bot.stuckCheckTimer -= dt;
        if (bot.stuckCheckTimer <= 0) {
          const moved = Math.hypot(bot.x - bot.lastCheckX, bot.z - bot.lastCheckZ);
          bot.lastCheckX = bot.x;
          bot.lastCheckZ = bot.z;
          bot.stuckCheckTimer = 0.6;
          if (moved < 0.42) {
            bot.stuckCount += 1;
            bot.avoidDir = bot.avoidDir === 1 ? -1 : 1;
            bot.avoidTimer = 0.55;

            const nearest = findNearestWaypoint(this.map.waypoints, bot.x, bot.z, this.map.colliders, 0.42);
            bot.waypointId = nearest.id;
            if (!isSegmentClearAABB(bot.x, bot.z, nearest.x, nearest.z, this.map.colliders, 0.42, 1.7, 0.35, bot.y) || bot.stuckCount >= 2) {
              // Hard recovery: smoothly pull bot onto nearest guaranteed clear waypoint tile
              const dx = nearest.x - bot.x;
              const dz = nearest.z - bot.z;
              const d = Math.hypot(dx, dz) || 1;
              const hop = Math.min(d, 0.85);
              const nx = bot.x + (dx / d) * hop;
              const nz = bot.z + (dz / d) * hop;
              if (!pointHitsAABB(nx, nz, this.map.colliders, 0.42, 1.7, bot.y)) {
                bot.x = nx;
                bot.z = nz;
              } else if (!pointHitsAABB(nearest.x, nearest.z, this.map.colliders, 0.42, 1.7, bot.y)) {
                bot.x = nearest.x;
                bot.z = nearest.z;
              }
              bot.stuckCount = 0;
              bot.avoidTimer = 0;
            }
            if (nearest.neighbors.length > 0 && Math.hypot(bot.x - nearest.x, bot.z - nearest.z) < 2.2) {
              bot.nextWaypointId = nearest.neighbors[Math.floor(Math.random() * nearest.neighbors.length)];
            } else {
              bot.nextWaypointId = nearest.id;
            }
          } else {
            bot.stuckCount = 0;
          }
        }
      } else {
        bot.stuckCheckTimer = 0.6;
        bot.lastCheckX = bot.x;
        bot.lastCheckZ = bot.z;
        bot.stuckCount = 0;
      }

      bot.speed = Math.hypot(bot.vx, bot.vz);
      const speedRatio = THREE.MathUtils.clamp(bot.speed / botSpeed, 0, 1);
      bot.crouchBlend = THREE.MathUtils.damp(bot.crouchBlend, wantCrouch ? 1 : 0, 10, dt);

      // Distance-synced stride cycle & spatial enemy footsteps
      if (bot.speed > 0.15) {
        bot.walkCycle += bot.speed * dt * 2.35;
      }
      if (bot.speed > 1.6 && bot.team !== this.playerTeam) {
        bot.footstepAccum += bot.speed * dt;
        if (bot.footstepAccum > 2.9) {
          bot.footstepAccum = 0;
          const sp = computeSpatialAudio(
            this.playerPos.x,
            this.playerPos.z,
            this.playerYaw,
            bot.x,
            bot.z,
            24
          );
          if (sp.gain > 0.04) {
            soundManager.playFootstep(
              getSurfaceType(this.map.id, bot.x, bot.z, bot.y),
              0.32 * sp.gain,
              sp.pan
            );
          }
        }
      }

      // Landing squash detection when dropping off crates or ramps
      const vertDrop = bot.prevY - bot.y;
      if (vertDrop > 0.14) {
        bot.landDip = Math.min(0.16, vertDrop * 0.42);
      }
      bot.prevY = bot.y;

      const distToCam = Math.hypot(bot.x - this.playerPos.x, bot.z - this.playerPos.z);
      const lod = computeBotLodTier(distToCam);

      const swing = Math.sin(bot.walkCycle) * 0.56 * speedRatio;
      const leftKneeBend = Math.max(0, -Math.sin(bot.walkCycle - 0.5)) * 0.78 * speedRatio + bot.crouchBlend * 0.62 + bot.landDip * 1.4;
      const rightKneeBend = Math.max(0, Math.sin(bot.walkCycle - 0.5)) * 0.78 * speedRatio + bot.crouchBlend * 0.54 + bot.landDip * 1.4;
      const hipBob = lod === 'far' ? 0 : Math.abs(Math.sin(bot.walkCycle)) * 0.065 * speedRatio;
      const breath = lod === 'far' ? 0 : Math.sin(bot.idlePhase) * 0.012 * (1 - speedRatio);
      const crouchDrop = bot.crouchBlend * 0.24 + bot.landDip;
      const reloadTilt = bot.reloading ? 0.36 : 0;

      bot.refs.group.position.set(bot.x, bot.y, bot.z);
      bot.refs.group.rotation.set(0, bot.yaw, 0);
      bot.refs.leftLeg.rotation.x = swing - bot.crouchBlend * 0.34 - bot.landDip * 0.6;
      bot.refs.rightLeg.rotation.x = -swing - bot.crouchBlend * 0.22 - bot.landDip * 0.6;
      bot.refs.leftKnee.rotation.x = leftKneeBend;
      bot.refs.rightKnee.rotation.x = rightKneeBend;

      // Articulated upper-body lean, stride twist, hip bob, crouch kneel, reload dip, and recoil kick
      bot.refs.upperBody.position.y = 0.88 + hipBob + breath - crouchDrop;
      bot.refs.upperBody.rotation.x = -0.11 * speedRatio - bot.crouchBlend * 0.12 - bot.recoilKick * 0.4 - reloadTilt * 0.35;
      if (lod === 'full') {
        bot.refs.upperBody.rotation.y = -Math.sin(bot.walkCycle) * 0.09 * speedRatio + Math.sin(bot.idlePhase * 0.5) * 0.03 * (1 - speedRatio);
        bot.refs.upperBody.rotation.z = Math.cos(bot.walkCycle) * 0.035 * speedRatio;
        bot.refs.headGroup.rotation.x = bot.reloading ? 0.24 : bot.crouchBlend * 0.08 + bot.recoilKick * 0.35;
        bot.refs.headGroup.rotation.y = targetPos ? 0 : Math.sin(bot.idlePhase * 0.6) * 0.08 * (1 - speedRatio);
      } else {
        bot.refs.upperBody.rotation.y = 0;
        bot.refs.upperBody.rotation.z = 0;
        bot.refs.headGroup.rotation.set(bot.reloading ? 0.22 : 0, 0, 0);
      }

      // Weapon sway + aiming posture + reload dip + crisp recoil kick
      bot.refs.weaponPivot.position.set(
        0.24 + (lod === 'full' ? Math.cos(bot.walkCycle) * 0.015 * speedRatio : 0),
        0.44 - reloadTilt * 0.24 + (lod === 'full' ? Math.sin(bot.walkCycle * 2) * 0.012 * speedRatio : 0),
        -0.2 + bot.recoilKick
      );
      bot.refs.weaponPivot.rotation.set(
        bot.recoilKick * 1.9 - reloadTilt * 1.15 + (targetPos ? 0.02 : -0.05 * speedRatio),
        lod === 'full' ? Math.sin(bot.walkCycle) * 0.035 * speedRatio : 0,
        reloadTilt * 0.65
      );
    }
  }

  private updateWorldEffects(dt: number): void {
    // Grenade physics & fuses
    for (let i = this.grenades.length - 1; i >= 0; i--) {
      const g = this.grenades[i];
      g.vel.y -= 16.5 * dt;
      const nextPos = g.pos.clone().addScaledVector(g.vel, dt);
      let hitFloor = false;
      const gFloorY = this.getFloorHeightAt(nextPos.x, nextPos.z, Math.max(g.pos.y, 0.5)) + 0.14;
      if (nextPos.y < gFloorY) {
        nextPos.y = gFloorY;
        g.vel.y *= -0.45;
        g.vel.x *= 0.65;
        g.vel.z *= 0.65;
        hitFloor = true;
      }
      g.pos.copy(nextPos);
      g.mesh.position.copy(g.pos);
      g.mesh.rotation.x += dt * 6;
      g.fuse -= dt;

      const isFireGrenade = g.type === 'molotov' || g.type === 'incendiary';
      if (g.fuse <= 0 || (isFireGrenade && hitFloor && g.fuse < 1.65)) {
        this.scene.remove(g.mesh);
        this.grenades.splice(i, 1);
        if (g.type === 'smoke') {
          this.createSmokeCloud(g.pos);
          soundManager.play('smoke', 0.8);
        } else if (g.type === 'flash') {
          this.detonateFlash(g.pos, g.ownerId, g.ownerTeam);
        } else if (isFireGrenade) {
          this.createFireZone(g.pos, g.ownerId, g.ownerTeam);
          soundManager.play(g.type, 0.85);
        } else {
          this.detonateHE(g.pos, g.ownerId, g.ownerTeam);
        }
      }
    }

    // Active fire zones (Molotov / Incendiary burn damage & flickering flames)
    for (let i = this.fireZones.length - 1; i >= 0; i--) {
      const f = this.fireZones[i];
      f.life -= dt;

      // Smoke extinguishes fire if thrown inside
      let extinguished = false;
      for (const s of this.smokes) {
        if (Math.hypot(s.pos.x - f.pos.x, s.pos.z - f.pos.z) <= s.radius + f.radius * 0.65) {
          extinguished = true;
          break;
        }
      }
      if (extinguished || f.life <= 0) {
        this.scene.remove(f.group);
        this.fireZones.splice(i, 1);
        if (extinguished) this.spawnImpactParticles(f.pos, 0xe2e8f0, 8);
        continue;
      }

      const fade = f.life < 1.4 ? Math.max(0.1, f.life / 1.4) : 1;
      for (let c = 0; c < f.group.children.length; c++) {
        const ch = f.group.children[c];
        if (ch.name === 'flame_cone') {
          const pulse = 0.78 + 0.36 * Math.sin(performance.now() * 0.014 + c * 1.7);
          ch.scale.set(fade, pulse * fade, fade);
        }
      }

      f.damageTick -= dt;
      if (f.damageTick <= 0) {
        f.damageTick = 0.25;
        // Burn bots inside radius
        for (const bot of this.bots) {
          if (!bot.alive || bot.team === f.ownerTeam) continue;
          if (Math.hypot(bot.x - f.pos.x, bot.z - f.pos.z) <= f.radius) {
            this.damageBot(
              bot,
              7,
              1,
              f.ownerTeam === 'T' ? 'molotov' : 'incendiary',
              false,
              false,
              'limb',
              f.ownerId
            );
          }
        }
        // Burn player if stepping inside fire
        if (this.playerAlive) {
          const pDist = Math.hypot(this.playerPos.x - f.pos.x, this.playerPos.z - f.pos.z);
          if (pDist <= f.radius) {
            const selfFire = f.ownerTeam === this.playerTeam;
            if (!selfFire || this.mode === 'competitive') {
              this.damagePlayerFromFire(selfFire ? 4 : 7, f.ownerId);
            }
          }
        }
      }
    }

    // Active smoke timers
    for (let i = this.smokes.length - 1; i >= 0; i--) {
      const s = this.smokes[i];
      s.life -= dt;
      if (s.life < 2.2) {
        s.group.scale.setScalar(Math.max(0.01, s.life / 2.2));
      }
      if (s.life <= 0) {
        this.scene.remove(s.group);
        this.smokes.splice(i, 1);
      }
    }

    // 3D ejected brass shell casings
    for (let i = this.shells.length - 1; i >= 0; i--) {
      const sh = this.shells[i];
      sh.life -= dt;
      sh.vel.y -= 14.5 * dt;
      sh.mesh.position.addScaledVector(sh.vel, dt);
      if (sh.mesh.position.y < 0.03) {
        sh.mesh.position.y = 0.03;
        sh.vel.y *= -0.42;
        sh.vel.x *= 0.6;
        sh.vel.z *= 0.6;
      }
      sh.mesh.rotation.x += sh.rotVel.x * dt;
      sh.mesh.rotation.y += sh.rotVel.y * dt;
      sh.mesh.rotation.z += sh.rotVel.z * dt;
      if (sh.life <= 0) {
        this.scene.remove(sh.mesh);
        this.shells.splice(i, 1);
      }
    }

    // Particles
    for (let i = this.particles.length - 1; i >= 0; i--) {
      const p = this.particles[i];
      p.life -= dt;
      p.vel.y -= 12 * dt;
      p.mesh.position.addScaledVector(p.vel, dt);
      p.mesh.scale.setScalar(Math.max(0.05, p.life / p.maxLife));
      if (p.life <= 0) {
        this.scene.remove(p.mesh);
        this.particles.splice(i, 1);
      }
    }

    // Bullet tracers
    for (let i = this.tracers.length - 1; i >= 0; i--) {
      const tr = this.tracers[i];
      tr.life -= dt;
      if (tr.life <= 0) {
        this.scene.remove(tr.line);
        tr.line.geometry.dispose();
        this.tracers.splice(i, 1);
      }
    }
  }

  private updateCameraAndViewmodel(dt: number): void {
    // 1.2s Death-Cam facing killer before switching to teammate Spectate in Competitive
    if (!this.playerAlive && this.mode === 'competitive') {
      if (this.deathCamTimer > 0) {
        this.deathCamTimer = Math.max(0, this.deathCamTimer - dt);
        const dir = _vecA.subVectors(this.playerPos, this.deathCamKillerPos);
        dir.y = 0;
        if (dir.lengthSq() > 0.01) dir.normalize();
        const camPos = _vecB.set(
          this.playerPos.x + dir.x * 0.9,
          this.playerPos.y + 0.62,
          this.playerPos.z + dir.z * 0.9
        );
        this.camera.position.lerp(camPos, Math.min(1, dt * 8));
        this.camera.lookAt(this.deathCamKillerPos);
        this.camera.rotateZ(0.18);
        this.viewModelPivot.visible = false;
        return;
      }

      const aliveAllies = this.bots.filter((b) => b.alive && b.team === this.playerTeam);
      let target = aliveAllies.find((b) => b.id === this.spectateTargetId);
      if (!target && aliveAllies.length > 0) {
        target = aliveAllies[0];
        this.spectateTargetId = target.id;
      }
      if (target) {
        const backX = target.x + Math.sin(target.yaw) * 3.2;
        const backZ = target.z + Math.cos(target.yaw) * 3.2;
        this.camera.position.lerp(new THREE.Vector3(backX, target.y + 2.35, backZ), Math.min(1, dt * 8));
        this.camera.lookAt(target.x, target.y + 1.45, target.z);
        this.viewModelPivot.visible = false;
        return;
      }
    }

    // Smooth crouch eye transition, subtle head-bob, landing dip, and strafe roll tilt
    const targetEye = this.playerCrouching ? 1.1 : 1.62;
    this.currentEyeOffset = THREE.MathUtils.damp(this.currentEyeOffset, targetEye, 13, dt);
    this.landingDip = THREE.MathUtils.damp(this.landingDip, 0, 12, dt);

    const headBob =
      this.scopeLevel === 0 ? Math.sin(this.weaponBobPhase * 2) * 0.028 * this.vmBobBlend : 0;
    const rightDot =
      Math.cos(this.playerYaw) * this.playerVel.x - Math.sin(this.playerYaw) * this.playerVel.z;
    const targetRoll = THREE.MathUtils.clamp(-rightDot * 0.0028, -0.02, 0.02);
    this.cameraRoll = THREE.MathUtils.damp(this.cameraRoll, targetRoll, 11, dt);

    const eyeY = this.playerPos.y + this.currentEyeOffset + headBob - this.landingDip;
    const shakeAmt = this.trauma * this.trauma * 0.045;
    this.trauma = Math.max(0, this.trauma - dt * 2.2);

    this.camera.position.set(
      this.playerPos.x + (Math.random() - 0.5) * shakeAmt,
      eyeY + (Math.random() - 0.5) * shakeAmt,
      this.playerPos.z
    );
    _euler.set(
      this.playerPitch + this.recoilPitch * 0.42 + (Math.random() - 0.5) * shakeAmt,
      this.playerYaw + this.recoilYaw * 0.35,
      this.cameraRoll,
      'YXZ'
    );
    this.camera.quaternion.setFromEuler(_euler);

    // Decay recoil recovery, look sway & weapon draw timer
    this.recoilPitch = THREE.MathUtils.damp(this.recoilPitch, 0, 10, dt);
    this.recoilYaw = THREE.MathUtils.damp(this.recoilYaw, 0, 10, dt);
    this.swayX = THREE.MathUtils.damp(this.swayX, 0, 10, dt);
    this.swayY = THREE.MathUtils.damp(this.swayY, 0, 10, dt);
    if (this.drawTimer > 0) this.drawTimer = Math.max(0, this.drawTimer - dt);
    this.sprayResetTimer -= dt;
    if (this.sprayResetTimer <= 0 && !this.fireHeld) {
      this.sprayIndex = 0;
    }

    // Viewmodel hiding when scoped
    this.viewModelPivot.visible = this.playerAlive && this.scopeLevel === 0 && !this.noclip;
    const bobX = Math.cos(this.weaponBobPhase) * 0.018 * this.vmBobBlend + Math.cos(this.idleBreathPhase * 0.5) * 0.004 * (1 - this.vmBobBlend);
    const bobY = Math.abs(Math.sin(this.weaponBobPhase)) * 0.02 * this.vmBobBlend + Math.sin(this.idleBreathPhase) * 0.005 * (1 - this.vmBobBlend);
    const airLagY = !this.playerGrounded ? THREE.MathUtils.clamp(-this.playerVel.y * 0.008, -0.045, 0.045) : 0;
    const drawDip = this.drawTimer > 0 ? Math.sin((this.drawTimer / 0.24) * Math.PI * 0.5) * 0.22 : 0;
    this.vmKickAmount = THREE.MathUtils.damp(this.vmKickAmount, 0, 15, dt);
    const kickZ = this.vmKickAmount;
    if (this.boltCycleTimer > 0) this.boltCycleTimer = Math.max(0, this.boltCycleTimer - dt);

    // Angled knife slash sweep animation
    let slashOffX = 0;
    let slashOffY = 0;
    let slashOffZ = 0;
    let slashRotX = 0;
    let slashRotY = 0;
    let slashRotZ = 0;
    if (this.knifeSwingTimer > 0) {
      this.knifeSwingTimer = Math.max(0, this.knifeSwingTimer - dt);
      const t = 1 - this.knifeSwingTimer / 0.34;
      const arc = Math.sin(t * Math.PI);
      slashOffX = -0.18 * arc;
      slashOffY = 0.05 * arc;
      slashOffZ = -0.16 * arc;
      slashRotX = -0.65 * arc;
      slashRotY = 0.85 * arc;
      slashRotZ = 0.72 * arc;
    }

    // Smooth CS2-style multi-axis inspect spin/tilt
    let inspRotX = 0;
    let inspRotY = 0;
    let inspRotZ = 0;
    if (this.inspectTimer > 0) {
      this.inspectTimer -= dt;
      const p = Math.sin((this.inspectTimer / 2.4) * Math.PI);
      inspRotX = Math.sin((this.inspectTimer / 2.4) * Math.PI * 2) * 0.22;
      inspRotY = p * 1.35;
      inspRotZ = p * 0.48;
    }

    // Multi-phase reload posture + articulated magazine & bolt/slide/pump motion
    const reloadProgress = this.reloading
      ? THREE.MathUtils.clamp(1 - this.reloadTimer / Math.max(0.1, this.reloadDuration), 0, 1)
      : 0;
    const reloadDip = this.reloading
      ? Math.sin(reloadProgress * Math.PI) * -0.14
      : 0;
    const reloadTiltX = this.reloading
      ? Math.sin(reloadProgress * Math.PI) * -0.34
      : 0;
    const reloadTiltZ = this.reloading
      ? Math.sin(reloadProgress * Math.PI) * 0.38
      : 0;

    if (this.viewModelMesh) {
      const magMesh = this.viewModelMesh.userData.magMesh as THREE.Object3D | undefined;
      if (magMesh && typeof magMesh.userData.baseY === 'number') {
        let magDrop = 0;
        if (this.reloading) {
          if (reloadProgress < 0.28) magDrop = -(reloadProgress / 0.28) * 0.26;
          else if (reloadProgress < 0.56) magDrop = -0.26 * (1 - (reloadProgress - 0.28) / 0.28);
        }
        magMesh.position.y = magMesh.userData.baseY + magDrop;
      }

      const boltMesh = this.viewModelMesh.userData.boltMesh as THREE.Object3D | undefined;
      if (boltMesh && typeof boltMesh.userData.baseZ === 'number') {
        let boltBack = Math.min(0.058, kickZ * 0.72);
        if (this.boltCycleTimer > 0) {
          const bp = 1 - this.boltCycleTimer / Math.max(0.1, this.boltCycleDuration);
          boltBack = Math.max(boltBack, Math.sin(bp * Math.PI) * 0.082);
        } else if (this.reloading && reloadProgress >= 0.74 && reloadProgress <= 0.96) {
          const rp = (reloadProgress - 0.74) / 0.22;
          boltBack = Math.max(boltBack, Math.sin(rp * Math.PI) * 0.072);
        }
        boltMesh.position.z = boltMesh.userData.baseZ + boltBack;
      }
    }

    const crouchShiftY = this.playerCrouching ? -0.018 : 0;
    this.viewModelPivot.position.set(
      0.28 + bobX + this.swayX + slashOffX,
      -0.25 - bobY + this.swayY + reloadDip + airLagY - this.landingDip * 0.5 - drawDip + slashOffY + crouchShiftY,
      -0.5 + kickZ + slashOffZ
    );
    this.viewModelPivot.rotation.set(
      (this.reloading ? reloadTiltX : kickZ * 2.15) - drawDip * 1.4 - this.swayY * 1.2 + slashRotX + inspRotX,
      inspRotY + this.swayX * 1.6 + slashRotY,
      inspRotZ + this.cameraRoll * 1.8 + slashRotZ + reloadTiltZ
    );

    if (this.viewModelMuzzleTimer > 0) {
      this.viewModelMuzzleTimer -= dt;
      if (this.viewModelMuzzleTimer <= 0) this.viewModelMuzzle.visible = false;
    }
  }

  private emitHud(): void {
    const wId = this.getActiveWeapon();
    const ammo = this.ammoMap.get(wId) ?? { mag: 0, reserve: 0 };
    const hSpeed = Math.hypot(this.playerVel.x, this.playerVel.z);
    const spreadRad = calculateSpread({
      weapon: WEAPONS[wId],
      horizontalSpeed: hSpeed,
      grounded: this.playerGrounded,
      crouching: this.playerCrouching,
      scoped: this.scopeLevel > 0,
      scopeLevel: this.scopeLevel,
      sprayIndex: this.sprayIndex,
    });

    const site = this.getSiteUnderPoint(this.playerPos.x, this.playerPos.z);
    const canPlant = this.mode === 'competitive' && this.playerTeam === 'T' && this.hasC4 && !this.bombPlanted && site !== null;
    const distToBomb = Math.hypot(this.playerPos.x - this.bombPos.x, this.playerPos.z - this.bombPos.z);
    const canDefuse = this.mode === 'competitive' && this.playerTeam === 'CT' && this.bombPlanted && distToBomb < 3.4;

    const allRemoteActors: RemoteHumanActor[] = [
      ...Array.from(this.remoteHumans.values()),
      ...Array.from(this.clientBotProxies.values()),
    ];

    const radarActors: RadarActor[] = [
      {
        id: 'player',
        x: this.playerPos.x,
        z: this.playerPos.z,
        yaw: this.playerYaw,
        team: this.playerTeam,
        alive: this.playerAlive,
        isPlayer: true,
        hasC4: this.hasC4,
        spotted: true,
      },
      ...this.bots.map((b) => ({
        id: b.id,
        x: b.x,
        z: b.z,
        yaw: b.yaw,
        team: b.team,
        alive: b.alive,
        isPlayer: false,
        hasC4: b.hasC4,
        spotted:
          (this.mode !== 'ffa' && b.team === this.playerTeam) ||
          Math.hypot(b.x - this.playerPos.x, b.z - this.playerPos.z) < 28,
      })),
      ...allRemoteActors.map((ra) => ({
        id: ra.uid,
        x: ra.x,
        z: ra.z,
        yaw: ra.yaw,
        team: ra.team,
        alive: ra.alive,
        isPlayer: false,
        hasC4: false,
        spotted:
          (this.mode !== 'ffa' && ra.team === this.playerTeam) ||
          Math.hypot(ra.x - this.playerPos.x, ra.z - this.playerPos.z) < 32,
      })),
    ];

    const scoreboard: ScoreboardRow[] = [
      {
        id: 'player',
        name: this.mpSession ? `${this.mpLocalName} (YOU)` : 'YOU',
        team: this.playerTeam,
        alive: this.playerAlive,
        kills: this.playerKills,
        deaths: this.playerDeaths,
        money: this.playerMoney,
        hp: this.playerHP,
        isPlayer: true,
        isBot: false,
        isRemotePlayer: Boolean(this.mpSession),
        pingMs: this.netPingMs,
        hasC4: this.hasC4,
      },
      ...this.bots.map((b) => ({
        id: b.id,
        name: b.name,
        team: b.team,
        alive: b.alive,
        kills: b.kills,
        deaths: b.deaths,
        money: b.money,
        hp: Math.round(b.hp),
        isPlayer: false,
        isBot: true,
        isRemotePlayer: false,
        pingMs: 0,
        hasC4: b.hasC4,
      })),
      ...allRemoteActors.map((ra) => ({
        id: ra.uid,
        name: ra.name,
        team: ra.team,
        alive: ra.alive,
        kills: ra.kills,
        deaths: ra.deaths,
        money: 16000,
        hp: Math.round(ra.hp),
        isPlayer: false,
        isBot: ra.isBot,
        isRemotePlayer: !ra.isBot,
        pingMs: ra.pingMs,
        hasC4: false,
      })),
    ];

    const now = performance.now();
    this.killFeed = this.killFeed.filter((k) => now - k.time < 5500);

    this.callbacks.onHudUpdate({
      screen: this.matchOver ? 'gameover' : this.paused ? 'paused' : 'playing',
      mode: this.mode,
      mapId: this.map.id,
      playerTeam: this.playerTeam,
      phase: this.phase,
      roundNumber: this.roundNumber,
      scoreCT: this.scoreCT,
      scoreT: this.scoreT,
      roundTimer: this.phaseTimer,
      bombTimer: this.bombTimer,
      bombPlanted: this.bombPlanted,
      bombSite: this.bombSite,
      bombHolderId: this.hasC4 ? 'player' : this.bots.find((b) => b.hasC4)?.id ?? null,
      playerHasC4: this.hasC4,
      playerAlive: this.playerAlive,
      hp: Math.round(this.playerHP),
      armor: Math.round(this.playerArmor),
      hasHelmet: this.playerHasHelmet,
      hasDefuseKit: this.playerHasDefuseKit,
      money: this.playerMoney,
      inBuyZone: this.isInBuyZone(),
      activeSlot: this.activeSlot,
      activeWeapon: wId,
      activeSkin: this.equippedSkins[wId] ?? 'default',
      slots: {
        primary: this.primaryWeapon,
        secondary: this.secondaryWeapon,
        melee: 'knife',
        bomb: this.hasC4,
        utilities: [...this.utilities],
      },
      ammoInMag: ammo.mag,
      reserveAmmo: ammo.reserve,
      reloading: this.reloading,
      reloadProgress: this.reloading ? 1 - this.reloadTimer / Math.max(0.1, WEAPONS[wId].reloadTime) : 0,
      scopeLevel: this.scopeLevel,
      spreadPx: Math.min(44, Math.round(spreadRad * 460)),
      crouching: this.playerCrouching,
      isMoving: hSpeed > 1.0,
      canPlant,
      canDefuse,
      plantDefuseProgress: this.plantDefuseProgress,
      interactLabel: canPlant ? 'PLANT C4 [E]' : canDefuse ? 'DEFUSE [E]' : '',
      flashAlpha: this.flashAlpha,
      damageFlash: this.damageFlash,
      killFlash: this.killFlash,
      damageIndicators: this.damageIndicators.map((d) => ({ ...d })),
      hitMarker: this.hitMarker,
      radioCallout: this.radioTimer > 0 ? this.radioCallout : null,
      spectatingName:
        !this.playerAlive && this.mode === 'competitive'
          ? this.bots.find((b) => b.id === this.spectateTargetId && b.alive)?.name ?? null
          : null,
      activeUtilityIndex: this.activeUtilityIndex,
      nearbyDrop: this.findNearbyDrop(),
      roundBanner: this.roundEndBannerTimer > 0 ? this.roundBanner : null,
      roundHighlight: this.roundHighlightTimer > 0 ? this.roundHighlight : null,
      deathCamActive: !this.playerAlive && this.deathCamTimer > 0,
      killFeed: [...this.killFeed],
      radarActors,
      radarSmokes: this.smokes.map((s) => ({ x: s.pos.x, z: s.pos.z, radius: s.radius })),
      radarWalls: this.map.radarWalls,
      radarFloors: this.map.radarFloors,
      radarPolys: this.map.radarPolys,
      radarBounds: this.map.radarBounds,
      radarSiteA: { x: this.map.siteA.x, z: this.map.siteA.z },
      radarSiteB: { x: this.map.siteB.x, z: this.map.siteB.z },
      bombPos: this.bombPlanted ? { x: this.bombPos.x, z: this.bombPos.z, dropped: false, planted: true } : null,
      playerYaw: this.playerYaw,
      scoreboard,
      fps: this.fpsDisplay,
      drawCalls: this.renderer.info.render.calls,
      noclip: this.noclip,
      networkStatus: this.mpSession
        ? {
            enabled: true,
            isHost: this.isMpHost,
            roomCode: this.mpRoom?.roomCode ?? '',
            pingMs: this.netPingMs,
            packetLossPct: this.netPacketLossPct,
            connectionMode: this.netConnectionMode,
            tickRate: this.mpTickRate,
            hostDisconnected: this.hostDisconnected,
            hostDisconnectReason: this.hostDisconnectReason,
          }
        : undefined,
      matchStats: this.matchOver
        ? (() => {
            const arenaEval =
              this.mode === 'tdm' || this.mode === 'ffa' || this.mode === 'deathmatch'
                ? evaluateArenaWinner({
                    mode: this.mode,
                    playerId: 'player',
                    playerTeam: this.playerTeam,
                    playerKills: this.playerKills,
                    scoreCT: this.scoreCT,
                    scoreT: this.scoreT,
                    scoreLimit: this.arenaScoreLimit,
                    actors: scoreboard.map((r) => ({
                      id: r.id,
                      name: r.name,
                      team: r.team,
                      kills: r.kills,
                      deaths: r.deaths,
                    })),
                    timeExpired: true,
                  })
                : null;
            const pScore = this.playerTeam === 'CT' ? this.scoreCT : this.scoreT;
            const eScore = this.playerTeam === 'CT' ? this.scoreT : this.scoreCT;
            const res: 'WIN' | 'LOSS' | 'DRAW' = arenaEval
              ? arenaEval.result
              : pScore > eScore
                ? 'WIN'
                : pScore < eScore
                  ? 'LOSS'
                  : 'DRAW';
            const delta = computeRatingDelta(res, this.playerKills, this.playerDeaths, this.playerMvps);
            const rBefore = this.initialRating;
            const rAfter = Math.max(0, rBefore + delta);
            const rankB = getRankForRating(rBefore);
            const rankA = getRankForRating(rAfter);
            const trans: 'up' | 'down' | 'same' =
              rankA.tier > rankB.tier ? 'up' : rankA.tier < rankB.tier ? 'down' : 'same';
            return {
              kills: this.playerKills,
              deaths: this.playerDeaths,
              headshots: this.playerHeadshots,
              plants: this.playerPlants,
              defuses: this.playerDefuses,
              mvpCount: this.playerMvps,
              mvpName:
                [...scoreboard].sort((a, b) => b.kills - a.kills || a.deaths - b.deaths)[0]?.name ?? 'YOU',
              result: res,
              creditsEarned: (res === 'WIN' ? 420 : 200) + this.playerKills * 15,
              xpEarned: (res === 'WIN' ? 300 : 160) + this.playerKills * 10,
              ratingDelta: delta,
              ratingBefore: rBefore,
              ratingAfter: rAfter,
              rankBefore: rankB,
              rankAfter: rankA,
              rankTransition: trans,
            };
          })()
        : null,
    });
  }

  private afterDraw(cb: () => void): void {
    if (this.contextLost) {
      this.frameId = window.setTimeout(cb, 200);
      return;
    }
    const gl = this.renderer.getContext() as WebGL2RenderingContext;
    const sync = gl.fenceSync?.(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
    if (!sync) {
      this.frameId = window.setTimeout(cb, 80);
      return;
    }
    gl.flush();
    const poll = () => {
      if (this.disposed) {
        gl.deleteSync(sync);
        return;
      }
      const state = gl.getSyncParameter(sync, gl.SYNC_STATUS);
      if (state === gl.UNSIGNALED) {
        this.frameId = window.setTimeout(poll, 5);
      } else {
        gl.deleteSync(sync);
        this.frameId = window.setTimeout(cb, 80);
      }
    };
    this.frameId = window.setTimeout(poll, 5);
  }

  private tick = () => {
    if (this.disposed) return;
    const now = performance.now();
    const rawDt = (now - this.lastFrameMs) / 1000;
    const dt = Math.min(0.05, Math.max(0.001, rawDt));
    this.lastFrameMs = now;

    this.fpsAccum += rawDt;
    this.fpsFrames += 1;
    if (this.fpsAccum >= 0.5) {
      this.fpsDisplay = Math.round(this.fpsFrames / this.fpsAccum);
      this.fpsAccum = 0;
      this.fpsFrames = 0;
    }

    if (!this.paused && !this.matchOver) {
      if (this.hitstopTimer > 0) {
        this.hitstopTimer -= dt;
      } else {
        if (this.fireCooldown > 0) this.fireCooldown -= dt;
        if (this.flashAlpha > 0) this.flashAlpha = Math.max(0, this.flashAlpha - dt * 0.42);
        if (this.damageFlash > 0) this.damageFlash = Math.max(0, this.damageFlash - dt * 1.4);
        if (this.killFlash > 0) this.killFlash = Math.max(0, this.killFlash - dt * 1.9);
        if (this.damageIndicators.length > 0) {
          this.damageIndicators = this.damageIndicators
            .map((d) => ({ ...d, alpha: d.alpha - dt * 1.15 }))
            .filter((d) => d.alpha > 0.02);
        }
        if (this.radioTimer > 0) this.radioTimer -= dt;
        for (const dw of this.droppedWeapons) {
          dw.mesh.rotation.y += dt * 1.4;
        }
        if (this.hitMarkerTimer > 0) {
          this.hitMarkerTimer -= dt;
          if (this.hitMarkerTimer <= 0) this.hitMarker = 'none';
        }
        if (this.roundEndBannerTimer > 0) this.roundEndBannerTimer -= dt;
        if (this.roundHighlightTimer > 0) this.roundHighlightTimer -= dt;

        // Round timer & bomb timer
        if (this.mode === 'competitive') {
          if (this.phase === 'freeze') {
            this.phaseTimer -= dt;
            if (this.phaseTimer <= 0) {
              this.phase = 'live';
              this.phaseTimer = ROUND_TIME_SEC;
            }
          } else if (this.phase === 'live') {
            this.phaseTimer -= dt;
            if (this.phaseTimer <= 0) {
              this.finishRound('CT', 'time');
            }
          } else if (this.phase === 'bomb_planted') {
            this.bombTimer -= dt;
            this.bombBeepTimer -= dt;
            const led = this.bombMesh.getObjectByName('c4_led') as THREE.Mesh | undefined;
            if (led) {
              led.visible = this.bombBeepTimer < getBombBeepInterval(this.bombTimer) * 0.45;
            }
            if (this.bombBeepTimer <= 0) {
              this.bombBeepTimer = getBombBeepInterval(this.bombTimer);
              soundManager.play('c4_beep', 0.72, 0.01);
            }
            if (this.bombTimer <= 0) {
              soundManager.play('bomb_explode', 1.0);
              this.spawnImpactParticles(this.bombPos, 0xf97316, 28);
              this.finishRound('T', 'bomb_exploded');
            }
          } else if (this.phase === 'round_end') {
            this.phaseTimer -= dt;
            if (this.phaseTimer <= 0 && !this.matchOver) {
              this.startRound(false);
            }
          }
        } else if (this.mode === 'tdm' || this.mode === 'ffa' || this.mode === 'deathmatch') {
          if (!this.mpSession || this.isMpHost) {
            this.phaseTimer = Math.max(0, this.phaseTimer - dt);
            if (this.phaseTimer <= 0) {
              this.checkArenaMatchEnd(true);
            }
          }
        }

        this.updatePlayer(dt);
        this.updateBots(dt);
        this.updateRemoteHumans(dt);
        this.updateMultiplayerSync(dt);
        this.updateWorldEffects(dt);
      }
      this.updateCameraAndViewmodel(dt);
    }

    if (!this.contextLost) {
      this.renderer.render(this.scene, this.camera);
    }

    // Throttle React HUD updates to ~12 Hz so UI never stalls 60fps loop
    this.hudEmitAccum += dt;
    if (this.hudEmitAccum >= 0.08) {
      this.hudEmitAccum = 0;
      this.emitHud();
    }

    if (this.isSoftwareGl) {
      this.afterDraw(this.tick);
    } else {
      this.frameId = requestAnimationFrame(this.tick);
    }
  };

  // === Hybrid Player-Hosted Multiplayer Methods ===

  private initMultiplayerNetworking(): void {
    const sess = this.mpSession;
    if (!sess) return;

    this.netMesh = new WebRtcStarMesh({
      roomId: sess.room.roomId,
      localUid: sess.localUid,
      hostUid: sess.room.hostId,
      settings: this.settings,
      callbacks: {
        onPacket: (fromUid, pkt) => this.handleNetPacket(fromUid, pkt),
        onPeerStateChange: (peerUid, mode, pingMs) => {
          const rh = this.remoteHumans.get(peerUid);
          if (rh) {
            rh.connectionMode = mode;
            rh.pingMs = pingMs;
          }
        },
        onHostDisconnected: (reason) => {
          if (this.hostDisconnected || this.disposed) return;
          this.hostDisconnected = true;
          this.hostDisconnectReason = reason;
          this.paused = true;
          this.clearInputs();
          this.safeExitPointerLock();
          this.emitHud();
        },
        onLocalNetworkMetrics: ({ pingMs, packetLossPct, connectionMode }) => {
          this.netPingMs = pingMs;
          this.netPacketLossPct = packetLossPct;
          this.netConnectionMode = connectionMode;
        },
      },
    });

    this.syncRemoteHumanMembers(sess.members);
    this.netMesh.syncMembers(sess.members);

    this.mpRoomUnsub = subscribeRoomAndMembers(
      sess.room.roomId,
      (room) => {
        if (this.disposed) return;
        this.mpRoom = room;
        if (!room || room.status === 'finished') {
          if (!this.isMpHost && !this.matchOver) {
            this.netMesh?.notifyHostRoomClosed('Host menutup room atau pertandingan telah selesai.');
          }
          return;
        }
        if (room.tickRate && room.tickRate !== this.mpTickRate) {
          this.mpTickRate = room.tickRate;
        }
      },
      (members) => {
        if (this.disposed) return;
        const stillInRoom = members.some((m) => m.uid === sess.localUid);
        if (!stillInRoom && !this.isMpHost && !this.matchOver) {
          this.netMesh?.notifyHostRoomClosed('Kamu dikeluarkan dari room atau room berakhir.');
          return;
        }
        this.syncRemoteHumanMembers(members);
        this.netMesh?.syncMembers(members);
      },
      () => {
        // Ignore transient Firestore snapshot warnings while tearing down
      }
    );

    if (this.isMpHost) {
      this.mpHeartbeatId = window.setInterval(() => {
        if (!this.disposed && this.mpRoom && !this.matchOver) {
          void updateRoomStatusAsHost(this.mpRoom.roomId, {
            playerCount: Math.max(1, 1 + this.remoteHumans.size),
          }).catch(() => {});
        }
      }, 12_000);
    }
  }

  private syncRemoteHumanMembers(members: RoomMember[]): void {
    const sess = this.mpSession;
    if (!sess) return;
    const activeIds = new Set<string>();
    for (const m of members) {
      if (m.uid === sess.localUid) continue;
      activeIds.add(m.uid);
      if (!this.remoteHumans.has(m.uid)) {
        const spPool = m.team === 'CT' ? this.map.spawnsCT : this.map.spawnsT;
        const sp = spPool[this.remoteHumans.size % spPool.length];
        const actor = this.createRemoteActor(m.uid, m.displayName, false, m.team, sp.x, sp.y, sp.z, sp.yaw, 'ak47');
        actor.pingMs = m.pingMs;
        actor.connectionMode = m.connectionMode;
        this.remoteHumans.set(m.uid, actor);
      } else {
        const existing = this.remoteHumans.get(m.uid)!;
        existing.team = m.team;
        existing.name = m.displayName;
      }
    }
    for (const [uid, actor] of this.remoteHumans) {
      if (!activeIds.has(uid)) {
        this.scene.remove(actor.refs.group);
        this.remoteHumans.delete(uid);
      }
    }
  }

  private createRemoteActor(
    uid: string,
    name: string,
    isBot: boolean,
    team: Team,
    x: number,
    y: number,
    z: number,
    yaw: number,
    weapon: WeaponId
  ): RemoteHumanActor {
    const refs = buildAgentModel(team, uid, weapon);
    refs.group.add(createActorBadgeSprite(name, isBot, team, this.mode === 'ffa'));
    refs.group.position.set(x, y, z);
    refs.group.rotation.set(0, yaw, 0);
    this.scene.add(refs.group);
    return {
      uid,
      name,
      isBot,
      team,
      alive: true,
      hp: 100,
      armor: 100,
      hasHelmet: true,
      x,
      y,
      z,
      yaw,
      pitch: 0,
      targetX: x,
      targetY: y,
      targetZ: z,
      targetYaw: yaw,
      crouch: false,
      crouchBlend: 0,
      weapon,
      kills: 0,
      deaths: 0,
      pingMs: 0,
      connectionMode: 'connecting',
      refs,
      walkCycle: Math.random() * 4,
      muzzleTimer: 0,
      recoilKick: 0,
      hitFlashTimer: 0,
      lastShotMs: 0,
      respawnTimer: 0,
      footstepAccum: 0,
    };
  }

  private updateMultiplayerSync(dt: number): void {
    if (!this.mpSession || !this.netMesh || this.hostDisconnected) return;
    const interval = 1 / Math.max(10, Math.min(30, this.mpTickRate));

    if (this.isMpHost) {
      this.netSnapAccum += dt;
      if (this.netSnapAccum >= interval) {
        this.netSnapAccum = 0;
        this.broadcastHostSnapshot();
      }
    } else {
      this.netClientAccum += dt;
      if (this.netClientAccum >= interval) {
        this.netClientAccum = 0;
        this.netMesh.sendToHost(
          {
            t: 'cstate',
            seq: this.netSeq++,
            x: Number(this.playerPos.x.toFixed(2)),
            y: Number(this.playerPos.y.toFixed(2)),
            z: Number(this.playerPos.z.toFixed(2)),
            yaw: Number(this.playerYaw.toFixed(3)),
            pitch: Number(this.playerPitch.toFixed(3)),
            crouch: this.playerCrouching,
            weapon: this.getActiveWeapon(),
          },
          false
        );
      }
    }

    // Periodically sync live Ping & ICE mode to Firestore room member card
    this.netMemberSyncAccum += dt;
    if (this.netMemberSyncAccum >= 6.0 && this.mpRoom) {
      this.netMemberSyncAccum = 0;
      void updateMemberStatus(this.mpRoom.roomId, this.mpSession.localUid, {
        pingMs: Math.max(0, Math.round(this.netPingMs)),
        connectionMode: this.netConnectionMode,
      }).catch(() => {});
    }
  }

  private broadcastHostSnapshot(): void {
    if (!this.mpSession || !this.netMesh) return;
    const actors: WireActorState[] = [
      {
        id: this.mpSession.localUid,
        name: this.mpLocalName,
        isBot: false,
        team: this.playerTeam,
        alive: this.playerAlive,
        hp: Math.round(this.playerHP),
        armor: Math.round(this.playerArmor),
        x: Number(this.playerPos.x.toFixed(2)),
        y: Number(this.playerPos.y.toFixed(2)),
        z: Number(this.playerPos.z.toFixed(2)),
        yaw: Number(this.playerYaw.toFixed(3)),
        pitch: Number(this.playerPitch.toFixed(3)),
        crouch: this.playerCrouching,
        weapon: this.getActiveWeapon(),
        kills: this.playerKills,
        deaths: this.playerDeaths,
        pingMs: 0,
      },
      ...Array.from(this.remoteHumans.values()).map((rh) => ({
        id: rh.uid,
        name: rh.name,
        isBot: false,
        team: rh.team,
        alive: rh.alive,
        hp: Math.round(rh.hp),
        armor: Math.round(rh.armor),
        x: Number(rh.x.toFixed(2)),
        y: Number(rh.y.toFixed(2)),
        z: Number(rh.z.toFixed(2)),
        yaw: Number(rh.yaw.toFixed(3)),
        pitch: Number(rh.pitch.toFixed(3)),
        crouch: rh.crouch,
        weapon: rh.weapon,
        kills: rh.kills,
        deaths: rh.deaths,
        pingMs: rh.pingMs,
      })),
      ...this.bots.map((b) => ({
        id: b.id,
        name: b.name,
        isBot: true,
        team: b.team,
        alive: b.alive,
        hp: Math.round(b.hp),
        armor: Math.round(b.armor),
        x: Number(b.x.toFixed(2)),
        y: Number(b.y.toFixed(2)),
        z: Number(b.z.toFixed(2)),
        yaw: Number(b.yaw.toFixed(3)),
        pitch: 0,
        crouch: b.crouchBlend > 0.4,
        weapon: b.weapon,
        kills: b.kills,
        deaths: b.deaths,
        pingMs: 0,
      })),
    ];

    const pkt: WireSnapshotPacket = {
      t: 'snap',
      seq: this.netSeq++,
      serverTime: Date.now(),
      phase: this.phase,
      timer: Number(this.phaseTimer.toFixed(1)),
      scoreCT: this.scoreCT,
      scoreT: this.scoreT,
      matchOver: this.matchOver,
      winner: null,
      actors,
    };
    this.netMesh.broadcastFromHost(pkt, false);
  }

  private handleNetPacket(fromUid: string, pkt: WirePacket): void {
    if (!this.mpSession || this.disposed) return;

    if (this.isMpHost) {
      if (pkt.t === 'cstate') {
        const rh = this.remoteHumans.get(fromUid);
        if (!rh) return;
        rh.targetX = pkt.x;
        rh.targetY = pkt.y;
        rh.targetZ = pkt.z;
        rh.targetYaw = pkt.yaw;
        rh.pitch = pkt.pitch;
        rh.crouch = pkt.crouch;
        rh.weapon = pkt.weapon;
      } else if (pkt.t === 'shot') {
        this.handleRemoteShotOnHost(fromUid, pkt);
      }
      return;
    }

    // Client handling packets from Host
    if (pkt.t === 'snap') {
      this.applyHostSnapshotOnClient(pkt);
    } else if (pkt.t === 'dmg') {
      this.applyDamageEventOnClient(pkt);
    } else if (pkt.t === 'shotfx') {
      this.applyShotFxOnClient(pkt);
    } else if (pkt.t === 'kill') {
      this.applyKillFeedEventOnClient(pkt);
    } else if (pkt.t === 'respawn') {
      this.applyRespawnEventOnClient(pkt);
    } else if (pkt.t === 'ctrl' && pkt.action === 'kick' && pkt.targetUid === this.mpSession.localUid) {
      this.netMesh?.notifyHostRoomClosed('Kamu dikeluarkan dari pertandingan oleh Host.');
    }
  }

  private handleRemoteShotOnHost(fromUid: string, pkt: WireShotPacket): void {
    const shooter = this.remoteHumans.get(fromUid);
    if (!shooter || !shooter.alive || this.matchOver || this.phase === 'freeze') return;
    const wDef = WEAPONS[pkt.weapon] ?? WEAPONS.ak47;
    const nowMs = performance.now();
    if (!validateShotFireRate(shooter.lastShotMs, nowMs, wDef.fireRate)) {
      return; // Host anti-cheat drops fire-rate spam
    }
    shooter.lastShotMs = nowMs;
    shooter.recoilKick = 0.085;
    shooter.muzzleTimer = 0.055;
    shooter.refs.muzzleFlash.visible = true;

    const origin = _rayOrigin.set(pkt.ox, pkt.oy, pkt.oz);
    const dir = _rayDir.set(pkt.dx, pkt.dy, pkt.dz);
    if (dir.lengthSq() < 0.0001) return;
    dir.normalize();

    this.raycaster.set(origin, dir);
    this.raycaster.near = 0.15;
    this.raycaster.far = wDef.range;

    // Collect world walls + bots + other remote humans + local host player proxy
    const hostHitMesh =
      this.playerAlive && this.isHostilePair(shooter.team, shooter.uid, this.playerTeam, 'player')
        ? this.buildTemporaryHostHitMesh()
        : null;
    const enemyMeshes = this.collectEnemyHitMeshes(shooter.team, shooter.uid);
    if (hostHitMesh) enemyMeshes.push(hostHitMesh);

    const hits = this.raycaster.intersectObjects([...this.map.bulletMeshes, ...enemyMeshes], false);
    let tracerEnd = origin.clone().addScaledVector(dir, Math.min(48, wDef.range));
    let wallbang = false;
    let passedWalls = 0;

    for (const hit of hits) {
      const actorId = hit.object.userData.actorId as string | undefined;
      if (actorId) {
        if (actorId === fromUid) continue;
        tracerEnd = hit.point.clone();
        const hitZone = (hit.object.userData.hitZone as HitZone) ?? 'chest';
        if (actorId === 'player') {
          const dmg = calculateWeaponDamage({
            weapon: wDef,
            hitZone,
            targetArmor: this.playerArmor,
            targetHasHelmet: this.playerHasHelmet,
            distance: hit.distance,
            wallbang,
          });
          this.damagePlayer(
            dmg.hpDamage,
            { id: shooter.uid, name: shooter.name, team: shooter.team, weapon: pkt.weapon, x: shooter.x, y: shooter.y, z: shooter.z },
            hitZone === 'head'
          );
          this.netMesh?.sendToPeer(
            shooter.uid,
            {
              t: 'dmg',
              targetId: 'player',
              attackerId: shooter.uid,
              attackerName: shooter.name,
              attackerTeam: shooter.team,
              hpDamage: dmg.hpDamage,
              armorDamage: dmg.armorDamage,
              newHp: Math.max(0, Math.round(this.playerHP)),
              newArmor: Math.max(0, Math.round(this.playerArmor)),
              weapon: pkt.weapon,
              headshot: hitZone === 'head',
              killed: !this.playerAlive,
              ax: shooter.x,
              az: shooter.z,
            },
            true
          );
          break;
        }

        const bot = this.bots.find((b) => b.id === actorId);
        if (bot && bot.alive) {
          const dmg = calculateWeaponDamage({
            weapon: wDef,
            hitZone,
            targetArmor: bot.armor,
            targetHasHelmet: bot.hasHelmet,
            distance: hit.distance,
            wallbang,
          });
          this.damageBot(bot, dmg.hpDamage, dmg.armorDamage, pkt.weapon, hitZone === 'head', wallbang, hitZone, shooter.uid);
          if (bot.alive) {
            this.netMesh?.sendToPeer(
              shooter.uid,
              {
                t: 'dmg',
                targetId: bot.id,
                attackerId: shooter.uid,
                attackerName: shooter.name,
                attackerTeam: shooter.team,
                hpDamage: dmg.hpDamage,
                armorDamage: dmg.armorDamage,
                newHp: Math.round(bot.hp),
                newArmor: Math.round(bot.armor),
                weapon: pkt.weapon,
                headshot: hitZone === 'head',
                killed: false,
                ax: shooter.x,
                az: shooter.z,
              },
              true
            );
          }
          break;
        }

        const targetRh = this.remoteHumans.get(actorId);
        if (targetRh && targetRh.alive) {
          const dmg = calculateWeaponDamage({
            weapon: wDef,
            hitZone,
            targetArmor: targetRh.armor,
            targetHasHelmet: targetRh.hasHelmet,
            distance: hit.distance,
            wallbang,
          });
          this.applyAuthoritativeDamageToRemoteHuman(
            targetRh,
            dmg.hpDamage,
            dmg.armorDamage,
            pkt.weapon,
            hitZone === 'head',
            wallbang,
            shooter.uid,
            shooter.team
          );
          break;
        }
      } else {
        if (hit.object.userData.penetrable && passedWalls < 1 && wDef.penetration > 0.35) {
          wallbang = true;
          passedWalls += 1;
          continue;
        }
        tracerEnd = hit.point.clone();
        break;
      }
    }

    if (hostHitMesh) {
      hostHitMesh.geometry.dispose();
      (hostHitMesh.material as THREE.Material).dispose();
    }

    this.spawnTracerLine(origin.clone().addScaledVector(dir, 0.55), tracerEnd);
    const sp = computeSpatialAudio(this.playerPos.x, this.playerPos.z, this.playerYaw, shooter.x, shooter.z, 52);
    if (sp.gain > 0.02) {
      soundManager.play(pkt.weapon as SoundKey, 0.42 * sp.gain, 0.06, sp.pan);
    }

    const fx: WireShotFxEvent = {
      t: 'shotfx',
      shooterId: shooter.uid,
      weapon: pkt.weapon,
      ox: Number(origin.x.toFixed(2)),
      oy: Number(origin.y.toFixed(2)),
      oz: Number(origin.z.toFixed(2)),
      ex: Number(tracerEnd.x.toFixed(2)),
      ey: Number(tracerEnd.y.toFixed(2)),
      ez: Number(tracerEnd.z.toFixed(2)),
    };
    this.netMesh?.broadcastFromHost(fx, false, shooter.uid);
  }

  private buildTemporaryHostHitMesh(): THREE.Mesh {
    const h = this.playerCrouching ? 1.25 : 1.72;
    const mesh = new THREE.Mesh(
      new THREE.BoxGeometry(0.68, h, 0.56),
      new THREE.MeshBasicMaterial({ visible: false })
    );
    mesh.position.set(this.playerPos.x, this.playerPos.y + h / 2, this.playerPos.z);
    mesh.userData.actorId = 'player';
    mesh.userData.hitZone = 'chest';
    mesh.updateMatrixWorld(true);
    return mesh;
  }

  private applyAuthoritativeDamageToRemoteHuman(
    victim: RemoteHumanActor,
    hpDamage: number,
    armorDamage: number,
    weapon: WeaponId,
    headshot: boolean,
    wallbang: boolean,
    attackerId: string,
    attackerTeam: Team
  ): void {
    if (!victim.alive) return;
    victim.hp = Math.max(0, victim.hp - hpDamage);
    victim.armor = Math.max(0, victim.armor - armorDamage);
    victim.hitFlashTimer = 0.07;

    const isHostAttacker = attackerId === 'player' || attackerId === this.mpSession?.localUid;
    const attackerName = isHostAttacker
      ? this.mpLocalName
      : this.remoteHumans.get(attackerId)?.name ?? this.bots.find((b) => b.id === attackerId)?.name ?? 'OPERATOR';

    const killed = victim.hp <= 0;
    if (killed) {
      victim.alive = false;
      victim.deaths += 1;
      victim.respawnTimer = 2.5;
      victim.refs.group.visible = false;

      if (isHostAttacker) {
        this.playerKills += 1;
        if (headshot) {
          this.playerHeadshots += 1;
          this.callbacks.onMissionEvent('headshot');
        }
        this.callbacks.onMissionEvent('kill');
        this.hitMarker = 'kill';
        this.hitMarkerTimer = 0.3;
        this.killFlash = Math.min(0.7, this.killFlash + (headshot ? 0.42 : 0.28));
      } else {
        const atkRh = this.remoteHumans.get(attackerId);
        if (atkRh) atkRh.kills += 1;
        const atkBot = this.bots.find((b) => b.id === attackerId);
        if (atkBot) atkBot.kills += 1;
      }

      if (this.mode === 'tdm') {
        if (attackerTeam === 'CT') this.scoreCT += 1;
        else this.scoreT += 1;
      }

      this.pushKillFeed({
        killerName: attackerName,
        killerTeam: attackerTeam,
        victimName: victim.name,
        victimTeam: victim.team,
        weaponId: weapon,
        headshot,
        wallbang,
      });
      this.netMesh?.broadcastFromHost(
        {
          t: 'kill',
          killerName: attackerName,
          killerTeam: attackerTeam,
          victimName: victim.name,
          victimTeam: victim.team,
          weapon,
          headshot,
          wallbang,
        },
        true
      );
      this.checkArenaMatchEnd(false);
    } else if (isHostAttacker) {
      this.hitMarker = headshot ? 'head' : 'body';
      this.hitMarkerTimer = 0.16;
      soundManager.play(headshot ? 'headshot' : 'hit', headshot ? 0.95 : 0.7);
    }

    const dmgPkt: WireDamageEvent = {
      t: 'dmg',
      targetId: victim.uid,
      attackerId: isHostAttacker && this.mpSession ? this.mpSession.localUid : attackerId,
      attackerName,
      attackerTeam,
      hpDamage,
      armorDamage,
      newHp: Math.round(victim.hp),
      newArmor: Math.round(victim.armor),
      weapon,
      headshot,
      killed,
      ax: isHostAttacker ? this.playerPos.x : this.remoteHumans.get(attackerId)?.x ?? victim.x,
      az: isHostAttacker ? this.playerPos.z : this.remoteHumans.get(attackerId)?.z ?? victim.z,
    };
    this.netMesh?.sendToPeer(victim.uid, dmgPkt, true);
    if (!isHostAttacker && attackerId && this.remoteHumans.has(attackerId)) {
      this.netMesh?.sendToPeer(attackerId, dmgPkt, true);
    }
  }

  private applyHostSnapshotOnClient(pkt: WireSnapshotPacket): void {
    const localUid = this.mpSession?.localUid;
    if (!localUid) return;
    this.phaseTimer = pkt.timer;
    this.scoreCT = pkt.scoreCT;
    this.scoreT = pkt.scoreT;

    const seenBotIds = new Set<string>();
    for (const a of pkt.actors) {
      if (a.id === localUid) {
        this.playerKills = a.kills;
        this.playerDeaths = a.deaths;
        this.playerTeam = a.team;
        this.playerHP = a.hp;
        this.playerArmor = a.armor;
        this.playerAlive = a.alive;
        continue;
      }

      const mapTarget = a.isBot ? this.clientBotProxies : this.remoteHumans;
      if (a.isBot) seenBotIds.add(a.id);

      let actor = mapTarget.get(a.id);
      if (!actor) {
        actor = this.createRemoteActor(a.id, a.name, a.isBot, a.team, a.x, a.y, a.z, a.yaw, a.weapon);
        mapTarget.set(a.id, actor);
      }
      actor.targetX = a.x;
      actor.targetY = a.y;
      actor.targetZ = a.z;
      actor.targetYaw = a.yaw;
      actor.pitch = a.pitch;
      actor.crouch = a.crouch;
      actor.alive = a.alive;
      actor.hp = a.hp;
      actor.armor = a.armor;
      actor.kills = a.kills;
      actor.deaths = a.deaths;
      actor.pingMs = a.pingMs;
      actor.team = a.team;
      actor.weapon = a.weapon;
      actor.refs.group.visible = a.alive;
    }

    for (const [bid, proxy] of this.clientBotProxies) {
      if (!seenBotIds.has(bid)) {
        this.scene.remove(proxy.refs.group);
        this.clientBotProxies.delete(bid);
      }
    }

    if (pkt.matchOver && !this.matchOver) {
      this.checkArenaMatchEnd(true);
    }
  }

  private applyDamageEventOnClient(pkt: WireDamageEvent): void {
    const localUid = this.mpSession?.localUid;
    if (!localUid) return;

    if (pkt.targetId === localUid) {
      this.playerHP = pkt.newHp;
      this.playerArmor = pkt.newArmor;
      this.damageFlash = Math.min(0.8, this.damageFlash + 0.35);
      this.trauma = Math.min(0.6, this.trauma + 0.22);
      const dx = pkt.ax - this.playerPos.x;
      const dz = pkt.az - this.playerPos.z;
      const worldAngle = Math.atan2(-dx, -dz);
      const relAngle = Math.atan2(Math.sin(worldAngle - this.playerYaw), Math.cos(worldAngle - this.playerYaw));
      this.damageIndicators.push({ id: this.nextDamageId++, angleRad: -relAngle, alpha: 1.0 });
      if (this.damageIndicators.length > 4) this.damageIndicators.shift();
      if (pkt.killed) {
        this.playerAlive = false;
        this.scopeLevel = 0;
        this.updateCameraFov();
      }
    } else if (pkt.attackerId === localUid) {
      if (pkt.killed) {
        this.hitMarker = 'kill';
        this.hitMarkerTimer = 0.3;
        this.killFlash = Math.min(0.7, this.killFlash + (pkt.headshot ? 0.42 : 0.28));
        this.callbacks.onMissionEvent('kill');
        if (pkt.headshot) {
          this.playerHeadshots += 1;
          this.callbacks.onMissionEvent('headshot');
          soundManager.play('headshot', 0.95);
        } else {
          soundManager.play('hit', 0.75);
        }
      } else {
        this.hitMarker = pkt.headshot ? 'head' : 'body';
        this.hitMarkerTimer = 0.16;
        soundManager.play(pkt.headshot ? 'headshot' : 'hit', pkt.headshot ? 0.95 : 0.7);
      }
    }
  }

  private applyShotFxOnClient(pkt: WireShotFxEvent): void {
    const start = _vecA.set(pkt.ox, pkt.oy, pkt.oz);
    const end = _vecB.set(pkt.ex, pkt.ey, pkt.ez);
    this.spawnTracerLine(start, end);
    const actor = this.remoteHumans.get(pkt.shooterId) ?? this.clientBotProxies.get(pkt.shooterId);
    if (actor) {
      actor.recoilKick = 0.085;
      actor.muzzleTimer = 0.055;
      actor.refs.muzzleFlash.visible = true;
    }
    const sp = computeSpatialAudio(this.playerPos.x, this.playerPos.z, this.playerYaw, pkt.ox, pkt.oz, 52);
    if (sp.gain > 0.02) {
      soundManager.play(pkt.weapon as SoundKey, 0.4 * sp.gain, 0.06, sp.pan);
    }
  }

  private applyKillFeedEventOnClient(pkt: WireKillFeedEvent): void {
    this.pushKillFeed({
      killerName: pkt.killerName,
      killerTeam: pkt.killerTeam,
      victimName: pkt.victimName,
      victimTeam: pkt.victimTeam,
      weaponId: pkt.weapon,
      headshot: pkt.headshot,
      wallbang: pkt.wallbang,
    });
  }

  private applyRespawnEventOnClient(pkt: WireRespawnEvent): void {
    if (pkt.targetId !== this.mpSession?.localUid) return;
    this.playerPos.set(pkt.x, pkt.y, pkt.z);
    this.playerYaw = pkt.yaw;
    this.playerHP = 100;
    this.playerArmor = 100;
    this.playerTeam = pkt.team;
    this.playerAlive = true;
  }

  private updateRemoteHumans(dt: number): void {
    const updateActorList = (map: Map<string, RemoteHumanActor>) => {
      for (const actor of map.values()) {
        if (this.isMpHost && !actor.isBot && !actor.alive) {
          actor.respawnTimer -= dt;
          if (actor.respawnTimer <= 0) {
            const spPool =
              this.mode === 'tdm'
                ? actor.team === 'CT'
                  ? this.map.spawnsCT
                  : this.map.spawnsT
                : [...this.map.spawnsCT, ...this.map.spawnsT];
            const sp = spPool[Math.floor(Math.random() * spPool.length)];
            actor.x = sp.x;
            actor.y = sp.y;
            actor.z = sp.z;
            actor.targetX = sp.x;
            actor.targetY = sp.y;
            actor.targetZ = sp.z;
            actor.yaw = sp.yaw;
            actor.targetYaw = sp.yaw;
            actor.hp = 100;
            actor.armor = 100;
            actor.alive = true;
            actor.refs.group.visible = true;
            this.netMesh?.sendToPeer(
              actor.uid,
              { t: 'respawn', targetId: actor.uid, x: sp.x, y: sp.y, z: sp.z, yaw: sp.yaw, team: actor.team },
              true
            );
          }
          continue;
        }

        if (!actor.alive) {
          actor.refs.group.visible = false;
          continue;
        }
        actor.refs.group.visible = true;

        if (actor.muzzleTimer > 0) {
          actor.muzzleTimer -= dt;
          if (actor.muzzleTimer <= 0) actor.refs.muzzleFlash.visible = false;
        }
        if (actor.hitFlashTimer > 0) {
          actor.hitFlashTimer -= dt;
          (actor.refs.torsoMesh.material as THREE.MeshStandardMaterial).emissive.setHex(
            actor.hitFlashTimer > 0 ? 0xffffff : 0x000000
          );
        }
        actor.recoilKick = THREE.MathUtils.damp(actor.recoilKick, 0, 14, dt);

        const prevX = actor.x;
        const prevZ = actor.z;
        actor.x = THREE.MathUtils.damp(actor.x, actor.targetX, 16, dt);
        actor.y = THREE.MathUtils.damp(actor.y, actor.targetY, 16, dt);
        actor.z = THREE.MathUtils.damp(actor.z, actor.targetZ, 16, dt);
        actor.yaw = dampAngle(actor.yaw, actor.targetYaw, 18, dt);

        const moveDist = Math.hypot(actor.x - prevX, actor.z - prevZ);
        const speed = moveDist / Math.max(0.001, dt);
        const speedRatio = THREE.MathUtils.clamp(speed / 5.2, 0, 1);
        actor.crouchBlend = THREE.MathUtils.damp(actor.crouchBlend, actor.crouch ? 1 : 0, 12, dt);

        if (speed > 0.15) {
          actor.walkCycle += moveDist * 2.35;
          if (speed > 1.8 && (this.mode === 'ffa' || actor.team !== this.playerTeam)) {
            actor.footstepAccum += moveDist;
            if (actor.footstepAccum > 2.8) {
              actor.footstepAccum = 0;
              const sp = computeSpatialAudio(this.playerPos.x, this.playerPos.z, this.playerYaw, actor.x, actor.z, 24);
              if (sp.gain > 0.04) {
                soundManager.playFootstep(getSurfaceType(this.map.id, actor.x, actor.z, actor.y), 0.3 * sp.gain, sp.pan);
              }
            }
          }
        }

        const swing = Math.sin(actor.walkCycle) * 0.56 * speedRatio;
        const crouchDrop = actor.crouchBlend * 0.24;
        actor.refs.group.position.set(actor.x, actor.y, actor.z);
        actor.refs.group.rotation.set(0, actor.yaw, 0);
        actor.refs.leftLeg.rotation.x = swing - actor.crouchBlend * 0.32;
        actor.refs.rightLeg.rotation.x = -swing - actor.crouchBlend * 0.22;
        actor.refs.leftKnee.rotation.x = Math.max(0, -Math.sin(actor.walkCycle - 0.5)) * 0.78 * speedRatio + actor.crouchBlend * 0.6;
        actor.refs.rightKnee.rotation.x = Math.max(0, Math.sin(actor.walkCycle - 0.5)) * 0.78 * speedRatio + actor.crouchBlend * 0.52;
        actor.refs.upperBody.position.y = 0.88 - crouchDrop + Math.abs(Math.sin(actor.walkCycle)) * 0.055 * speedRatio;
        actor.refs.upperBody.rotation.x = -0.1 * speedRatio - actor.crouchBlend * 0.12 - actor.recoilKick * 0.35;
        actor.refs.weaponPivot.position.set(0.24, 0.44, -0.2 + actor.recoilKick);
        actor.refs.weaponPivot.rotation.set(actor.recoilKick * 1.8, 0, 0);
      }
    };

    updateActorList(this.remoteHumans);
    updateActorList(this.clientBotProxies);
  }

  private checkArenaMatchEnd(timeExpired: boolean): void {
    if (this.arenaMatchFinished || this.matchOver) return;
    if (this.mode !== 'tdm' && this.mode !== 'ffa' && this.mode !== 'deathmatch') return;

    const allActors = [
      { id: 'player', name: this.mpLocalName, team: this.playerTeam, kills: this.playerKills, deaths: this.playerDeaths },
      ...this.bots.map((b) => ({ id: b.id, name: b.name, team: b.team, kills: b.kills, deaths: b.deaths })),
      ...Array.from(this.remoteHumans.values()).map((rh) => ({
        id: rh.uid,
        name: rh.name,
        team: rh.team,
        kills: rh.kills,
        deaths: rh.deaths,
      })),
      ...Array.from(this.clientBotProxies.values()).map((cp) => ({
        id: cp.uid,
        name: cp.name,
        team: cp.team,
        kills: cp.kills,
        deaths: cp.deaths,
      })),
    ];

    const evalRes = evaluateArenaWinner({
      mode: this.mode,
      playerId: 'player',
      playerTeam: this.playerTeam,
      playerKills: this.playerKills,
      scoreCT: this.scoreCT,
      scoreT: this.scoreT,
      scoreLimit: this.arenaScoreLimit,
      actors: allActors,
      timeExpired,
    });
    if (!evalRes.matchOver) return;

    this.arenaMatchFinished = true;
    this.matchOver = true;
    if (this.mpSession && this.isMpHost) {
      this.broadcastHostSnapshot();
    }

    if (evalRes.result === 'WIN') soundManager.play('round_win', 0.85);
    else if (evalRes.result === 'LOSS') soundManager.play('round_loss', 0.85);

    const creditsEarned = (evalRes.result === 'WIN' ? 320 : 160) + this.playerKills * 12;
    const xpEarned = (evalRes.result === 'WIN' ? 240 : 130) + this.playerKills * 9;
    const ratingDelta = computeRatingDelta(evalRes.result, this.playerKills, this.playerDeaths, 0);
    this.safeExitPointerLock();
    this.callbacks.onMatchFinish({
      mode: this.mode,
      mapId: this.map.id,
      result: evalRes.result,
      scoreCT: this.scoreCT,
      scoreT: this.scoreT,
      playerTeam: this.playerTeam,
      kills: this.playerKills,
      deaths: this.playerDeaths,
      headshots: this.playerHeadshots,
      plants: 0,
      defuses: 0,
      mvpCount: 0,
      creditsEarned,
      xpEarned,
      ratingDelta,
    });
  }

  public dispose(): void {
    this.disposed = true;
    cancelAnimationFrame(this.frameId);
    clearTimeout(this.frameId);
    clearInterval(this.mpHeartbeatId);
    this.mpRoomUnsub?.();
    this.netMesh?.dispose();
    window.removeEventListener('keydown', this.onKeyDown);
    window.removeEventListener('keyup', this.onKeyUp);
    window.removeEventListener('mousemove', this.onMouseMove);
    window.removeEventListener('mousedown', this.onMouseDown);
    window.removeEventListener('mouseup', this.onMouseUp);
    window.removeEventListener('resize', this.onResize);
    window.removeEventListener('blur', this.clearInputs);
    window.removeEventListener('deviceorientation', this.onDeviceOrientation);
    document.removeEventListener('visibilitychange', this.clearInputs);
    document.removeEventListener('pointerlockchange', this.onPointerLockChange);
    document.removeEventListener('pointerlockerror', this.onPointerLockError);
    this.renderer.domElement.removeEventListener('webglcontextlost', this.onContextLost);
    this.renderer.domElement.removeEventListener('webglcontextrestored', this.onContextRestored);
    this.safeExitPointerLock();
    for (const tr of this.tracers) {
      this.scene.remove(tr.line);
      tr.line.geometry.dispose();
    }
    this.tracers = [];
    this.sharedParticleGeo.dispose();
    this.sharedSparkGeo.dispose();
    this.sharedSparkMat.dispose();
    this.sharedShellGeo.dispose();
    this.sharedShellMat.dispose();
    this.sharedDecalGeo.dispose();
    this.sharedDecalMat.dispose();
    this.sharedTracerMat.dispose();
    for (const mat of this.particleMatCache.values()) mat.dispose();
    this.particleMatCache.clear();
    this.renderer.dispose();
    if (this.renderer.domElement.parentNode === this.container) {
      this.container.removeChild(this.renderer.domElement);
    }
  }
}
