import * as THREE from 'three';
import { buildAgentModel, buildWeaponModel, type AgentModelRefs } from './models';
import {
  createBombDoorTexture,
  createSandstoneTexture,
  createWoodCrateTexture,
  setMaxAnisotropy,
} from './textures';
import type { SkinId, Team, WeaponId } from './types';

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

function createDesertSkyTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 512;
  c.height = 512;
  const ctx = c.getContext('2d')!;
  const grad = ctx.createLinearGradient(0, 0, 0, 512);
  grad.addColorStop(0.0, '#7896b0');
  grad.addColorStop(0.28, '#a9bcc7');
  grad.addColorStop(0.52, '#dfc8a3');
  grad.addColorStop(0.72, '#f2d39c');
  grad.addColorStop(1.0, '#c89d6c');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 512, 512);

  // Soft warm golden haze behind the right-rear rooftops
  const sun = ctx.createRadialGradient(340, 178, 12, 340, 178, 185);
  sun.addColorStop(0.0, 'rgba(255, 246, 214, 0.98)');
  sun.addColorStop(0.22, 'rgba(255, 222, 156, 0.78)');
  sun.addColorStop(0.55, 'rgba(244, 198, 128, 0.30)');
  sun.addColorStop(1.0, 'rgba(244, 198, 128, 0)');
  ctx.fillStyle = sun;
  ctx.fillRect(0, 0, 512, 512);

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function createPlayerLabelTexture(text: string): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 64;
  const ctx = c.getContext('2d')!;
  ctx.clearRect(0, 0, 256, 64);
  ctx.font = 'bold 28px "JetBrains Mono", monospace';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.shadowColor = 'rgba(0, 0, 0, 0.85)';
  ctx.shadowBlur = 8;
  ctx.fillStyle = '#75f9a8';
  ctx.fillText(text, 128, 32);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

export class LobbyEngine {
  private container: HTMLElement;
  private renderer: THREE.WebGLRenderer;
  private scene: THREE.Scene;
  private camera: THREE.PerspectiveCamera;
  private isSoftwareGl: boolean;
  private frameId = 0;
  private disposed = false;
  private contextLost = false;
  private lastTime = 0;

  // Hero operator & ring (lobby mode)
  private agentRefs: AgentModelRefs;
  private agentGroup: THREE.Group;
  private operatorRingGroup: THREE.Group;
  private operatorRingMat: THREE.MeshBasicMaterial;
  private dustPoints: THREE.Points;

  // Armory inspection display (loadout mode only)
  private armoryGroup: THREE.Group;
  private weaponAnchor: THREE.Group;

  private currentWeaponId: WeaponId = 'm4a1s';
  private currentSkinId: SkinId = 'carbon_stealth';
  private currentTeam: Team = 'CT';

  private viewMode: 'lobby' | 'armory' = 'lobby';
  private manualRotY = -0.35;
  private manualRotX = 0.06;
  private autoSpin = true;
  private dragging = false;
  private lastPointerX = 0;
  private lastPointerY = 0;

  // Subtle camera sway in lobby mode
  private swayTargetX = 0;
  private swayTargetY = 0;
  private swayCurX = 0;
  private swayCurY = 0;

  private camPosTarget = new THREE.Vector3(0.0, 1.32, 4.65);
  private camLookTarget = new THREE.Vector3(0.0, 0.92, 0);
  private camLookCur = new THREE.Vector3(0.0, 0.92, 0);

