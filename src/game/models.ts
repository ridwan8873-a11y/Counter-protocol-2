import * as THREE from 'three';
import { SKINS } from './data';
import { createContactShadowTexture, getSkinTexture } from './textures';
import type { HitZone, SkinId, Team, WeaponId } from './types';

function makeSkinMaterial(skinId: SkinId): THREE.MeshStandardMaterial {
  const skin = SKINS[skinId];
  return new THREE.MeshStandardMaterial({
    color: 0xffffff,
    map: getSkinTexture(skinId),
    roughness: skin.roughness,
    metalness: skin.metalness,
    flatShading: true,
  });
}

function makeMat(color: number, roughness = 0.55, metalness = 0.25): THREE.MeshStandardMaterial {
  return new THREE.MeshStandardMaterial({
    color,
    roughness,
    metalness,
    flatShading: true,
  });
}

/**
 * Builds a composite 5-10 part procedural weapon model oriented pointing along -Z
 * with its center/grip near the origin so it works cleanly in both FPS viewmodel
 * and Armory turntable inspection.
 */
export function buildWeaponModel(weaponId: WeaponId, skinId: SkinId = 'default'): THREE.Group {
  const group = new THREE.Group();
  const bodyMat = makeSkinMaterial(skinId);
  const darkMetal = makeMat(0x1f2530, 0.35, 0.78);
  const woodMat = makeMat(skinId === 'default' ? 0x7c4a26 : 0x262c38, 0.75, 0.08);
  const rubberMat = makeMat(0x12161d, 0.88, 0.05);
  const accentMat = makeMat(new THREE.Color(SKINS[skinId].accentHex).getHex(), 0.28, 0.65);

  const addPart = (
    geo: THREE.BufferGeometry,
    mat: THREE.Material,
    x: number,
    y: number,
    z: number,
    rx = 0,
    ry = 0,
    rz = 0
  ) => {
    const m = new THREE.Mesh(geo, mat);
    m.position.set(x, y, z);
    m.rotation.set(rx, ry, rz);
    m.castShadow = true;
    m.receiveShadow = true;
    group.add(m);
    return m;
  };

  const tagMag = (obj: THREE.Object3D) => {
    obj.userData.baseY = obj.position.y;
    group.userData.magMesh = obj;
  };
  const tagBolt = (obj: THREE.Object3D) => {
    obj.userData.baseZ = obj.position.z;
    group.userData.boltMesh = obj;
  };

  if (weaponId === 'ak47') {
    // Receiver
    addPart(new THREE.BoxGeometry(0.068, 0.09, 0.34), bodyMat, 0, 0, 0);
    // Top dust cover
    const bolt = addPart(new THREE.BoxGeometry(0.06, 0.032, 0.26), darkMetal, 0, 0.05, 0.02);
    tagBolt(bolt);
    // Barrel
    addPart(new THREE.CylinderGeometry(0.014, 0.014, 0.42, 8), darkMetal, 0, 0.022, -0.37, Math.PI / 2);
    // Gas tube
    addPart(new THREE.CylinderGeometry(0.016, 0.016, 0.22, 8), darkMetal, 0, 0.058, -0.26, Math.PI / 2);
    // Handguard
    addPart(new THREE.BoxGeometry(0.072, 0.062, 0.2), woodMat, 0, 0.01, -0.24);
    // Stock
    addPart(new THREE.BoxGeometry(0.056, 0.1, 0.28), woodMat, 0, -0.022, 0.29, -0.14);
    // Grip
    addPart(new THREE.BoxGeometry(0.044, 0.12, 0.056), rubberMat, 0, -0.095, 0.1, 0.32);
    // Curved banana magazine (grouped so both segments detach together during reload)
    const magGroup = new THREE.Group();
    const magUpper = new THREE.Mesh(new THREE.BoxGeometry(0.042, 0.13, 0.072), darkMetal);
    magUpper.position.set(0, -0.095, -0.06);
    magUpper.rotation.set(-0.22, 0, 0);
    magUpper.castShadow = true;
    magUpper.receiveShadow = true;
    const magLower = new THREE.Mesh(new THREE.BoxGeometry(0.04, 0.115, 0.068), bodyMat);
    magLower.position.set(0, -0.17, -0.09);
    magLower.rotation.set(-0.52, 0, 0);
    magLower.castShadow = true;
    magLower.receiveShadow = true;
    magGroup.add(magUpper, magLower);
    group.add(magGroup);
    tagMag(magGroup);
    // Front sight & muzzle brake
    addPart(new THREE.BoxGeometry(0.018, 0.045, 0.018), darkMetal, 0, 0.052, -0.54);
    addPart(new THREE.CylinderGeometry(0.02, 0.02, 0.04, 8), accentMat, 0, 0.022, -0.58, Math.PI / 2);
  } else if (weaponId === 'm4a1s') {
    // Upper + lower receiver
    addPart(new THREE.BoxGeometry(0.064, 0.088, 0.32), bodyMat, 0, 0.004, 0);
    // Top rail
    const bolt = addPart(new THREE.BoxGeometry(0.04, 0.02, 0.34), darkMetal, 0, 0.056, -0.02);
    tagBolt(bolt);
    // Carry handle / optic base
    addPart(new THREE.BoxGeometry(0.042, 0.042, 0.14), darkMetal, 0, 0.082, 0.03);
    // Handguard quad rail
    addPart(new THREE.CylinderGeometry(0.034, 0.034, 0.24, 8), darkMetal, 0, 0.015, -0.26, Math.PI / 2);
    // Long iconic suppressor
    addPart(new THREE.CylinderGeometry(0.026, 0.026, 0.28, 10), bodyMat, 0, 0.015, -0.53, Math.PI / 2);
    addPart(new THREE.CylinderGeometry(0.028, 0.028, 0.024, 10), accentMat, 0, 0.015, -0.44, Math.PI / 2);
    // Collapsible stock
    addPart(new THREE.CylinderGeometry(0.018, 0.018, 0.2, 8), darkMetal, 0, 0.008, 0.24, Math.PI / 2);
    addPart(new THREE.BoxGeometry(0.05, 0.12, 0.09), rubberMat, 0, -0.012, 0.34);
    // Straight mag & grip
    const mag = addPart(new THREE.BoxGeometry(0.038, 0.17, 0.068), darkMetal, 0, -0.115, -0.08, -0.08);
    tagMag(mag);
    addPart(new THREE.BoxGeometry(0.042, 0.115, 0.052), rubberMat, 0, -0.09, 0.08, 0.3);
  } else if (weaponId === 'awp') {
    // Heavy rifle chassis
    addPart(new THREE.BoxGeometry(0.072, 0.1, 0.56), bodyMat, 0, -0.005, 0.02);
    // Thumbhole stock end
    addPart(new THREE.BoxGeometry(0.066, 0.12, 0.26), bodyMat, 0, -0.025, 0.38);
    addPart(new THREE.BoxGeometry(0.068, 0.125, 0.04), rubberMat, 0, -0.025, 0.52);
    // Cheek riser
    addPart(new THREE.BoxGeometry(0.058, 0.036, 0.16), rubberMat, 0, 0.052, 0.33);
    // Heavy fluted barrel
    addPart(new THREE.CylinderGeometry(0.016, 0.022, 0.64, 8), darkMetal, 0, 0.028, -0.56, Math.PI / 2);
    // Muzzle brake
    addPart(new THREE.BoxGeometry(0.05, 0.04, 0.09), accentMat, 0, 0.028, -0.9);
    // High-power scope
    addPart(new THREE.CylinderGeometry(0.024, 0.024, 0.28, 10), darkMetal, 0, 0.098, -0.02, Math.PI / 2);
    addPart(new THREE.CylinderGeometry(0.036, 0.024, 0.1, 10), darkMetal, 0, 0.098, -0.19, Math.PI / 2);
    addPart(new THREE.CylinderGeometry(0.03, 0.024, 0.08, 10), darkMetal, 0, 0.098, 0.14, Math.PI / 2);
    // Glass objective lens glow
    addPart(new THREE.CircleGeometry(0.03, 12), makeMat(0x38bdf8, 0.05, 0.9), 0, 0.098, -0.241, 0, Math.PI, 0);
    // Scope rings & mag & bolt
    addPart(new THREE.BoxGeometry(0.04, 0.055, 0.025), darkMetal, 0, 0.068, -0.07);
    addPart(new THREE.BoxGeometry(0.04, 0.055, 0.025), darkMetal, 0, 0.068, 0.05);
    const mag = addPart(new THREE.BoxGeometry(0.044, 0.08, 0.08), darkMetal, 0, -0.085, -0.08);
    tagMag(mag);
    const bolt = addPart(new THREE.CylinderGeometry(0.008, 0.008, 0.08, 6), accentMat, 0.055, 0.01, 0.08, 0, 0, Math.PI / 2.2);
    tagBolt(bolt);
  } else if (weaponId === 'deagle') {
    // Chunky iconic triangular slide
    const slide = addPart(new THREE.BoxGeometry(0.064, 0.068, 0.27), bodyMat, 0, 0.042, -0.04);
    tagBolt(slide);
    addPart(new THREE.BoxGeometry(0.052, 0.022, 0.25), darkMetal, 0, 0.08, -0.04);
    // Frame
    addPart(new THREE.BoxGeometry(0.058, 0.036, 0.21), darkMetal, 0, -0.004, -0.01);
    // Grip
    addPart(new THREE.BoxGeometry(0.05, 0.14, 0.072), rubberMat, 0, -0.08, 0.065, 0.24);
    // Accent barrel band & sights
    addPart(new THREE.BoxGeometry(0.066, 0.014, 0.03), accentMat, 0, 0.042, -0.15);
    addPart(new THREE.BoxGeometry(0.018, 0.022, 0.02), accentMat, 0, 0.095, -0.155);
  } else if (weaponId === 'usps') {
    // Slide & frame
    const slide = addPart(new THREE.BoxGeometry(0.046, 0.05, 0.2), bodyMat, 0, 0.036, 0);
    tagBolt(slide);
    addPart(new THREE.BoxGeometry(0.044, 0.03, 0.18), darkMetal, 0, 0.002, 0.01);
    // Grip
    addPart(new THREE.BoxGeometry(0.04, 0.12, 0.058), rubberMat, 0, -0.068, 0.058, 0.22);
    // Suppressor
    addPart(new THREE.CylinderGeometry(0.02, 0.02, 0.2, 10), darkMetal, 0, 0.036, -0.2, Math.PI / 2);
    addPart(new THREE.CylinderGeometry(0.021, 0.021, 0.018, 10), accentMat, 0, 0.036, -0.11, Math.PI / 2);
  } else if (weaponId === 'knife') {
    // Tactical bayonet / karambit-inspired sharp blade
    addPart(new THREE.BoxGeometry(0.028, 0.036, 0.14), rubberMat, 0, 0, 0.09);
    addPart(new THREE.BoxGeometry(0.056, 0.02, 0.018), darkMetal, 0, 0, 0.015);
    addPart(new THREE.BoxGeometry(0.01, 0.048, 0.22), bodyMat, 0, 0.008, -0.1);
    // Sharp tapered tip
    const tip = addPart(new THREE.ConeGeometry(0.026, 0.09, 4), accentMat, 0, 0.008, -0.255, -Math.PI / 2, 0, Math.PI / 4);
    tip.scale.set(0.28, 1, 1);
    // Pommel ring
    addPart(new THREE.TorusGeometry(0.022, 0.006, 6, 12), accentMat, 0, 0, 0.18, 0, Math.PI / 2, 0);
  } else if (weaponId === 'c4') {
    addPart(new THREE.BoxGeometry(0.26, 0.08, 0.18), makeMat(0x5a5e4b, 0.8, 0.1), 0, 0, 0);
    addPart(new THREE.BoxGeometry(0.11, 0.022, 0.08), makeMat(0x1f2937, 0.4, 0.6), -0.04, 0.048, 0.02);
    // Keypad
    addPart(new THREE.BoxGeometry(0.075, 0.016, 0.09), makeMat(0x94a3b8, 0.5, 0.4), 0.06, 0.045, 0.01);
    // LED indicator
    const led = new THREE.Mesh(
      new THREE.SphereGeometry(0.012, 8, 8),
      new THREE.MeshBasicMaterial({ color: 0xff2b2b })
    );
    led.name = 'c4_led';
    led.position.set(-0.04, 0.062, -0.03);
    group.add(led);
    // Straps
    addPart(new THREE.BoxGeometry(0.27, 0.085, 0.024), rubberMat, 0, 0, -0.05);
    addPart(new THREE.BoxGeometry(0.27, 0.085, 0.024), rubberMat, 0, 0, 0.05);
  } else if (weaponId === 'smoke') {
    addPart(new THREE.CylinderGeometry(0.04, 0.04, 0.16, 10), makeMat(0x64748b, 0.55, 0.45), 0, 0, 0);
    addPart(new THREE.CylinderGeometry(0.042, 0.042, 0.03, 10), makeMat(0x38bdf8, 0.4, 0.4), 0, 0.02, 0);
    addPart(new THREE.BoxGeometry(0.026, 0.04, 0.03), darkMetal, 0, 0.095, 0);
    addPart(new THREE.TorusGeometry(0.016, 0.004, 6, 10), accentMat, 0.02, 0.095, 0);
  } else if (weaponId === 'flash') {
    addPart(new THREE.CylinderGeometry(0.036, 0.036, 0.15, 10), makeMat(0x94a3b8, 0.35, 0.65), 0, 0, 0);
    addPart(new THREE.CylinderGeometry(0.038, 0.038, 0.028, 10), makeMat(0xfef08a, 0.3, 0.2), 0, 0.01, 0);
    addPart(new THREE.BoxGeometry(0.026, 0.04, 0.03), darkMetal, 0, 0.09, 0);
  } else if (weaponId === 'galil') {
    // Budget T-side rifle: sleeker receiver, side-folding wire stock, long 35-rd mag
    addPart(new THREE.BoxGeometry(0.064, 0.085, 0.34), bodyMat, 0, 0, 0);
    const bolt = addPart(new THREE.BoxGeometry(0.056, 0.028, 0.24), darkMetal, 0, 0.048, 0.01);
    tagBolt(bolt);
    addPart(new THREE.CylinderGeometry(0.013, 0.013, 0.4, 8), darkMetal, 0, 0.02, -0.35, Math.PI / 2);
    addPart(new THREE.BoxGeometry(0.066, 0.058, 0.2), darkMetal, 0, 0.012, -0.23);
    // Folding tubular stock
    addPart(new THREE.BoxGeometry(0.02, 0.022, 0.26), darkMetal, 0, 0.012, 0.29);
    addPart(new THREE.BoxGeometry(0.02, 0.022, 0.26), darkMetal, 0, -0.048, 0.29, -0.1);
    addPart(new THREE.BoxGeometry(0.036, 0.095, 0.04), rubberMat, 0, -0.018, 0.42);
    addPart(new THREE.BoxGeometry(0.042, 0.11, 0.052), rubberMat, 0, -0.092, 0.09, 0.3);
    const mag = addPart(new THREE.BoxGeometry(0.04, 0.18, 0.066), accentMat, 0, -0.125, -0.06, -0.22);
    tagMag(mag);
    addPart(new THREE.BoxGeometry(0.016, 0.04, 0.016), darkMetal, 0, 0.05, -0.5);
  } else if (weaponId === 'famas') {
    // Bullpup CT rifle with iconic oversized carry handle & rear magazine
    addPart(new THREE.BoxGeometry(0.068, 0.096, 0.44), bodyMat, 0, 0, 0.04);
    // Carry handle bridge
    addPart(new THREE.BoxGeometry(0.044, 0.022, 0.36), darkMetal, 0, 0.092, -0.02);
    addPart(new THREE.BoxGeometry(0.042, 0.05, 0.034), darkMetal, 0, 0.062, -0.17);
    addPart(new THREE.BoxGeometry(0.042, 0.05, 0.034), darkMetal, 0, 0.062, 0.13);
    // Barrel poking out front
    addPart(new THREE.CylinderGeometry(0.013, 0.013, 0.28, 8), darkMetal, 0, 0.018, -0.31, Math.PI / 2);
    addPart(new THREE.CylinderGeometry(0.018, 0.018, 0.04, 8), accentMat, 0, 0.018, -0.45, Math.PI / 2);
    // Forward grip & rear bullpup magazine
    addPart(new THREE.BoxGeometry(0.042, 0.115, 0.054), rubberMat, 0, -0.09, -0.06, 0.26);
    const mag = addPart(new THREE.BoxGeometry(0.038, 0.15, 0.062), darkMetal, 0, -0.11, 0.16, -0.06);
    tagMag(mag);
    addPart(new THREE.BoxGeometry(0.068, 0.11, 0.04), rubberMat, 0, -0.005, 0.27);
  } else if (weaponId === 'mp9') {
    // Compact CT SMG with folded side stock & vertical foregrip
    addPart(new THREE.BoxGeometry(0.058, 0.082, 0.26), bodyMat, 0, 0.01, -0.02);
    const bolt = addPart(new THREE.BoxGeometry(0.034, 0.016, 0.22), darkMetal, 0, 0.058, -0.02);
    tagBolt(bolt);
    addPart(new THREE.CylinderGeometry(0.014, 0.014, 0.12, 8), accentMat, 0, 0.018, -0.2, Math.PI / 2);
    // Integrated foregrip & rear grip + long stick mag
    addPart(new THREE.BoxGeometry(0.036, 0.088, 0.038), rubberMat, 0, -0.068, -0.12, -0.08);
    addPart(new THREE.BoxGeometry(0.04, 0.12, 0.05), rubberMat, 0, -0.075, 0.05, 0.2);
    const mag = addPart(new THREE.BoxGeometry(0.032, 0.16, 0.042), darkMetal, 0, -0.14, 0.055, 0.1);
    tagMag(mag);
    addPart(new THREE.BoxGeometry(0.018, 0.042, 0.18), darkMetal, 0.035, 0.012, 0.14);
  } else if (weaponId === 'mac10') {
    // Boxy iconic T-side SMG with super long bottom mag
    addPart(new THREE.BoxGeometry(0.064, 0.088, 0.24), bodyMat, 0, 0.016, -0.02);
    const bolt = addPart(new THREE.BoxGeometry(0.056, 0.022, 0.19), darkMetal, 0, 0.066, -0.02);
    tagBolt(bolt);
    addPart(new THREE.CylinderGeometry(0.016, 0.016, 0.1, 8), darkMetal, 0, 0.018, -0.19, Math.PI / 2);
    // Strap handle & super long straight magazine
    addPart(new THREE.BoxGeometry(0.044, 0.125, 0.054), rubberMat, 0, -0.082, 0.04, 0.12);
    const mag = addPart(new THREE.BoxGeometry(0.034, 0.18, 0.046), accentMat, 0, -0.17, 0.048, 0.06);
    tagMag(mag);
    // Wire stock cap
    addPart(new THREE.BoxGeometry(0.05, 0.06, 0.02), darkMetal, 0, 0.012, 0.12);
  } else if (weaponId === 'glock18') {
    // Blocky T-side starter pistol without suppressor
    const slide = addPart(new THREE.BoxGeometry(0.046, 0.048, 0.21), bodyMat, 0, 0.036, -0.01);
    tagBolt(slide);
    addPart(new THREE.BoxGeometry(0.044, 0.032, 0.19), rubberMat, 0, 0.002, 0.0);
    addPart(new THREE.BoxGeometry(0.04, 0.125, 0.058), rubberMat, 0, -0.072, 0.055, 0.26);
    addPart(new THREE.BoxGeometry(0.016, 0.016, 0.018), accentMat, 0, 0.066, -0.095);
    addPart(new THREE.BoxGeometry(0.032, 0.014, 0.018), accentMat, 0, 0.064, 0.08);
  } else if (weaponId === 'he') {
    addPart(new THREE.SphereGeometry(0.058, 10, 8), makeMat(0x3f4d3b, 0.65, 0.25), 0, 0, 0);
    addPart(new THREE.CylinderGeometry(0.059, 0.059, 0.016, 10), makeMat(0xef4444, 0.4, 0.2), 0, 0.01, 0);
    addPart(new THREE.BoxGeometry(0.026, 0.04, 0.03), darkMetal, 0, 0.068, 0);
  } else if (weaponId === 'nova') {
    // 12-gauge pump shotgun: long receiver, barrel + underbarrel tube, ribbed pump forend & angled stock
    addPart(new THREE.BoxGeometry(0.062, 0.088, 0.28), bodyMat, 0, 0.004, 0.02);
    // Barrel
    addPart(new THREE.CylinderGeometry(0.018, 0.018, 0.56, 8), darkMetal, 0, 0.03, -0.39, Math.PI / 2);
    // Underbarrel tube magazine
    addPart(new THREE.CylinderGeometry(0.015, 0.015, 0.46, 8), darkMetal, 0, -0.006, -0.34, Math.PI / 2);
    // Ribbed sliding pump forend (grouped so pump body + accent band rack together)
    const pumpGroup = new THREE.Group();
    const pumpBody = new THREE.Mesh(new THREE.BoxGeometry(0.058, 0.054, 0.2), rubberMat);
    pumpBody.position.set(0, -0.01, -0.28);
    pumpBody.castShadow = true;
    pumpBody.receiveShadow = true;
    const pumpBand = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.056, 0.022), accentMat);
    pumpBand.position.set(0, -0.01, -0.22);
    pumpBand.castShadow = true;
    pumpBand.receiveShadow = true;
    pumpGroup.add(pumpBody, pumpBand);
    group.add(pumpGroup);
    tagBolt(pumpGroup);
    // Angled shotgun buttstock & grip
    addPart(new THREE.BoxGeometry(0.052, 0.095, 0.26), bodyMat, 0, -0.045, 0.27, -0.24);
    addPart(new THREE.BoxGeometry(0.054, 0.105, 0.03), rubberMat, 0, -0.075, 0.4, -0.24);
    // Front brass bead sight
    addPart(new THREE.BoxGeometry(0.012, 0.018, 0.014), accentMat, 0, 0.054, -0.65);
  } else if (weaponId === 'molotov') {
    // Amber glass bottle + crimson label + burning cloth rag wick
    addPart(new THREE.CylinderGeometry(0.042, 0.046, 0.13, 10), makeMat(0x92400e, 0.15, 0.1), 0, -0.02, 0);
    addPart(new THREE.CylinderGeometry(0.018, 0.042, 0.055, 10), makeMat(0xb45309, 0.15, 0.1), 0, 0.07, 0);
    addPart(new THREE.CylinderGeometry(0.017, 0.017, 0.045, 8), makeMat(0x78350f, 0.2, 0.1), 0, 0.115, 0);
    addPart(new THREE.CylinderGeometry(0.044, 0.044, 0.032, 10), makeMat(0xdc2626, 0.6, 0.1), 0, -0.02, 0);
    // Cloth rag & glowing ember tip
    const rag = addPart(new THREE.BoxGeometry(0.028, 0.055, 0.024), makeMat(0xe2e8f0, 0.9, 0.02), 0.008, 0.145, 0, 0.15, 0, -0.28);
    rag.castShadow = false;
    const ember = new THREE.Mesh(
      new THREE.SphereGeometry(0.018, 6, 6),
      new THREE.MeshBasicMaterial({ color: 0xf97316 })
    );
    ember.position.set(0.016, 0.172, 0.006);
    group.add(ember);
  } else if (weaponId === 'incendiary') {
    // Thermite canister with red/silver markings & safety spoon
    addPart(new THREE.CylinderGeometry(0.042, 0.042, 0.17, 10), makeMat(0x334155, 0.4, 0.65), 0, 0, 0);
    addPart(new THREE.CylinderGeometry(0.044, 0.044, 0.04, 10), makeMat(0xef4444, 0.4, 0.25), 0, 0.015, 0);
    addPart(new THREE.CylinderGeometry(0.043, 0.043, 0.02, 10), makeMat(0xf59e0b, 0.35, 0.3), 0, -0.045, 0);
    addPart(new THREE.BoxGeometry(0.026, 0.042, 0.034), darkMetal, 0, 0.1, 0);
    addPart(new THREE.BoxGeometry(0.012, 0.1, 0.018), makeMat(0x94a3b8, 0.3, 0.7), 0.045, 0.05, 0, 0, 0, -0.14);
  }

  return group;
}

