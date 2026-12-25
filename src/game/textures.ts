import * as THREE from 'three';
import { SKINS } from './data';
import type { SkinId } from './types';

let _maxAniso = 4;
export function setMaxAnisotropy(val: number): void {
  _maxAniso = Math.max(1, val);
}

function finalizeTexture(canvas: HTMLCanvasElement, repeatX = 1, repeatY = 1, isColor = true): THREE.CanvasTexture {
  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(repeatX, repeatY);
  tex.anisotropy = _maxAniso;
  tex.colorSpace = isColor ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  tex.needsUpdate = true;
  return tex;
}

const skinTexCache = new Map<SkinId, THREE.CanvasTexture>();

export function getSkinTexture(skinId: SkinId): THREE.CanvasTexture {
  const cached = skinTexCache.get(skinId);
  if (cached) return cached;

  const skin = SKINS[skinId];
  const size = 256;
  const c = document.createElement('canvas');
  c.width = size;
  c.height = size;
  const ctx = c.getContext('2d')!;

  ctx.fillStyle = skin.primaryHex;
  ctx.fillRect(0, 0, size, size);

  if (skin.pattern === 'solid') {
    ctx.fillStyle = skin.secondaryHex;
    ctx.fillRect(0, size * 0.6, size, size * 0.4);
    for (let i = 0; i < 600; i++) {
      const x = Math.random() * size;
      const y = Math.random() * size;
      ctx.fillStyle = i % 2 === 0 ? 'rgba(255,255,255,0.035)' : 'rgba(0,0,0,0.08)';
      ctx.fillRect(x, y, 2, 2);
    }
  } else if (skin.pattern === 'carbon') {
    // Diagonal carbon weave + gold trim stripe
    ctx.fillStyle = '#1b202b';
    ctx.fillRect(0, 0, size, size);
    for (let y = 0; y < size; y += 8) {
      for (let x = 0; x < size; x += 8) {
        ctx.fillStyle = (x / 8 + y / 8) % 2 === 0 ? '#272f40' : '#12161f';
        ctx.fillRect(x, y, 7, 7);
      }
    }
    ctx.fillStyle = skin.accentHex;
    ctx.fillRect(0, 118, size, 12);
    ctx.fillStyle = '#0b0e14';
    ctx.fillRect(0, 130, size, 5);
  } else if (skin.pattern === 'jade') {
    const grad = ctx.createLinearGradient(0, 0, size, size);
    grad.addColorStop(0, '#064e3b');
    grad.addColorStop(0.5, '#10b981');
    grad.addColorStop(1, '#047857');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, size, size);
    // Flowing jade veins
    ctx.strokeStyle = 'rgba(229, 185, 78, 0.72)';
    ctx.lineWidth = 4;
    for (let i = 0; i < 6; i++) {
      ctx.beginPath();
      ctx.moveTo(0, i * 44);
      ctx.bezierCurveTo(size * 0.3, i * 44 + 24, size * 0.7, i * 44 - 24, size, i * 44 + 10);
      ctx.stroke();
    }
    ctx.strokeStyle = 'rgba(255,255,255,0.22)';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(0, 60);
    ctx.bezierCurveTo(90, 20, 170, 120, size, 40);
    ctx.stroke();
  } else if (skin.pattern === 'printstream') {
    ctx.fillStyle = '#f1f5f9';
    ctx.fillRect(0, 0, size, size);
    // Bold geometric black panels + cyan pearlescent accent
    ctx.fillStyle = '#0f141e';
    ctx.beginPath();
    ctx.moveTo(0, 145);
    ctx.lineTo(130, 145);
    ctx.lineTo(170, 256);
    ctx.lineTo(0, 256);
    ctx.closePath();
    ctx.fill();
    ctx.fillStyle = '#38bdf8';
    ctx.fillRect(0, 134, size, 6);
    ctx.fillStyle = '#0f141e';
    ctx.fillRect(190, 26, 22, 22);
    ctx.fillRect(218, 26, 8, 22);
    ctx.fillRect(190, 56, 36, 4);
    ctx.strokeStyle = 'rgba(15, 20, 30, 0.4)';
    ctx.lineWidth = 2;
    ctx.strokeRect(20, 20, 120, 38);
  } else if (skin.pattern === 'asiimov') {
    ctx.fillStyle = '#f4f5f7';
    ctx.fillRect(0, 0, size, size);
    // Classic angular gold-asiimov stripes
    ctx.fillStyle = '#111622';
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.lineTo(95, 0);
    ctx.lineTo(40, 120);
    ctx.lineTo(0, 120);
    ctx.closePath();
    ctx.fill();

    ctx.fillStyle = '#F5B700';
    ctx.beginPath();
    ctx.moveTo(100, 0);
    ctx.lineTo(175, 0);
    ctx.lineTo(95, 190);
    ctx.lineTo(20, 190);
    ctx.closePath();
    ctx.fill();

    ctx.fillStyle = '#111622';
    ctx.beginPath();
    ctx.moveTo(178, 130);
    ctx.lineTo(256, 80);
    ctx.lineTo(256, 256);
    ctx.lineTo(118, 256);
    ctx.closePath();
    ctx.fill();

    ctx.fillStyle = '#F5B700';
    ctx.fillRect(0, 208, 256, 16);
    ctx.fillStyle = '#111622';
    ctx.fillRect(0, 228, 256, 6);
  }

  const tex = finalizeTexture(c, 1, 1, true);
  skinTexCache.set(skinId, tex);
  return tex;
}