  constructor(container: HTMLElement, initialWeapon: WeaponId = 'm4a1s', initialSkin: SkinId = 'carbon_stealth') {
    this.container = container;
    this.currentWeaponId = initialWeapon;
    this.currentSkinId = initialSkin;
    this.isSoftwareGl = detectSoftwareGl();

    this.renderer = new THREE.WebGLRenderer({
      antialias: !this.isSoftwareGl,
      powerPreference: 'high-performance',
    });
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.08;
    this.renderer.setPixelRatio(this.isSoftwareGl ? 1 : Math.min(window.devicePixelRatio || 1, 1.5));
    this.renderer.shadowMap.enabled = !this.isSoftwareGl;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.renderer.domElement.style.display = 'block';
    this.renderer.domElement.style.width = '100%';
    this.renderer.domElement.style.height = '100%';
    container.appendChild(this.renderer.domElement);

    setMaxAnisotropy(this.renderer.capabilities.getMaxAnisotropy());

    // Warm DE_OASIS sunset sky & sand fog (no dark empty grid!)
    this.scene = new THREE.Scene();
    this.scene.background = createDesertSkyTexture();
    this.scene.fog = new THREE.FogExp2(0xdfc29a, 0.028);

    const w = Math.max(1, container.clientWidth);
    const h = Math.max(1, container.clientHeight);
    this.camera = new THREE.PerspectiveCamera(46, w / h, 0.1, 120);
    this.camera.position.copy(this.camPosTarget);
    this.camera.lookAt(this.camLookCur);
    this.renderer.setSize(w, h);

    // Golden late-afternoon desert lighting
    const hemi = new THREE.HemisphereLight(0xfae5c2, 0x7b5a3c, 1.05);
    this.scene.add(hemi);

    const sun = new THREE.DirectionalLight(0xffdca0, 2.35);
    sun.position.set(10, 12, -6);
    sun.castShadow = !this.isSoftwareGl;
    sun.shadow.mapSize.set(1024, 1024);
    sun.shadow.camera.near = 2;
    sun.shadow.camera.far = 36;
    const sc = 9;
    sun.shadow.camera.left = -sc;
    sun.shadow.camera.right = sc;
    sun.shadow.camera.top = sc;
    sun.shadow.camera.bottom = -sc;
    sun.shadow.bias = -0.0008;
    this.scene.add(sun);

    // Gentle cool bounce light from front-left so navy CT armor pops cleanly against sandstone
    const fill = new THREE.DirectionalLight(0xaad0f5, 1.25);
    fill.position.set(-5, 5, 9);
    this.scene.add(fill);

    // Warm rim bounce on front-right of operator
    const bounce = new THREE.PointLight(0xffcf82, 1.15, 12);
    bounce.position.set(2.4, 2.0, 2.4);
    this.scene.add(bounce);

    // Build DE_OASIS courtyard diorama
    this.buildOasisDiorama();

    // Build hero single CT Operator standing center-stage holding equipped weapon
    this.agentRefs = buildAgentModel(this.currentTeam, 'lobby_agent', this.currentWeaponId);
    this.agentGroup = this.agentRefs.group;
    this.enhanceOperatorDetails(this.agentRefs);
    this.agentGroup.position.set(0, 0, 0.15);
    this.agentGroup.rotation.y = Math.PI + 0.12;
    this.scene.add(this.agentGroup);
    this.updateHeldWeapon();

    // Glowing emerald-green floor ring + "PLAYER_1" label beneath feet
    this.operatorRingGroup = new THREE.Group();
    this.operatorRingGroup.position.set(0, 0.018, 0.15);

    this.operatorRingMat = new THREE.MeshBasicMaterial({
      color: 0x5ef29b,
      transparent: true,
      opacity: 0.78,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    const ring = new THREE.Mesh(new THREE.RingGeometry(0.66, 0.73, 48), this.operatorRingMat);
    ring.rotation.x = -Math.PI / 2;
    this.operatorRingGroup.add(ring);

    // Subtle soft inner halo
    const innerHalo = new THREE.Mesh(
      new THREE.RingGeometry(0.56, 0.66, 48),
      new THREE.MeshBasicMaterial({
        color: 0x5ef29b,
        transparent: true,
        opacity: 0.14,
        side: THREE.DoubleSide,
        depthWrite: false,
      })
    );
    innerHalo.rotation.x = -Math.PI / 2;
    this.operatorRingGroup.add(innerHalo);

    // 4 subtle directional ticks around the ring matching CS2 aesthetic
    const tickMat = new THREE.MeshBasicMaterial({ color: 0xbaffd4, transparent: true, opacity: 0.9, depthWrite: false });
    for (let i = 0; i < 4; i++) {
      const ang = (i * Math.PI) / 2;
      const tick = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.004, 0.14), tickMat);
      tick.position.set(Math.sin(ang) * 0.76, 0.002, Math.cos(ang) * 0.76);
      tick.rotation.y = ang;
      this.operatorRingGroup.add(tick);
    }

    // Crisp "PLAYER_1" floor label in front of ring
    const labelPlane = new THREE.Mesh(
      new THREE.PlaneGeometry(0.92, 0.23),
      new THREE.MeshBasicMaterial({
        map: createPlayerLabelTexture('PLAYER_1'),
        transparent: true,
        depthWrite: false,
      })
    );
    labelPlane.rotation.x = -Math.PI / 2.8;
    labelPlane.position.set(0, 0.04, 0.87);
    this.operatorRingGroup.add(labelPlane);

    this.scene.add(this.operatorRingGroup);

    // Armory inspection weapon anchor (only shown in LOADOUT tab so weapon skin inspection stays intact)
    this.armoryGroup = new THREE.Group();
    this.armoryGroup.position.set(0, 0, 0.15);
    this.armoryGroup.visible = false;

    const armoryPlinth = new THREE.Mesh(
      new THREE.CylinderGeometry(0.75, 0.9, 0.22, 16),
      new THREE.MeshStandardMaterial({ color: 0x2a241d, roughness: 0.7, metalness: 0.25, flatShading: true })
    );
    armoryPlinth.position.y = 0.11;
    armoryPlinth.receiveShadow = true;
    this.armoryGroup.add(armoryPlinth);

    const armoryRing = new THREE.Mesh(
      new THREE.TorusGeometry(0.76, 0.024, 8, 32),
      new THREE.MeshStandardMaterial({ color: 0xf5b700, roughness: 0.25, metalness: 0.85, emissive: 0x705000, emissiveIntensity: 0.5 })
    );
    armoryRing.rotation.x = Math.PI / 2;
    armoryRing.position.y = 0.22;
    this.armoryGroup.add(armoryRing);

    this.weaponAnchor = new THREE.Group();
    this.weaponAnchor.position.set(0, 1.15, 0);
    this.armoryGroup.add(this.weaponAnchor);
    this.scene.add(this.armoryGroup);
    this.rebuildArmoryWeapon();

    // Floating warm desert dust motes
    const count = 80;
    const positions = new Float32Array(count * 3);
    for (let i = 0; i < count; i++) {
      positions[i * 3] = (Math.random() - 0.5) * 14;
      positions[i * 3 + 1] = Math.random() * 4.5 + 0.2;
      positions[i * 3 + 2] = (Math.random() - 0.5) * 12 - 2;
    }
    const pGeo = new THREE.BufferGeometry();
    pGeo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    this.dustPoints = new THREE.Points(
      pGeo,
      new THREE.PointsMaterial({ color: 0xffe4ad, size: 0.042, transparent: true, opacity: 0.52 })
    );
    this.scene.add(this.dustPoints);

    // Events for smooth camera sway (lobby) & weapon spin drag (armory)
    const dom = this.renderer.domElement;
    dom.addEventListener('pointerdown', this.onPointerDown);
    dom.addEventListener('webglcontextlost', this.onContextLost);
    dom.addEventListener('webglcontextrestored', this.onContextRestored);
    window.addEventListener('pointermove', this.onPointerMove);
    window.addEventListener('pointerup', this.onPointerUp);
    window.addEventListener('resize', this.onResize);

    if (!this.isSoftwareGl) {
      this.renderer.compile(this.scene, this.camera);
    }
    this.lastTime = performance.now();
    this.tick();
  }