/**
 * Builds stylized first-person tactical forearms & gloved hands matched to CT/T team colors
 * so weapons feel grounded instead of floating in front of the camera.
 */
export function buildViewModelArms(team: Team, weaponId: WeaponId): THREE.Group {
  const arms = new THREE.Group();
  const isCT = team === 'CT';
  const sleeveMat = makeMat(isCT ? 0x223654 : 0x6b563c, 0.8, 0.08);
  const cuffMat = makeMat(isCT ? 0x38bdf8 : 0xf5b700, 0.4, 0.4);
  const gloveMat = makeMat(0x161b24, 0.82, 0.12);

  const isSmall =
    weaponId === 'usps' ||
    weaponId === 'glock18' ||
    weaponId === 'deagle' ||
    weaponId === 'knife' ||
    weaponId === 'smoke' ||
    weaponId === 'flash' ||
    weaponId === 'he' ||
    weaponId === 'molotov' ||
    weaponId === 'incendiary';

  // Right trigger hand + forearm
  const rightSleeve = new THREE.Mesh(new THREE.BoxGeometry(0.095, 0.088, 0.34), sleeveMat);
  rightSleeve.position.set(0.03, -0.14, 0.28);
  rightSleeve.rotation.set(0.28, -0.12, 0);
  arms.add(rightSleeve);

  const rightCuff = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.094, 0.03), cuffMat);
  rightCuff.position.set(0.015, -0.095, 0.125);
  rightCuff.rotation.set(0.28, -0.12, 0);
  arms.add(rightCuff);

  const rightHand = new THREE.Mesh(new THREE.BoxGeometry(0.072, 0.072, 0.1), gloveMat);
  rightHand.position.set(0.01, -0.08, 0.065);
  arms.add(rightHand);

  // Left support hand + forearm (tucked closer on pistols, extended on rifles/SMGs)
  const leftSleeve = new THREE.Mesh(new THREE.BoxGeometry(0.09, 0.084, 0.38), sleeveMat);
  if (
    weaponId === 'knife' ||
    weaponId === 'c4' ||
    weaponId === 'smoke' ||
    weaponId === 'flash' ||
    weaponId === 'he' ||
    weaponId === 'molotov' ||
    weaponId === 'incendiary'
  ) {
    leftSleeve.visible = false;
  } else {
    leftSleeve.position.set(isSmall ? -0.15 : -0.17, isSmall ? -0.17 : -0.13, isSmall ? 0.16 : 0.06);
    leftSleeve.rotation.set(0.24, isSmall ? 0.52 : 0.62, 0);
    arms.add(leftSleeve);

    const leftCuff = new THREE.Mesh(new THREE.BoxGeometry(0.096, 0.09, 0.03), cuffMat);
    leftCuff.position.set(isSmall ? -0.085 : -0.08, isSmall ? -0.12 : -0.085, isSmall ? 0.06 : -0.08);
    leftCuff.rotation.set(0.24, isSmall ? 0.52 : 0.62, 0);
    arms.add(leftCuff);

    const leftHand = new THREE.Mesh(new THREE.BoxGeometry(0.07, 0.066, 0.095), gloveMat);
    leftHand.position.set(isSmall ? -0.035 : -0.025, isSmall ? -0.095 : -0.045, isSmall ? 0.02 : -0.16);
    arms.add(leftHand);
  }

  return arms;
}