export function createSandstoneTexture(repeatX = 1, repeatY = 1, variant: 'wall' | 'ground' = 'wall'): THREE.CanvasTexture {
  const size = 256;
  const c = document.createElement('canvas');
  c.width = size;
  c.height = size;
  const ctx = c.getContext('2d')!;

  if (variant === 'ground') {
    ctx.fillStyle = '#d4b483';
    ctx.fillRect(0, 0, size, size);
    // Warm tile seams
    ctx.strokeStyle = 'rgba(130, 96, 56, 0.25)';
    ctx.lineWidth = 2;
    for (let i = 0; i <= size; i += 64) {
      ctx.beginPath();
      ctx.moveTo(i, 0);
      ctx.lineTo(i, size);
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(0, i);
      ctx.lineTo(size, i);
      ctx.stroke();
    }
    for (let i = 0; i < 1400; i++) {
      ctx.fillStyle = i % 3 === 0 ? 'rgba(255,244,214,0.16)' : 'rgba(130,92,48,0.12)';
      ctx.fillRect(Math.random() * size, Math.random() * size, 2 + Math.random() * 2, 2);
    }
  } else {
    ctx.fillStyle = '#cbb08a';
    ctx.fillRect(0, 0, size, size);
    // Stucco horizontal band & subtle block lines
    ctx.fillStyle = '#b9976d';
    ctx.fillRect(0, size * 0.72, size, size * 0.28);
    ctx.fillStyle = '#e0c9a3';
    ctx.fillRect(0, size * 0.7, size, 6);
    ctx.strokeStyle = 'rgba(110,80,45,0.2)';
    ctx.lineWidth = 2;
    for (let y = 0; y < size; y += 48) {
      ctx.beginPath();
      ctx.moveTo(0, y);
      ctx.lineTo(size, y);
      ctx.stroke();
    }
    for (let i = 0; i < 900; i++) {
      ctx.fillStyle = i % 2 === 0 ? 'rgba(255,250,235,0.12)' : 'rgba(90,65,38,0.09)';
      ctx.fillRect(Math.random() * size, Math.random() * size, 3, 2);
    }
  }
  return finalizeTexture(c, repeatX, repeatY, true);
}