  private enhanceOperatorDetails(refs: AgentModelRefs): void {
    const strapMat = new THREE.MeshStandardMaterial({ color: 0x1a1e26, roughness: 0.78, metalness: 0.15, flatShading: true });
    const padMat = new THREE.MeshStandardMaterial({ color: 0x13171f, roughness: 0.55, metalness: 0.35, flatShading: true });

    // Tactical knee pads on both shins
    for (const leg of [refs.leftLeg, refs.rightLeg]) {
      const kneePad = new THREE.Mesh(new THREE.BoxGeometry(0.17, 0.14, 0.07), padMat);
      kneePad.position.set(0, -0.46, -0.1);
      kneePad.castShadow = true;
      leg.add(kneePad);
    }

    // Drop-leg holster on right thigh
    const holster = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.22, 0.13), strapMat);
    holster.position.set(0.12, -0.22, 0);
    holster.castShadow = true;
    refs.rightLeg.add(holster);

    const strap = new THREE.Mesh(new THREE.BoxGeometry(0.2, 0.04, 0.22), padMat);
    strap.position.set(0, -0.2, 0);
    refs.rightLeg.add(strap);

    // Subtle radio antenna on back shoulder
    const antenna = new THREE.Mesh(new THREE.CylinderGeometry(0.008, 0.011, 0.28, 6), padMat);
    antenna.position.set(-0.22, 0.88, 0.14);
    antenna.rotation.z = 0.08;
    refs.upperBody.add(antenna);

    // Angled heroic ready stance for the weapon slightly across the chest
    refs.weaponPivot.position.set(0.16, 0.38, -0.22);
    refs.weaponPivot.rotation.set(0.08, -0.42, 0.12);
  }

  private buildOasisDiorama(): void {
    const sandGround = createSandstoneTexture(6, 6, 'ground');
    const wallTex = createSandstoneTexture(2, 1, 'wall');
    const wallTallTex = createSandstoneTexture(2, 2, 'wall');
    const crateTex = createWoodCrateTexture();
    const doorTex = createBombDoorTexture();

    const groundMat = new THREE.MeshStandardMaterial({ map: sandGround, color: 0xdab98d, roughness: 0.94, metalness: 0.02, flatShading: true });
    const wallMat = new THREE.MeshStandardMaterial({ map: wallTex, color: 0xe3c396, roughness: 0.9, metalness: 0.02, flatShading: true });
    const wallDarkMat = new THREE.MeshStandardMaterial({ map: wallTallTex, color: 0xc9a67a, roughness: 0.92, metalness: 0.02, flatShading: true });
    const woodBeamMat = new THREE.MeshStandardMaterial({ color: 0x5d432c, roughness: 0.9, flatShading: true });
    const crateMat = new THREE.MeshStandardMaterial({ map: crateTex, roughness: 0.84, flatShading: true });
    const greenCrateMat = new THREE.MeshStandardMaterial({ color: 0x4b5741, roughness: 0.82, metalness: 0.12, flatShading: true });
    const sandbagMat = new THREE.MeshStandardMaterial({ color: 0x9f8863, roughness: 0.96, flatShading: true });
    const darkRecessMat = new THREE.MeshStandardMaterial({ color: 0x2b221a, roughness: 0.95 });
    const metalMat = new THREE.MeshStandardMaterial({ color: 0x3b4048, roughness: 0.55, metalness: 0.6 });

    const addBox = (
      w: number,
      h: number,
      d: number,
      mat: THREE.Material,
      x: number,
      y: number,
      z: number,
      ry = 0,
      shadow = true
    ) => {
      const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat);
      m.position.set(x, y + h / 2, z);
      m.rotation.y = ry;
      m.castShadow = shadow;
      m.receiveShadow = true;
      this.scene.add(m);
      return m;
    };

    // Expansive desert sandstone ground plane
    const ground = new THREE.Mesh(new THREE.PlaneGeometry(70, 70), groundMat);
    ground.rotation.x = -Math.PI / 2;
    ground.receiveShadow = true;
    this.scene.add(ground);

    // Subtle dusty curb stones flanking courtyard
    addBox(1.1, 0.14, 16, wallDarkMat, -5.2, 0, -2, 0, false);
    addBox(1.1, 0.14, 16, wallDarkMat, 5.2, 0, -2, 0, false);

    // Left courtyard wall + studded wooden door + tower
    addBox(1.2, 4.4, 15, wallMat, -5.4, 0, -3.5);
    const doorFrame = new THREE.Mesh(new THREE.BoxGeometry(0.18, 2.7, 1.8), woodBeamMat);
    doorFrame.position.set(-4.78, 1.35, -1.2);
    this.scene.add(doorFrame);
    const doorPanel = new THREE.Mesh(
      new THREE.BoxGeometry(0.12, 2.5, 1.5),
      new THREE.MeshStandardMaterial({ map: doorTex, roughness: 0.85 })
    );
    doorPanel.position.set(-4.74, 1.25, -1.2);
    this.scene.add(doorPanel);
    // Wooden beams sticking out from left wall
    for (let i = 0; i < 4; i++) {
      addBox(0.65, 0.18, 0.18, woodBeamMat, -4.75, 3.65, -5.2 + i * 2.2);
    }

    // Left rear watchtower (sized to silhouette against golden sunset sky)
    addBox(3.4, 4.6, 3.4, wallDarkMat, -3.6, 0, -10.5);
    addBox(3.6, 0.28, 3.6, wallMat, -3.6, 4.6, -10.5);
    addBox(0.75, 1.0, 0.25, darkRecessMat, -3.6, 2.85, -8.8);
    for (let i = 0; i < 3; i++) {
      addBox(0.2, 0.2, 0.85, woodBeamMat, -4.5 + i * 0.9, 3.95, -8.75);
    }

    // Background street archway framing distant desert sky & buildings
    addBox(3.2, 3.4, 1.4, wallMat, -3.3, 0, -13.5);
    addBox(3.2, 3.4, 1.4, wallMat, 3.3, 0, -13.5);
    addBox(4.0, 0.85, 1.4, wallDarkMat, 0, 2.65, -13.5);
    addBox(4.2, 0.2, 1.6, wallMat, 0, 3.5, -13.5);
    // Distant background alley buildings
    addBox(5.5, 2.7, 3.6, wallDarkMat, -0.5, 0, -21.5, 0, false);
    addBox(3.6, 3.4, 3.4, wallMat, 3.8, 0, -22.5, 0, false);

    // Right rear compound building + rooftop telecom tower & antenna
    addBox(4.2, 4.1, 4.2, wallMat, 3.6, 0, -11.5);
    addBox(4.4, 0.26, 4.4, wallDarkMat, 3.6, 4.1, -11.5);
    addBox(0.8, 1.05, 0.25, darkRecessMat, 3.1, 2.45, -9.4);
    for (let i = 0; i < 3; i++) {
      addBox(0.2, 0.2, 0.9, woodBeamMat, 2.5 + i * 0.95, 3.55, -9.35);
    }

    // Telecom tower & antennas clearly visible on right rooftop
    const mast = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.14, 2.5, 6), metalMat);
    mast.position.set(2.4, 5.55, -11.2);
    this.scene.add(mast);
    addBox(0.14, 0.55, 0.08, metalMat, 2.15, 6.2, -11.2, 0, false);
    addBox(0.14, 0.55, 0.08, metalMat, 2.65, 6.2, -11.2, 0, false);
    addBox(0.9, 0.08, 0.08, metalMat, 2.4, 6.45, -11.2, 0, false);
    const mast2 = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.07, 1.9, 6), metalMat);
    mast2.position.set(4.1, 5.2, -11.6);
    this.scene.add(mast2);
    addBox(1.3, 0.05, 0.05, metalMat, 4.1, 6.1, -11.6, 0.3, false);

    // Right courtyard wall + recessed window
    addBox(1.2, 4.3, 15, wallMat, 5.4, 0, -3.5);
    addBox(0.25, 1.35, 1.1, darkRecessMat, 4.78, 1.85, -3.4);
    addBox(0.32, 0.16, 1.3, woodBeamMat, 4.74, 3.2, -3.4);
    for (let i = 0; i < 4; i++) {
      addBox(0.7, 0.18, 0.18, woodBeamMat, 4.7, 3.65, -6.0 + i * 2.1);
    }

    // Wooden cargo crates & green military crates (left & right courtyard)
    addBox(1.15, 1.15, 1.15, crateMat, -3.7, 0, -3.4, 0.14);
    addBox(0.85, 0.85, 0.85, greenCrateMat, -3.55, 0, -4.65, -0.2);
    addBox(0.9, 0.9, 0.9, greenCrateMat, 3.35, 0, -5.2, 0.25);
    addBox(0.82, 0.82, 0.82, crateMat, 3.4, 0.9, -5.25, -0.15);
    addBox(1.1, 1.1, 1.1, crateMat, 2.4, 0, -6.8, -0.1);

    // Stacked burlap sandbags along right foreground edge
    const bagGeo = new THREE.BoxGeometry(0.62, 0.2, 0.34);
    for (let row = 0; row < 4; row++) {
      for (let col = 0; col < 3; col++) {
        const bag = new THREE.Mesh(bagGeo, sandbagMat);
        bag.position.set(
          3.95 + (row % 2 === 0 ? 0.06 : -0.06) + (col - 1) * 0.24,
          0.1 + row * 0.19,
          -2.4 - col * 0.56
        );
        bag.rotation.y = (col - 1) * 0.15 + (row % 2) * 0.08;
        bag.castShadow = true;
        bag.receiveShadow = true;
        this.scene.add(bag);
      }
    }
    // Small rear sandbag stack left side
    for (let row = 0; row < 3; row++) {
      for (let col = 0; col < 2; col++) {
        const bag = new THREE.Mesh(bagGeo, sandbagMat);
        bag.position.set(-1.95 + col * 0.62, 0.1 + row * 0.19, -9.2);
        bag.castShadow = true;
        bag.receiveShadow = true;
        this.scene.add(bag);
      }
    }

    // Subtle palm tree peeking above rear courtyard wall
    const trunk = new THREE.Mesh(new THREE.CylinderGeometry(0.1, 0.16, 3.6, 6), woodBeamMat);
    trunk.position.set(5.2, 3.0, -14.8);
    trunk.rotation.z = 0.14;
    this.scene.add(trunk);
    const frondMat = new THREE.MeshStandardMaterial({ color: 0x4c6e3d, roughness: 0.9, flatShading: true });
    for (let i = 0; i < 6; i++) {
      const frond = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.08, 1.85), frondMat);
      const a = (i / 6) * Math.PI * 2;
      frond.position.set(4.9 + Math.sin(a) * 0.8, 4.65, -14.8 + Math.cos(a) * 0.8);
      frond.rotation.set(0.35, a, 0);
      this.scene.add(frond);
    }
  }

  private onContextLost = (e: Event) => {
    e.preventDefault();
    this.contextLost = true;
  };

  private onContextRestored = () => {
    this.contextLost = false;
  };

  private onPointerDown = (e: PointerEvent) => {
    this.dragging = true;
    this.autoSpin = false;
    this.lastPointerX = e.clientX;
    this.lastPointerY = e.clientY;
  };

  private onPointerMove = (e: PointerEvent) => {
    // Subtle camera parallax sway when moving mouse/finger in lobby mode
    if (this.viewMode === 'lobby') {
      const rect = this.renderer.domElement.getBoundingClientRect();
      const nx = rect.width > 0 ? ((e.clientX - rect.left) / rect.width) * 2 - 1 : 0;
      const ny = rect.height > 0 ? ((e.clientY - rect.top) / rect.height) * 2 - 1 : 0;
      if (this.dragging) {
        const dx = e.clientX - this.lastPointerX;
        const dy = e.clientY - this.lastPointerY;
        this.lastPointerX = e.clientX;
        this.lastPointerY = e.clientY;
        this.swayTargetX = THREE.MathUtils.clamp(this.swayTargetX - dx * 0.004, -0.75, 0.75);
        this.swayTargetY = THREE.MathUtils.clamp(this.swayTargetY + dy * 0.002, -0.25, 0.35);
      } else {
        this.swayTargetX = THREE.MathUtils.clamp(nx * 0.28, -0.35, 0.35);
        this.swayTargetY = THREE.MathUtils.clamp(-ny * 0.1, -0.15, 0.18);
      }
      return;
    }

    if (!this.dragging) return;
    const dx = e.clientX - this.lastPointerX;
    const dy = e.clientY - this.lastPointerY;
    this.lastPointerX = e.clientX;
    this.lastPointerY = e.clientY;
    this.manualRotY += dx * 0.011;
    this.manualRotX = THREE.MathUtils.clamp(this.manualRotX + dy * 0.008, -0.55, 0.55);
  };

  private onPointerUp = () => {
    this.dragging = false;
  };

  private onResize = () => {
    if (this.disposed) return;
    const w = Math.max(1, this.container.clientWidth);
    const h = Math.max(1, this.container.clientHeight);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(w, h);
  };

  public setViewMode(mode: 'lobby' | 'armory'): void {
    this.viewMode = mode;
    if (mode === 'armory') {
      this.camPosTarget.set(0.0, 1.5, 2.9);
      this.camLookTarget.set(0.0, 1.04, 0.15);
      this.agentGroup.visible = false;
      this.operatorRingGroup.visible = false;
      this.armoryGroup.visible = true;
    } else {
      this.camPosTarget.set(0.0, 1.32, 4.65);
      this.camLookTarget.set(0.0, 0.92, 0);
      this.agentGroup.visible = true;
      this.operatorRingGroup.visible = true;
      this.armoryGroup.visible = false;
      this.autoSpin = true;
    }
  }

  public setShowcaseWeapon(weaponId: WeaponId, skinId: SkinId): void {
    if (this.currentWeaponId === weaponId && this.currentSkinId === skinId) return;
    this.currentWeaponId = weaponId;
    this.currentSkinId = skinId;
    this.rebuildArmoryWeapon();
    this.updateHeldWeapon();
    this.autoSpin = true;
    this.manualRotX = 0.06;
  }

  public triggerInspectSpin(): void {
    this.autoSpin = false;
    this.manualRotY += Math.PI * 2;
  }

  private clearGroup(g: THREE.Group): void {
    while (g.children.length > 0) {
      const child = g.children[0];
      g.remove(child);
      child.traverse((obj) => {
        const m = obj as THREE.Mesh;
        if (m.isMesh) {
          m.geometry.dispose();
          if (Array.isArray(m.material)) m.material.forEach((mm) => mm.dispose());
          else m.material.dispose();
        }
      });
    }
  }

  private updateHeldWeapon(): void {
    // Only replace the held_weapon mesh inside weaponPivot so operator holds equipped skin live!
    const existing = this.agentRefs.weaponPivot.getObjectByName('held_weapon');
    if (existing) {
      this.agentRefs.weaponPivot.remove(existing);
      existing.traverse((obj) => {
        const m = obj as THREE.Mesh;
        if (m.isMesh) {
          m.geometry.dispose();
          if (Array.isArray(m.material)) m.material.forEach((mm) => mm.dispose());
          else m.material.dispose();
        }
      });
    }
    const weaponModel = buildWeaponModel(this.currentWeaponId, this.currentSkinId);
    weaponModel.name = 'held_weapon';
    weaponModel.position.set(0, -0.02, -0.24);
    const scale = this.currentWeaponId === 'awp' ? 0.85 : this.currentWeaponId === 'knife' ? 1.05 : 0.94;
    weaponModel.scale.setScalar(scale);
    this.agentRefs.weaponPivot.add(weaponModel);
  }

  private rebuildArmoryWeapon(): void {
    this.clearGroup(this.weaponAnchor);
    const model = buildWeaponModel(this.currentWeaponId, this.currentSkinId);
    const s =
      this.currentWeaponId === 'awp'
        ? 1.55
        : this.currentWeaponId === 'knife'
          ? 2.6
          : this.currentWeaponId === 'usps' || this.currentWeaponId === 'deagle' || this.currentWeaponId === 'glock18'
            ? 2.4
            : 1.85;
    model.scale.setScalar(s);
    this.weaponAnchor.add(model);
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
    const dt = Math.min(0.05, Math.max(0.001, (now - this.lastTime) / 1000));
    this.lastTime = now;
    const t = now * 0.001;

    // Smooth camera sway & mode transitions
    this.swayCurX = THREE.MathUtils.damp(this.swayCurX, this.viewMode === 'lobby' ? this.swayTargetX : 0, 4.5, dt);
    this.swayCurY = THREE.MathUtils.damp(this.swayCurY, this.viewMode === 'lobby' ? this.swayTargetY : 0, 4.5, dt);

    const desiredX = this.camPosTarget.x + this.swayCurX;
    const desiredY = this.camPosTarget.y + this.swayCurY;
    this.camera.position.x = THREE.MathUtils.damp(this.camera.position.x, desiredX, 5.5, dt);
    this.camera.position.y = THREE.MathUtils.damp(this.camera.position.y, desiredY, 5.5, dt);
    this.camera.position.z = THREE.MathUtils.damp(this.camera.position.z, this.camPosTarget.z, 5.5, dt);

    this.camLookCur.x = THREE.MathUtils.damp(this.camLookCur.x, this.camLookTarget.x, 5.5, dt);
    this.camLookCur.y = THREE.MathUtils.damp(this.camLookCur.y, this.camLookTarget.y, 5.5, dt);
    this.camLookCur.z = THREE.MathUtils.damp(this.camLookCur.z, this.camLookTarget.z, 5.5, dt);
    this.camera.lookAt(this.camLookCur);

    // Subtle tactical idle breathing, torso micro-turn & weapon bob
    if (this.viewMode === 'lobby') {
      const breath = Math.sin(t * 1.65) * 0.016;
      this.agentRefs.upperBody.position.y = 0.88 + breath;
      this.agentRefs.upperBody.rotation.x = Math.sin(t * 1.65) * 0.012;
      this.agentRefs.upperBody.rotation.y = Math.sin(t * 0.62) * 0.055;
      this.agentRefs.weaponPivot.rotation.set(
        0.08 + Math.sin(t * 1.65 - 0.5) * 0.016,
        -0.42 + Math.sin(t * 0.85) * 0.025,
        0.12
      );
      this.agentGroup.rotation.y = Math.PI + 0.12 + Math.sin(t * 0.35) * 0.04;
      this.operatorRingMat.opacity = 0.66 + Math.sin(t * 2.2) * 0.14;
    }

    // Armory weapon turntable spin
    if (this.viewMode === 'armory') {
      if (this.autoSpin) {
        this.manualRotY += dt * 0.45;
      }
      this.weaponAnchor.rotation.y = THREE.MathUtils.damp(this.weaponAnchor.rotation.y, this.manualRotY, 8, dt);
      this.weaponAnchor.rotation.x = THREE.MathUtils.damp(this.weaponAnchor.rotation.x, this.manualRotX, 8, dt);
      this.weaponAnchor.position.y = 1.15 + Math.sin(t * 1.9) * 0.03;
    }

    this.dustPoints.rotation.y = t * 0.022;
    this.dustPoints.position.y = Math.sin(t * 0.45) * 0.12;

    if (!this.contextLost) {
      this.renderer.render(this.scene, this.camera);
    }

    if (this.isSoftwareGl) {
      this.afterDraw(this.tick);
    } else {
      this.frameId = requestAnimationFrame(this.tick);
    }
  };

  public dispose(): void {
    this.disposed = true;
    cancelAnimationFrame(this.frameId);
    clearTimeout(this.frameId);
    const dom = this.renderer.domElement;
    dom.removeEventListener('pointerdown', this.onPointerDown);
    dom.removeEventListener('webglcontextlost', this.onContextLost);
    dom.removeEventListener('webglcontextrestored', this.onContextRestored);
    window.removeEventListener('pointermove', this.onPointerMove);
    window.removeEventListener('pointerup', this.onPointerUp);
    window.removeEventListener('resize', this.onResize);
    this.renderer.dispose();
    if (dom.parentNode === this.container) {
      this.container.removeChild(dom);
    }
  }
}