export interface AgentModelRefs {
  group: THREE.Group;
  upperBody: THREE.Group;
  headGroup: THREE.Group;
  headMesh: THREE.Mesh;
  torsoMesh: THREE.Mesh;
  leftLeg: THREE.Group;
  rightLeg: THREE.Group;
  leftKnee: THREE.Group;
  rightKnee: THREE.Group;
  armL: THREE.Mesh;
  armR: THREE.Mesh;
  weaponPivot: THREE.Group;
  hitMeshes: THREE.Mesh[];
  muzzleFlash: THREE.Mesh;
  c4BackMesh: THREE.Group;
}

const _sharedShadowTex = createContactShadowTexture();

function tagHitMesh(mesh: THREE.Mesh, zone: HitZone, actorId: string): THREE.Mesh {
  mesh.userData.hitZone = zone;
  mesh.userData.actorId = actorId;
  return mesh;
}

/**
 * Builds a stylized low-poly CS2 tactical operator with distinct CT/T silhouette,
 * bottom-center pivot (y=0 at feet), articulated legs, held weapon, and hitbox tags.
 */
export function buildAgentModel(
  team: Team,
  actorId: string,
  weaponId: WeaponId = team === 'CT' ? 'm4a1s' : 'ak47'
): AgentModelRefs {
  const group = new THREE.Group();
  const isCT = team === 'CT';

  const uniformMat = makeMat(isCT ? 0x263b59 : 0x6b563c, 0.78, 0.08);
  const vestMat = makeMat(isCT ? 0x162030 : 0x3b2f24, 0.65, 0.22);
  const accentMat = makeMat(isCT ? 0x38bdf8 : 0xf5b700, 0.35, 0.5);
  const skinMat = makeMat(0xcfa582, 0.8, 0.05);
  const helmetMat = makeMat(isCT ? 0x1d2b40 : 0x2d2620, 0.45, 0.45);
  const bootMat = makeMat(0x16181f, 0.85, 0.1);

  // Soft contact shadow disc on ground
  const shadowDisc = new THREE.Mesh(
    new THREE.CircleGeometry(0.45, 16),
    new THREE.MeshBasicMaterial({
      map: _sharedShadowTex,
      transparent: true,
      opacity: 0.5,
      depthWrite: false,
    })
  );
  shadowDisc.rotation.x = -Math.PI / 2;
  shadowDisc.position.y = 0.018;
  group.add(shadowDisc);

  const hitMeshes: THREE.Mesh[] = [];

  // Legs (articulated around hips y = 0.86 with knee joints at y = -0.44)
  const makeLeg = (side: -1 | 1) => {
    const legGroup = new THREE.Group();
    legGroup.position.set(side * 0.14, 0.86, 0);
    const thigh = tagHitMesh(
      new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.46, 0.2), uniformMat),
      'limb',
      actorId
    );
    thigh.position.y = -0.23;
    thigh.castShadow = true;
    legGroup.add(thigh);
    hitMeshes.push(thigh);

    const kneeGroup = new THREE.Group();
    kneeGroup.position.set(0, -0.44, 0);
    legGroup.add(kneeGroup);

    const shin = tagHitMesh(
      new THREE.Mesh(new THREE.BoxGeometry(0.15, 0.34, 0.17), vestMat),
      'limb',
      actorId
    );
    shin.position.y = -0.17;
    shin.castShadow = true;
    kneeGroup.add(shin);
    hitMeshes.push(shin);

    const boot = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.1, 0.24), bootMat);
    boot.position.set(0, -0.37, -0.03);
    boot.castShadow = true;
    kneeGroup.add(boot);

    return { legGroup, kneeGroup };
  };

  const leftLegData = makeLeg(-1);
  const rightLegData = makeLeg(1);
  const leftLeg = leftLegData.legGroup;
  const rightLeg = rightLegData.legGroup;
  const leftKnee = leftLegData.kneeGroup;
  const rightKnee = rightLegData.kneeGroup;
  group.add(leftLeg, rightLeg);

  // Articulated upper body pivot at hip height (y = 0.88) so lean/twist/bob/crouch move seamlessly
  const upperBody = new THREE.Group();
  upperBody.position.set(0, 0.88, 0);
  group.add(upperBody);

  // Pelvis / Stomach
  const stomach = tagHitMesh(
    new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.24, 0.26), uniformMat),
    'stomach',
    actorId
  );
  stomach.position.y = 0.1;
  stomach.castShadow = true;
  upperBody.add(stomach);
  hitMeshes.push(stomach);

  // Torso / Chest with tactical plate carrier
  const torsoMesh = tagHitMesh(
    new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.44, 0.3), vestMat),
    'chest',
    actorId
  );
  torsoMesh.position.y = 0.44;
  torsoMesh.castShadow = true;
  upperBody.add(torsoMesh);
  hitMeshes.push(torsoMesh);

  // Shoulder pads & team stripe for instant friend/foe readability
  for (const s of [-1, 1]) {
    const pad = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.18, 0.26), uniformMat);
    pad.position.set(s * 0.29, 0.56, 0);
    pad.castShadow = true;
    upperBody.add(pad);

    const stripe = new THREE.Mesh(new THREE.BoxGeometry(0.13, 0.05, 0.27), accentMat);
    stripe.position.set(s * 0.29, 0.51, 0);
    upperBody.add(stripe);
  }

  // Chest ammo pouches
  const pouch = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.12, 0.06), makeMat(0x11151d, 0.7, 0.2));
  pouch.position.set(0, 0.34, -0.17);
  upperBody.add(pouch);

  // C4 pack on back (visible when carrying)
  const c4BackMesh = buildWeaponModel('c4', 'default');
  c4BackMesh.scale.setScalar(0.85);
  c4BackMesh.position.set(0, 0.42, 0.19);
  c4BackMesh.rotation.set(Math.PI / 2, 0, Math.PI / 2);
  c4BackMesh.visible = false;
  upperBody.add(c4BackMesh);

  // Head group pivoted at neck (y = 0.70) so head looks/tilts naturally on death & aiming
  const headGroup = new THREE.Group();
  headGroup.position.set(0, 0.7, 0);
  upperBody.add(headGroup);

  const headMesh = tagHitMesh(
    new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.28, 0.28), isCT ? helmetMat : skinMat),
    'head',
    actorId
  );
  headMesh.position.y = 0.14;
  headMesh.castShadow = true;
  headGroup.add(headMesh);
  hitMeshes.push(headMesh);

  if (isCT) {
    const helmetDome = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.16, 0.32), helmetMat);
    helmetDome.position.y = 0.23;
    helmetDome.castShadow = true;
    headGroup.add(helmetDome);
    const visor = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.08, 0.06), makeMat(0x38bdf8, 0.12, 0.85));
    visor.position.set(0, 0.15, -0.14);
    headGroup.add(visor);
  } else {
    const balaclava = new THREE.Mesh(new THREE.BoxGeometry(0.295, 0.14, 0.295), makeMat(0x231f1b, 0.9, 0.05));
    balaclava.position.y = 0.08;
    headGroup.add(balaclava);
    const band = new THREE.Mesh(new THREE.BoxGeometry(0.3, 0.06, 0.3), makeMat(0xdc2626, 0.7, 0.05));
    band.position.y = 0.24;
    headGroup.add(band);
    const shades = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.065, 0.05), makeMat(0x111827, 0.15, 0.85));
    shades.position.set(0, 0.16, -0.135);
    headGroup.add(shades);
  }

  // Arms holding weapon forward (-Z)
  const weaponPivot = new THREE.Group();
  weaponPivot.position.set(0.24, 0.44, -0.2);
  const armR = new THREE.Mesh(new THREE.BoxGeometry(0.11, 0.12, 0.42), uniformMat);
  armR.position.set(0.03, -0.02, -0.08);
  weaponPivot.add(armR);

  const armL = new THREE.Mesh(new THREE.BoxGeometry(0.11, 0.11, 0.48), uniformMat);
  armL.position.set(-0.22, -0.04, -0.12);
  armL.rotation.y = -0.55;
  weaponPivot.add(armL);

  const weaponModel = buildWeaponModel(weaponId, 'default');
  weaponModel.position.set(0, -0.02, -0.24);
  weaponModel.scale.setScalar(0.92);
  weaponModel.name = 'held_weapon';
  weaponPivot.add(weaponModel);

  const muzzleFlash = new THREE.Mesh(
    new THREE.SphereGeometry(0.09, 6, 6),
    new THREE.MeshBasicMaterial({ color: 0xffd166, transparent: true, opacity: 0.9 })
  );
  muzzleFlash.position.set(0, 0.02, -0.82);
  muzzleFlash.visible = false;
  weaponPivot.add(muzzleFlash);

  upperBody.add(weaponPivot);

  // Invisible generous raycast hitbox proxies inside upperBody so hitboxes track lean/crouch/bob
  const hitProxyMat = new THREE.MeshBasicMaterial({
    colorWrite: false,
    depthWrite: false,
  });

  const headProxy = tagHitMesh(
    new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.42, 0.42), hitProxyMat),
    'head',
    actorId
  );
  headProxy.position.y = 0.86;
  upperBody.add(headProxy);
  hitMeshes.push(headProxy);

  const chestProxy = tagHitMesh(
    new THREE.Mesh(new THREE.BoxGeometry(0.68, 0.54, 0.46), hitProxyMat),
    'chest',
    actorId
  );
  chestProxy.position.y = 0.45;
  upperBody.add(chestProxy);
  hitMeshes.push(chestProxy);

  const stomachProxy = tagHitMesh(
    new THREE.Mesh(new THREE.BoxGeometry(0.56, 0.34, 0.42), hitProxyMat),
    'stomach',
    actorId
  );
  stomachProxy.position.y = 0.04;
  upperBody.add(stomachProxy);
  hitMeshes.push(stomachProxy);

  return {
    group,
    upperBody,
    headGroup,
    headMesh,
    torsoMesh,
    leftLeg,
    rightLeg,
    leftKnee,
    rightKnee,
    armL,
    armR,
    weaponPivot,
    hitMeshes,
    muzzleFlash,
    c4BackMesh,
  };
}