export function createWoodCrateTexture(): THREE.CanvasTexture {
  const size = 256;
  const c = document.createElement('canvas');
  c.width = size;
  c.height = size;
  const ctx = c.getContext('2d')!;

  ctx.fillStyle = '#8b5e34';
  ctx.fillRect(0, 0, size, size);

  // Horizontal planks
  ctx.strokeStyle = '#5a3a1e';
  ctx.lineWidth = 3;
  for (let y = 0; y <= size; y += 42) {
    ctx.fillStyle = y % 84 === 0 ? 'rgba(255,220,175,0.06)' : 'rgba(0,0,0,0.08)';
    ctx.fillRect(0, y, size, 42);
    ctx.beginPath();
    ctx.moveTo(0, y);
    ctx.lineTo(size, y);
    ctx.stroke();
  }
  // Frame & diagonal brace
  ctx.strokeStyle = '#523419';
  ctx.lineWidth = 20;
  ctx.strokeRect(10, 10, size - 20, size - 20);
  ctx.beginPath();
  ctx.moveTo(20, 20);
  ctx.lineTo(size - 20, size - 20);
  ctx.stroke();

  return finalizeTexture(c, 1, 1, true);
}

export function createContactShadowTexture(): THREE.CanvasTexture {
  const size = 128;
  const c = document.createElement('canvas');
  c.width = size;
  c.height = size;
  const ctx = c.getContext('2d')!;
  const grad = ctx.createRadialGradient(size / 2, size / 2, 6, size / 2, size / 2, size / 2);
  grad.addColorStop(0, 'rgba(0,0,0,0.55)');
  grad.addColorStop(0.55, 'rgba(0,0,0,0.22)');
  grad.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, size, size);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