/**
 * Floating 3D nametag sprite so [BOT] actors and live online human players are
 * immediately distinguishable in multiplayer matches.
 */
export function createActorBadgeSprite(
  label: string,
  isBot: boolean,
  team: Team,
  isFfa = false
): THREE.Sprite {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 56;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    ctx.fillStyle = isBot ? 'rgba(15, 23, 42, 0.78)' : 'rgba(11, 14, 20, 0.88)';
    ctx.fillRect(8, 10, canvas.width - 16, 36);
    const borderHex = isBot ? '#94A3B8' : isFfa ? '#F43F5E' : team === 'CT' ? '#38BDF8' : '#F5B700';
    ctx.strokeStyle = borderHex;
    ctx.lineWidth = 3;
    ctx.strokeRect(8, 10, canvas.width - 16, 36);

    ctx.fillStyle = isBot ? '#CBD5E1' : '#FFFFFF';
    ctx.font = 'bold 21px sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    const text = isBot && !label.startsWith('[BOT]') ? `[BOT] ${label}` : label;
    ctx.fillText(text.slice(0, 18), canvas.width / 2, 29);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  const mat = new THREE.SpriteMaterial({
    map: tex,
    transparent: true,
    depthTest: true,
    depthWrite: false,
  });
  const sprite = new THREE.Sprite(mat);
  sprite.scale.set(1.55, 0.34, 1);
  sprite.position.set(0, 2.18, 0);
  sprite.name = 'actor_badge';
  return sprite;
}