export function createMuzzleFlashTexture(): THREE.CanvasTexture {
  const size = 128;
  const c = document.createElement('canvas');
  c.width = size;
  c.height = size;
  const ctx = c.getContext('2d')!;
  ctx.clearRect(0, 0, size, size);
  const grad = ctx.createRadialGradient(size / 2, size / 2, 2, size / 2, size / 2, size / 2);
  grad.addColorStop(0, 'rgba(255, 250, 210, 1)');
  grad.addColorStop(0.3, 'rgba(255, 195, 65, 0.9)');
  grad.addColorStop(0.7, 'rgba(245, 120, 10, 0.3)');
  grad.addColorStop(1, 'rgba(245, 120, 10, 0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, size, size);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

export function createBombDoorTexture(): THREE.CanvasTexture {
  const size = 256;
  const c = document.createElement('canvas');
  c.width = size;
  c.height = size;
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = '#735032';
  ctx.fillRect(0, 0, size, size);
  ctx.strokeStyle = '#3f2918';
  ctx.lineWidth = 6;
  ctx.strokeRect(6, 6, size - 12, size - 12);
  for (let x = 32; x < size; x += 32) {
    ctx.beginPath();
    ctx.moveTo(x, 0);
    ctx.lineTo(x, size);
    ctx.strokeStyle = 'rgba(40,22,10,0.45)';
    ctx.lineWidth = 2;
    ctx.stroke();
  }
  // Metal cross strap
  ctx.fillStyle = '#475569';
  ctx.fillRect(0, 48, size, 12);
  ctx.fillRect(0, size - 60, size, 12);
  return finalizeTexture(c, 1, 1, true);
}

export function createWallSignTexture(label: string, accentHex = '#f5b700'): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 96;
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = '#121722';
  ctx.fillRect(0, 0, 256, 96);
  ctx.strokeStyle = accentHex;
  ctx.lineWidth = 6;
  ctx.strokeRect(4, 4, 248, 88);
  ctx.fillStyle = accentHex;
  ctx.font = 'bold 42px sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(label, 128, 50);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

export function createConcreteTexture(
  repeatX = 1,
  repeatY = 1,
  tone: 'floor' | 'wall' | 'asphalt' = 'floor'
): THREE.CanvasTexture {
  const size = 256;
  const c = document.createElement('canvas');
  c.width = size;
  c.height = size;
  const ctx = c.getContext('2d')!;

  const base = tone === 'asphalt' ? '#666b72' : tone === 'wall' ? '#95999e' : '#a8a69e';
  const line = tone === 'asphalt' ? '#585d64' : tone === 'wall' ? '#7a7e84' : '#8f8d85';
  ctx.fillStyle = base;
  ctx.fillRect(0, 0, size, size);

  // Subtle solid concrete slab variation (no cracks or holes)
  for (let i = 0; i < 420; i++) {
    const x = Math.random() * size;
    const y = Math.random() * size;
    const r = 1 + Math.random() * 2.5;
    ctx.fillStyle = i % 2 === 0 ? 'rgba(255,255,255,0.04)' : 'rgba(20,24,30,0.045)';
    ctx.fillRect(x, y, r, r);
  }

  // Clean expansion joint seams
  ctx.strokeStyle = line;
  ctx.lineWidth = 2;
  ctx.strokeRect(1, 1, size - 2, size - 2);
  if (tone === 'floor') {
    ctx.beginPath();
    ctx.moveTo(size / 2, 0);
    ctx.lineTo(size / 2, size);
    ctx.moveTo(0, size / 2);
    ctx.lineTo(size, size / 2);
    ctx.stroke();
  } else if (tone === 'wall') {
    for (let y = 64; y < size; y += 64) {
      ctx.beginPath();
      ctx.moveTo(0, y);
      ctx.lineTo(size, y);
      ctx.stroke();
    }
  }

  return finalizeTexture(c, repeatX, repeatY, true);
}

export function createHazardStripeTexture(repeatX = 4, repeatY = 1): THREE.CanvasTexture {
  const size = 128;
  const c = document.createElement('canvas');
  c.width = size;
  c.height = size;
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = '#eab308';
  ctx.fillRect(0, 0, size, size);
  ctx.fillStyle = '#1f2937';
  for (let i = -size; i < size * 2; i += 32) {
    ctx.beginPath();
    ctx.moveTo(i, 0);
    ctx.lineTo(i + 16, 0);
    ctx.lineTo(i + 16 - size, size);
    ctx.lineTo(i - size, size);
    ctx.closePath();
    ctx.fill();
  }
  return finalizeTexture(c, repeatX, repeatY, true);
}

export function createSlateGridTexture(repeatX = 16, repeatY = 12): THREE.CanvasTexture {
  const size = 256;
  const c = document.createElement('canvas');
  c.width = size;
  c.height = size;
  const ctx = c.getContext('2d')!;

  ctx.fillStyle = '#333b46';
  ctx.fillRect(0, 0, size, size);

  ctx.strokeStyle = 'rgba(148, 163, 184, 0.14)';
  ctx.lineWidth = 2;
  for (let i = 0; i <= size; i += 64) {
    ctx.beginPath();
    ctx.moveTo(i, 0);
    ctx.lineTo(i, size);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(0, i);
    ctx.lineTo(size, i);
    ctx.stroke();
  }

  // Blueprint tick marks at primary grid intersections
  ctx.strokeStyle = 'rgba(203, 213, 225, 0.28)';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(size / 2 - 8, size / 2);
  ctx.lineTo(size / 2 + 8, size / 2);
  ctx.moveTo(size / 2, size / 2 - 8);
  ctx.lineTo(size / 2, size / 2 + 8);
  ctx.stroke();

  return finalizeTexture(c, repeatX, repeatY, true);
}

export function createFractureSiteDecalTexture(label: 'A' | 'B'): THREE.CanvasTexture {
  const size = 256;
  const c = document.createElement('canvas');
  c.width = size;
  c.height = size;
  const ctx = c.getContext('2d')!;
  ctx.clearRect(0, 0, size, size);

  ctx.fillStyle = 'rgba(245, 183, 0, 0.10)';
  ctx.fillRect(14, 14, size - 28, size - 28);

  ctx.strokeStyle = '#f5b700';
  ctx.lineWidth = 8;
  ctx.setLineDash([18, 12]);
  ctx.strokeRect(14, 14, size - 28, size - 28);
  ctx.setLineDash([]);

  ctx.fillStyle = '#fde047';
  ctx.font = '800 112px sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(label, size / 2, size / 2 - 16);

  ctx.fillStyle = '#fef08a';
  ctx.font = '700 32px sans-serif';
  ctx.fillText(`SITE ${label}`, size / 2, size / 2 + 56);

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = _maxAniso;
  return tex;
}

export function createDustGroundTexture(
  repeatX = 1,
  repeatY = 1,
  variant: 'sand' | 'limestone' | 'slate' = 'sand'
): THREE.CanvasTexture {
  const size = 256;
  const c = document.createElement('canvas');
  c.width = size;
  c.height = size;
  const ctx = c.getContext('2d')!;

  const base = variant === 'slate' ? '#7a8796' : variant === 'limestone' ? '#b8a582' : '#c3a170';
  const patchA = variant === 'slate' ? 'rgba(205,218,232,0.09)' : variant === 'limestone' ? 'rgba(240,226,196,0.12)' : 'rgba(232,202,152,0.14)';
  const patchB = variant === 'slate' ? 'rgba(42,52,66,0.12)' : variant === 'limestone' ? 'rgba(105,88,62,0.12)' : 'rgba(128,90,48,0.14)';
  const seam = variant === 'slate' ? 'rgba(42,54,68,0.28)' : variant === 'limestone' ? 'rgba(92,76,54,0.24)' : 'rgba(112,78,42,0.18)';

  ctx.fillStyle = base;
  ctx.fillRect(0, 0, size, size);

  // Soft drifted sand / weathered stone blotches (organic, no harsh grid)
  for (let i = 0; i < 48; i++) {
    const rx = ((i * 73) % size);
    const ry = ((i * 137) % size);
    const rad = 18 + (i % 5) * 11;
    const g = ctx.createRadialGradient(rx, ry, 2, rx, ry, rad);
    g.addColorStop(0, i % 2 === 0 ? patchA : patchB);
    g.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = g;
    ctx.fillRect(rx - rad, ry - rad, rad * 2, rad * 2);
  }

  // Subtle flagstone/paving joints for limestone & CT slate, faint sand ripples for desert
  ctx.strokeStyle = seam;
  ctx.lineWidth = variant === 'sand' ? 1 : 2;
  if (variant === 'sand') {
    for (let y = 16; y < size; y += 32) {
      ctx.beginPath();
      ctx.moveTo(0, y);
      ctx.bezierCurveTo(size * 0.33, y + 6, size * 0.66, y - 6, size, y);
      ctx.stroke();
    }
  } else {
    for (let y = 0; y < size; y += 64) {
      ctx.beginPath();
      ctx.moveTo(0, y);
      ctx.lineTo(size, y);
      ctx.stroke();
      const offset = (y / 64) % 2 === 0 ? 0 : 32;
      for (let x = offset; x < size; x += 64) {
        ctx.beginPath();
        ctx.moveTo(x, y);
        ctx.lineTo(x, y + 64);
        ctx.stroke();
      }
    }
  }

  // Fine mineral grain
  for (let i = 0; i < 1200; i++) {
    const x = ((i * 97 + (i % 7) * 31) % size);
    const y = ((i * 53 + (i % 11) * 19) % size);
    ctx.fillStyle = i % 3 === 0 ? 'rgba(255,250,235,0.1)' : 'rgba(65,48,30,0.08)';
    ctx.fillRect(x, y, 2, 2);
  }

  return finalizeTexture(c, repeatX, repeatY, true);
}

export function createDustWallTexture(
  repeatX = 1,
  repeatY = 1,
  variant: 'adobe' | 'cream' | 'ochre' = 'adobe'
): THREE.CanvasTexture {
  const size = 256;
  const c = document.createElement('canvas');
  c.width = size;
  c.height = size;
  const ctx = c.getContext('2d')!;

  const main = variant === 'cream' ? '#d2be98' : variant === 'ochre' ? '#b89162' : '#c7a77b';
  const lower = variant === 'cream' ? '#b59d76' : variant === 'ochre' ? '#9c754b' : '#ad8a5f';
  const mold = variant === 'cream' ? '#e0d0b0' : '#d8c29a';

  // Vertical stucco plaster gradient (subtle cornice weathering -> sunlit stucco -> weathered lower course)
  const grad = ctx.createLinearGradient(0, 0, 0, size);
  grad.addColorStop(0, lower);
  grad.addColorStop(0.06, main);
  grad.addColorStop(0.68, main);
  grad.addColorStop(0.7, mold);
  grad.addColorStop(0.73, lower);
  grad.addColorStop(1, lower);
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, size, size);

  // Subtle sun-bleached plaster variation
  for (let i = 0; i < 36; i++) {
    const rx = (i * 89) % size;
    const ry = (i * 61) % size;
    const rad = 16 + (i % 4) * 10;
    const g = ctx.createRadialGradient(rx, ry, 2, rx, ry, rad);
    g.addColorStop(0, i % 2 === 0 ? 'rgba(255,248,230,0.1)' : 'rgba(110,80,48,0.08)');
    g.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = g;
    ctx.fillRect(rx - rad, ry - rad, rad * 2, rad * 2);
  }

  // Dressed lower sandstone blocks (only lower 28% like real Dust II facades)
  ctx.strokeStyle = 'rgba(98, 72, 42, 0.22)';
  ctx.lineWidth = 2;
  for (let y = Math.floor(size * 0.74); y < size; y += 34) {
    ctx.beginPath();
    ctx.moveTo(0, y);
    ctx.lineTo(size, y);
    ctx.stroke();
    const off = (Math.floor(y / 34) % 2) * 32;
    for (let x = off; x < size; x += 64) {
      ctx.beginPath();
      ctx.moveTo(x, y);
      ctx.lineTo(x, y + 34);
      ctx.stroke();
    }
  }

  // Fine stucco speckles
  for (let i = 0; i < 900; i++) {
    const x = (i * 67 + (i % 5) * 23) % size;
    const y = (i * 41 + (i % 13) * 17) % size;
    ctx.fillStyle = i % 2 === 0 ? 'rgba(255,250,238,0.09)' : 'rgba(88,62,36,0.07)';
    ctx.fillRect(x, y, 2, 2);
  }

  return finalizeTexture(c, repeatX, repeatY, true);
}

export function createDustDoorTexture(): THREE.CanvasTexture {
  const size = 256;
  const c = document.createElement('canvas');
  c.width = size;
  c.height = size;
  const ctx = c.getContext('2d')!;

  ctx.fillStyle = '#6f4c2e';
  ctx.fillRect(0, 0, size, size);

  // Vertical weathered timber planks
  for (let x = 0; x < size; x += 32) {
    ctx.fillStyle = (x / 32) % 2 === 0 ? 'rgba(255,220,175,0.06)' : 'rgba(25,14,6,0.12)';
    ctx.fillRect(x, 0, 32, size);
    ctx.strokeStyle = 'rgba(35,20,8,0.55)';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(x, 0);
    ctx.lineTo(x, size);
    ctx.stroke();
  }

  // Outer heavy frame
  ctx.strokeStyle = '#3f2814';
  ctx.lineWidth = 14;
  ctx.strokeRect(7, 7, size - 14, size - 14);

  // Forged steel cross bands & rivets
  ctx.fillStyle = '#334155';
  for (const sy of [42, size - 56]) {
    ctx.fillRect(0, sy, size, 14);
    ctx.fillStyle = '#64748b';
    for (let rx = 20; rx < size; rx += 44) {
      ctx.fillRect(rx, sy + 4, 6, 6);
    }
    ctx.fillStyle = '#334155';
  }
  // Subtle weathered brass/iron ring latch
  ctx.strokeStyle = '#b4945e';
  ctx.lineWidth = 4;
  ctx.beginPath();
  ctx.arc(size * 0.78, size * 0.52, 8, 0, Math.PI * 2);
  ctx.stroke();

  return finalizeTexture(c, 1, 1, true);
}

export function createDustXBoxTexture(): THREE.CanvasTexture {
  const size = 256;
  const c = document.createElement('canvas');
  c.width = size;
  c.height = size;
  const ctx = c.getContext('2d')!;

  ctx.fillStyle = '#9a7144';
  ctx.fillRect(0, 0, size, size);

  // Horizontal planks
  for (let y = 0; y < size; y += 42) {
    ctx.fillStyle = (y / 42) % 2 === 0 ? 'rgba(255,232,190,0.06)' : 'rgba(0,0,0,0.08)';
    ctx.fillRect(0, y, size, 42);
    ctx.strokeStyle = '#5a3c20';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(0, y);
    ctx.lineTo(size, y);
    ctx.stroke();
  }

  // Heavy outer brace
  ctx.strokeStyle = '#4e3319';
  ctx.lineWidth = 22;
  ctx.strokeRect(11, 11, size - 22, size - 22);

  // Iconic bold X-brace + subtle stencil mark
  ctx.strokeStyle = '#4e3319';
  ctx.lineWidth = 18;
  ctx.beginPath();
  ctx.moveTo(24, 24);
  ctx.lineTo(size - 24, size - 24);
  ctx.moveTo(size - 24, 24);
  ctx.lineTo(24, size - 24);
  ctx.stroke();

  ctx.fillStyle = '#f5b700';
  ctx.font = '800 54px sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText('X', size / 2, size / 2);

  return finalizeTexture(c, 1, 1, true);
}

export function createDustWindowTexture(): THREE.CanvasTexture {
  const size = 128;
  const c = document.createElement('canvas');
  c.width = size;
  c.height = size;
  const ctx = c.getContext('2d')!;

  // Cream stone frame
  ctx.fillStyle = '#dfd1b6';
  ctx.fillRect(0, 0, size, size);

  // Dark arched interior shutter opening
  ctx.fillStyle = '#232830';
  ctx.beginPath();
  ctx.arc(size / 2, 46, 36, Math.PI, 0);
  ctx.lineTo(size / 2 + 36, size - 14);
  ctx.lineTo(size / 2 - 36, size - 14);
  ctx.closePath();
  ctx.fill();

  // Warm weathered wooden louver slats inside
  ctx.fillStyle = '#5a3d28';
  for (let y = 32; y < size - 18; y += 12) {
    ctx.fillRect(size / 2 - 30, y, 60, 5);
  }
  ctx.fillStyle = '#735036';
  ctx.fillRect(size / 2 - 3, 22, 6, size - 36);

  // Stone bottom sill
  ctx.fillStyle = '#a48d6d';
  ctx.fillRect(10, size - 16, size - 20, 12);

  return finalizeTexture(c, 1, 1, true);
}

export function createAwningStripeTexture(primary = '#b4533c', secondary = '#e8d8bc'): THREE.CanvasTexture {
  const size = 128;
  const c = document.createElement('canvas');
  c.width = size;
  c.height = size;
  const ctx = c.getContext('2d')!;
  for (let x = 0; x < size; x += 32) {
    ctx.fillStyle = (x / 32) % 2 === 0 ? primary : secondary;
    ctx.fillRect(x, 0, 32, size);
  }
  return finalizeTexture(c, 1, 1, true);
}

const bumpTexCache = new Map<string, THREE.CanvasTexture>();

/**
 * Generates and caches a linear-space (NoColorSpace) grayscale bump/relief texture
 * for PBR MeshStandardMaterial micro-detail on Android & desktop without external assets.
 */
export function createSurfaceBumpTexture(
  variant: 'sand' | 'stone' | 'stucco' | 'concrete' | 'wood',
  repeatX = 1,
  repeatY = 1
): THREE.CanvasTexture {
  const key = `${variant}_${repeatX}_${repeatY}`;
  const cached = bumpTexCache.get(key);
  if (cached) return cached;

  const size = 128;
  const c = document.createElement('canvas');
  c.width = size;
  c.height = size;
  const ctx = c.getContext('2d')!;

  ctx.fillStyle = '#808080';
  ctx.fillRect(0, 0, size, size);

  if (variant === 'sand') {
    for (let y = 0; y < size; y += 16) {
      const grad = ctx.createLinearGradient(0, y, 0, y + 16);
      grad.addColorStop(0, '#6c6c6c');
      grad.addColorStop(0.5, '#9d9d9d');
      grad.addColorStop(1, '#6c6c6c');
      ctx.fillStyle = grad;
      ctx.fillRect(0, y, size, 16);
    }
    for (let i = 0; i < 420; i++) {
      const x = (i * 53 + (i % 7) * 19) % size;
      const y = (i * 29 + (i % 11) * 13) % size;
      ctx.fillStyle = i % 2 === 0 ? 'rgba(255,255,255,0.16)' : 'rgba(0,0,0,0.16)';
      ctx.fillRect(x, y, 2, 2);
    }
  } else if (variant === 'stone') {
    ctx.strokeStyle = '#383838';
    ctx.lineWidth = 3;
    for (let y = 0; y < size; y += 32) {
      ctx.beginPath();
      ctx.moveTo(0, y);
      ctx.lineTo(size, y);
      ctx.stroke();
      const off = (y / 32) % 2 === 0 ? 0 : 16;
      for (let x = off; x < size; x += 32) {
        ctx.beginPath();
        ctx.moveTo(x, y);
        ctx.lineTo(x, y + 32);
        ctx.stroke();
      }
    }
    for (let i = 0; i < 360; i++) {
      const x = (i * 41) % size;
      const y = (i * 67) % size;
      ctx.fillStyle = i % 2 === 0 ? 'rgba(255,255,255,0.14)' : 'rgba(0,0,0,0.14)';
      ctx.fillRect(x, y, 2, 2);
    }
  } else if (variant === 'wood') {
    for (let y = 0; y < size; y += 21) {
      ctx.fillStyle = y % 42 === 0 ? '#929292' : '#7a7a7a';
      ctx.fillRect(0, y, size, 19);
      ctx.fillStyle = '#3b3b3b';
      ctx.fillRect(0, y + 19, size, 2);
    }
    ctx.strokeStyle = '#404040';
    ctx.lineWidth = 9;
    ctx.strokeRect(4, 4, size - 8, size - 8);
  } else if (variant === 'stucco') {
    for (let i = 0; i < 650; i++) {
      const x = (i * 73 + (i % 5) * 17) % size;
      const y = (i * 37 + (i % 9) * 13) % size;
      const v = i % 2 === 0 ? 156 : 104;
      ctx.fillStyle = `rgba(${v},${v},${v},0.32)`;
      ctx.fillRect(x, y, 3, 2);
    }
    ctx.fillStyle = '#5a5a5a';
    ctx.fillRect(0, Math.floor(size * 0.72), size, 3);
  } else {
    // concrete slab micro-pitting + seams
    ctx.strokeStyle = '#484848';
    ctx.lineWidth = 2;
    ctx.strokeRect(1, 1, size - 2, size - 2);
    ctx.beginPath();
    ctx.moveTo(size / 2, 0);
    ctx.lineTo(size / 2, size);
    ctx.moveTo(0, size / 2);
    ctx.lineTo(size, size / 2);
    ctx.stroke();
    for (let i = 0; i < 420; i++) {
      const x = (i * 59) % size;
      const y = (i * 83) % size;
      ctx.fillStyle = i % 2 === 0 ? 'rgba(255,255,255,0.12)' : 'rgba(0,0,0,0.14)';
      ctx.fillRect(x, y, 2, 2);
    }
  }

  const tex = finalizeTexture(c, repeatX, repeatY, false);
  bumpTexCache.set(key, tex);
  return tex;
}
