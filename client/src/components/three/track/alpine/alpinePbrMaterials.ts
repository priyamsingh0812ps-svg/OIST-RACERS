import * as THREE from 'three';

export interface PbrTextureBundle {
  map: THREE.CanvasTexture;
  normalMap: THREE.CanvasTexture;
  roughnessMap: THREE.CanvasTexture;
  aoMap: THREE.CanvasTexture;
  emissiveMap?: THREE.CanvasTexture;
}

export interface AlpinePbrTextureSet {
  road: PbrTextureBundle;
  terrain: PbrTextureBundle;
  rock: PbrTextureBundle;
  tunnel: PbrTextureBundle;
  concrete: PbrTextureBundle;
  timber: PbrTextureBundle;
  waterNormal: THREE.CanvasTexture;
  dispose: () => void;
}

function hash2d(x: number, y: number, seed: number): number {
  const n = Math.sin(x * 127.1 + y * 311.7 + seed * 74.7) * 43758.5453;
  return n - Math.floor(n);
}

function valueNoise(x: number, y: number, seed: number): number {
  const ix = Math.floor(x);
  const iy = Math.floor(y);
  const fx = x - ix;
  const fy = y - iy;
  const ux = fx * fx * (3 - 2 * fx);
  const uy = fy * fy * (3 - 2 * fy);
  const a = hash2d(ix, iy, seed);
  const b = hash2d(ix + 1, iy, seed);
  const c = hash2d(ix, iy + 1, seed);
  const d = hash2d(ix + 1, iy + 1, seed);
  return a + (b - a) * ux + (c - a) * uy + (a - b - c + d) * ux * uy;
}

function fbm(x: number, y: number, octaves: number, seed: number): number {
  let sum = 0;
  let amp = 0.5;
  let freq = 1;
  for (let i = 0; i < octaves; i++) {
    sum += amp * valueNoise(x * freq, y * freq, seed + i * 19);
    freq *= 2;
    amp *= 0.5;
  }
  return sum;
}

function makeTextureFromCanvas(
  canvas: HTMLCanvasElement,
  isColor: boolean,
  anisotropy: number,
  repeatX = 1,
  repeatY = 1
): THREE.CanvasTexture {
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = isColor ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(repeatX, repeatY);
  tex.anisotropy = anisotropy;
  tex.needsUpdate = true;
  return tex;
}

/**
 * Generates a tileable tangent-space normal map from a scalar heightfield using
 * periodic Sobel finite differences so seams never appear across repeating tiles.
 */
function buildNormalFromHeight(
  height: Float32Array,
  size: number,
  strength: number,
  anisotropy: number,
  repeatX = 1,
  repeatY = 1
): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    const img = ctx.createImageData(size, size);
    const data = img.data;
    const at = (x: number, y: number) => height[((y + size) % size) * size + ((x + size) % size)];
    for (let y = 0; y < size; y++) {
      for (let x = 0; x < size; x++) {
        const tl = at(x - 1, y - 1);
        const l = at(x - 1, y);
        const bl = at(x - 1, y + 1);
        const t = at(x, y - 1);
        const b = at(x, y + 1);
        const tr = at(x + 1, y - 1);
        const r = at(x + 1, y);
        const br = at(x + 1, y + 1);
        const dx = (tr + 2 * r + br - (tl + 2 * l + bl)) * strength;
        const dy = (bl + 2 * b + br - (tl + 2 * t + tr)) * strength;
        const nz = 1;
        const invLen = 1 / Math.sqrt(dx * dx + dy * dy + nz * nz);
        const idx = (y * size + x) * 4;
        data[idx] = Math.round((-dx * invLen * 0.5 + 0.5) * 255);
        data[idx + 1] = Math.round((-dy * invLen * 0.5 + 0.5) * 255);
        data[idx + 2] = Math.round((nz * invLen * 0.5 + 0.5) * 255);
        data[idx + 3] = 255;
      }
    }
    ctx.putImageData(img, 0, 0);
  }
  return makeTextureFromCanvas(canvas, false, anisotropy, repeatX, repeatY);
}

function buildGrayscaleTexture(
  values: Float32Array,
  size: number,
  anisotropy: number,
  repeatX = 1,
  repeatY = 1
): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    const img = ctx.createImageData(size, size);
    const data = img.data;
    for (let i = 0; i < values.length; i++) {
      const v = Math.max(0, Math.min(255, Math.round(values[i] * 255)));
      const idx = i * 4;
      data[idx] = v;
      data[idx + 1] = v;
      data[idx + 2] = v;
      data[idx + 3] = 255;
    }
    ctx.putImageData(img, 0, 0);
  }
  return makeTextureFromCanvas(canvas, false, anisotropy, repeatX, repeatY);
}

function createRoadBundle(size: number, anisotropy: number): PbrTextureBundle {
  const height = new Float32Array(size * size);
  const rough = new Float32Array(size * size);
  const ao = new Float32Array(size * size);

  const albedoCanvas = document.createElement('canvas');
  albedoCanvas.width = size;
  albedoCanvas.height = size;
  const ctx = albedoCanvas.getContext('2d');

  if (ctx) {
    const img = ctx.createImageData(size, size);
    const data = img.data;
    for (let y = 0; y < size; y++) {
      const v = y / size;
      for (let x = 0; x < size; x++) {
        const u = x / size;
        // Multi-scale asphalt aggregate + subtle patch variation + longitudinal tire polish
        const fineGrain = hash2d(x, y, 11) * 0.55 + fbm(u * 32, v * 32, 3, 23) * 0.45;
        const patch = fbm(u * 4, v * 6, 3, 47);
        const crackNoise = Math.abs(fbm(u * 8, v * 12, 3, 91) - 0.5);
        const crack = crackNoise < 0.012 ? 1 - crackNoise / 0.012 : 0;

        // Dual lane tire-wear grooves around u=0.28 and u=0.72
        const leftLaneDist = Math.min(Math.abs(u - 0.23), Math.abs(u - 0.36));
        const rightLaneDist = Math.min(Math.abs(u - 0.64), Math.abs(u - 0.77));
        const tireWear = Math.exp(-Math.min(leftLaneDist, rightLaneDist) * 34);
        const shoulderWear = Math.max(0, 1 - Math.min(u, 1 - u) * 14);

        const h = fineGrain * 0.75 + patch * 0.25 - crack * 0.55;
        const idx = y * size + x;
        height[idx] = h;
        rough[idx] = THREE.MathUtils.clamp(
          0.74 + fineGrain * 0.16 - tireWear * 0.18 + shoulderWear * 0.12 + crack * 0.15,
          0.42,
          0.98
        );
        ao[idx] = THREE.MathUtils.clamp(
          0.94 - shoulderWear * 0.26 - crack * 0.42 - (1 - fineGrain) * 0.08,
          0.35,
          1.0
        );

        let base = 58 + fineGrain * 18 + (patch - 0.5) * 14 - tireWear * 10 - crack * 26;
        base += shoulderWear * 10;
        const p = idx * 4;
        data[p] = Math.max(18, Math.min(240, Math.round(base * 0.98)));
        data[p + 1] = Math.max(18, Math.min(240, Math.round(base * 1.01)));
        data[p + 2] = Math.max(18, Math.min(240, Math.round(base * 1.05)));
        data[p + 3] = 255;
      }
    }
    ctx.putImageData(img, 0, 0);

    // Crisp weathered edge lines and dashed alpine centerline
    const edgeW = Math.max(2, Math.round(size * 0.011));
    const edgeOffset = Math.round(size * 0.025);
    ctx.fillStyle = 'rgba(232, 234, 224, 0.88)';
    ctx.fillRect(edgeOffset, 0, edgeW, size);
    ctx.fillRect(size - edgeOffset - edgeW, 0, edgeW, size);

    const centerW = Math.max(2, Math.round(size * 0.011));
    const centerX = Math.round(size * 0.5 - centerW * 0.5);
    ctx.fillStyle = 'rgba(236, 206, 118, 0.82)';
    const dashStep = Math.round(size * 0.16);
    const dashLen = Math.round(size * 0.085);
    for (let dy = Math.round(size * 0.02); dy < size; dy += dashStep) {
      ctx.fillRect(centerX, dy, centerW, dashLen);
    }
  }

  return {
    map: makeTextureFromCanvas(albedoCanvas, true, anisotropy),
    normalMap: buildNormalFromHeight(height, size, 2.2, anisotropy),
    roughnessMap: buildGrayscaleTexture(rough, size, anisotropy),
    aoMap: buildGrayscaleTexture(ao, size, anisotropy),
  };
}

function createTerrainBundle(size: number, anisotropy: number): PbrTextureBundle {
  const height = new Float32Array(size * size);
  const rough = new Float32Array(size * size);
  const ao = new Float32Array(size * size);

  const albedoCanvas = document.createElement('canvas');
  albedoCanvas.width = size;
  albedoCanvas.height = size;
  const ctx = albedoCanvas.getContext('2d');

  if (ctx) {
    const img = ctx.createImageData(size, size);
    const data = img.data;
    for (let y = 0; y < size; y++) {
      const v = y / size;
      for (let x = 0; x < size; x++) {
        const u = x / size;
        const macro = fbm(u * 6, v * 6, 4, 13);
        const micro = fbm(u * 26, v * 26, 3, 59);
        const pebble = hash2d(x, y, 71);
        const h = macro * 0.65 + micro * 0.25 + pebble * 0.1;

        const idx = y * size + x;
        height[idx] = h;
        rough[idx] = THREE.MathUtils.clamp(0.84 + micro * 0.14 - macro * 0.06, 0.72, 1.0);
        ao[idx] = THREE.MathUtils.clamp(0.68 + h * 0.34, 0.45, 1.0);

        const moss = THREE.MathUtils.smoothstep(macro, 0.35, 0.75);
        const r = 104 + moss * 14 + (micro - 0.5) * 32 + (pebble - 0.5) * 14;
        const g = 122 + moss * 26 + (micro - 0.5) * 30 + (pebble - 0.5) * 12;
        const b = 88 + moss * 4 + (micro - 0.5) * 20;
        const p = idx * 4;
        data[p] = Math.max(20, Math.min(245, Math.round(r)));
        data[p + 1] = Math.max(20, Math.min(245, Math.round(g)));
        data[p + 2] = Math.max(20, Math.min(245, Math.round(b)));
        data[p + 3] = 255;
      }
    }
    ctx.putImageData(img, 0, 0);
  }

  return {
    map: makeTextureFromCanvas(albedoCanvas, true, anisotropy),
    normalMap: buildNormalFromHeight(height, size, 2.8, anisotropy),
    roughnessMap: buildGrayscaleTexture(rough, size, anisotropy),
    aoMap: buildGrayscaleTexture(ao, size, anisotropy),
  };
}

function createRockBundle(size: number, anisotropy: number): PbrTextureBundle {
  const height = new Float32Array(size * size);
  const rough = new Float32Array(size * size);
  const ao = new Float32Array(size * size);

  const albedoCanvas = document.createElement('canvas');
  albedoCanvas.width = size;
  albedoCanvas.height = size;
  const ctx = albedoCanvas.getContext('2d');

  if (ctx) {
    const img = ctx.createImageData(size, size);
    const data = img.data;
    for (let y = 0; y < size; y++) {
      const v = y / size;
      for (let x = 0; x < size; x++) {
        const u = x / size;
        // Layered alpine granite & slate strata
        const strata = fbm(u * 4, v * 16, 4, 103);
        const fracture = Math.abs(fbm(u * 12, v * 12, 3, 211) - 0.5) * 2;
        const grain = hash2d(x, y, 307);
        const h = strata * 0.6 + fracture * 0.3 + grain * 0.1;

        const idx = y * size + x;
        height[idx] = h;
        rough[idx] = THREE.MathUtils.clamp(0.76 + (1 - fracture) * 0.18 + grain * 0.06, 0.65, 0.99);
        ao[idx] = THREE.MathUtils.clamp(0.45 + fracture * 0.35 + strata * 0.25, 0.35, 1.0);

        const lum = 136 + (strata - 0.5) * 58 + (fracture - 0.5) * 34 + (grain - 0.5) * 16;
        const p = idx * 4;
        data[p] = Math.max(35, Math.min(240, Math.round(lum * 1.01)));
        data[p + 1] = Math.max(35, Math.min(240, Math.round(lum * 1.0)));
        data[p + 2] = Math.max(35, Math.min(240, Math.round(lum * 0.96)));
        data[p + 3] = 255;
      }
    }
    ctx.putImageData(img, 0, 0);
  }

  return {
    map: makeTextureFromCanvas(albedoCanvas, true, anisotropy, 2, 2),
    normalMap: buildNormalFromHeight(height, size, 3.6, anisotropy, 2, 2),
    roughnessMap: buildGrayscaleTexture(rough, size, anisotropy, 2, 2),
    aoMap: buildGrayscaleTexture(ao, size, anisotropy, 2, 2),
  };
}

function createTunnelBundle(size: number, anisotropy: number): PbrTextureBundle {
  const height = new Float32Array(size * size);
  const rough = new Float32Array(size * size);
  const ao = new Float32Array(size * size);

  const albedoCanvas = document.createElement('canvas');
  albedoCanvas.width = size;
  albedoCanvas.height = size;
  const ctx = albedoCanvas.getContext('2d');

  const emissiveCanvas = document.createElement('canvas');
  emissiveCanvas.width = size;
  emissiveCanvas.height = size;
  const ectx = emissiveCanvas.getContext('2d');

  if (ctx && ectx) {
    const img = ctx.createImageData(size, size);
    const data = img.data;
    const rows = 8;
    const cols = 6;
    for (let y = 0; y < size; y++) {
      const v = y / size;
      const row = Math.floor(v * rows);
      const fy = (v * rows) % 1;
      for (let x = 0; x < size; x++) {
        const u = x / size;
        const offset = (row % 2) * 0.5;
        const fx = (u * cols + offset) % 1;
        const mortar = fx < 0.06 || fx > 0.94 || fy < 0.08 || fy > 0.92 ? 1 : 0;
        const stone = fbm(u * 14, v * 14, 3, 401);
        const h = mortar ? 0.15 : 0.65 + stone * 0.35;

        const idx = y * size + x;
        height[idx] = h;
        rough[idx] = mortar ? 0.95 : 0.78 + stone * 0.16;
        ao[idx] = mortar ? 0.42 : 0.72 + stone * 0.28;

        const base = mortar ? 58 : 96 + (stone - 0.5) * 32;
        const p = idx * 4;
        data[p] = Math.round(base * 0.98);
        data[p + 1] = Math.round(base * 1.0);
        data[p + 2] = Math.round(base * 0.97);
        data[p + 3] = 255;
      }
    }
    ctx.putImageData(img, 0, 0);

    // Warm alpine tunnel arch lighting strips at crown (u ~ 0.5) & side guide markers
    ectx.fillStyle = '#000000';
    ectx.fillRect(0, 0, size, size);
    ectx.fillStyle = '#ffb866';
    const crownX = Math.round(size * 0.485);
    const crownW = Math.max(3, Math.round(size * 0.03));
    for (let y = Math.round(size * 0.08); y < size; y += Math.round(size * 0.33)) {
      ectx.fillRect(crownX, y, crownW, Math.round(size * 0.14));
    }
    ectx.fillStyle = '#ff9234';
    const markerW = Math.max(2, Math.round(size * 0.015));
    for (let y = Math.round(size * 0.1); y < size; y += Math.round(size * 0.25)) {
      ectx.fillRect(Math.round(size * 0.1), y, markerW, Math.round(size * 0.05));
      ectx.fillRect(Math.round(size * 0.885), y, markerW, Math.round(size * 0.05));
    }
  }

  return {
    map: makeTextureFromCanvas(albedoCanvas, true, anisotropy, 2, 6),
    normalMap: buildNormalFromHeight(height, size, 3.0, anisotropy, 2, 6),
    roughnessMap: buildGrayscaleTexture(rough, size, anisotropy, 2, 6),
    aoMap: buildGrayscaleTexture(ao, size, anisotropy, 2, 6),
    emissiveMap: makeTextureFromCanvas(emissiveCanvas, true, anisotropy, 2, 6),
  };
}

function createConcreteBundle(size: number, anisotropy: number): PbrTextureBundle {
  const height = new Float32Array(size * size);
  const rough = new Float32Array(size * size);
  const ao = new Float32Array(size * size);

  const albedoCanvas = document.createElement('canvas');
  albedoCanvas.width = size;
  albedoCanvas.height = size;
  const ctx = albedoCanvas.getContext('2d');
  if (ctx) {
    const img = ctx.createImageData(size, size);
    const data = img.data;
    for (let y = 0; y < size; y++) {
      const v = y / size;
      for (let x = 0; x < size; x++) {
        const u = x / size;
        const n = fbm(u * 10, v * 10, 3, 503);
        const grit = hash2d(x, y, 509);
        const seam = Math.abs((v * 4) % 1 - 0.5) > 0.47 ? 1 : 0;
        const idx = y * size + x;
        height[idx] = n * 0.75 + grit * 0.25 - seam * 0.35;
        rough[idx] = 0.72 + grit * 0.2;
        ao[idx] = seam ? 0.55 : 0.8 + n * 0.2;
        const c = Math.round(134 + (n - 0.5) * 28 - seam * 22);
        const p = idx * 4;
        data[p] = c;
        data[p + 1] = c;
        data[p + 2] = Math.round(c * 0.96);
        data[p + 3] = 255;
      }
    }
    ctx.putImageData(img, 0, 0);
  }

  return {
    map: makeTextureFromCanvas(albedoCanvas, true, anisotropy, 2, 2),
    normalMap: buildNormalFromHeight(height, size, 2.1, anisotropy, 2, 2),
    roughnessMap: buildGrayscaleTexture(rough, size, anisotropy, 2, 2),
    aoMap: buildGrayscaleTexture(ao, size, anisotropy, 2, 2),
  };
}

function createTimberBundle(size: number, anisotropy: number): PbrTextureBundle {
  const height = new Float32Array(size * size);
  const rough = new Float32Array(size * size);
  const ao = new Float32Array(size * size);

  const albedoCanvas = document.createElement('canvas');
  albedoCanvas.width = size;
  albedoCanvas.height = size;
  const ctx = albedoCanvas.getContext('2d');
  if (ctx) {
    const img = ctx.createImageData(size, size);
    const data = img.data;
    for (let y = 0; y < size; y++) {
      const v = y / size;
      for (let x = 0; x < size; x++) {
        const u = x / size;
        const ring = Math.sin(u * 42 + fbm(u * 4, v * 8, 3, 601) * 5) * 0.5 + 0.5;
        const idx = y * size + x;
        height[idx] = ring;
        rough[idx] = 0.78 + (1 - ring) * 0.16;
        ao[idx] = 0.7 + ring * 0.3;
        const p = idx * 4;
        data[p] = Math.round(115 + ring * 34);
        data[p + 1] = Math.round(89 + ring * 26);
        data[p + 2] = Math.round(62 + ring * 18);
        data[p + 3] = 255;
      }
    }
    ctx.putImageData(img, 0, 0);
  }

  return {
    map: makeTextureFromCanvas(albedoCanvas, true, anisotropy),
    normalMap: buildNormalFromHeight(height, size, 2.0, anisotropy),
    roughnessMap: buildGrayscaleTexture(rough, size, anisotropy),
    aoMap: buildGrayscaleTexture(ao, size, anisotropy),
  };
}

function createWaterNormalTexture(size: number, anisotropy: number): THREE.CanvasTexture {
  const height = new Float32Array(size * size);
  for (let y = 0; y < size; y++) {
    const v = y / size;
    for (let x = 0; x < size; x++) {
      const u = x / size;
      const w1 = Math.sin(u * Math.PI * 6 + v * Math.PI * 4) * 0.35;
      const w2 = Math.cos(u * Math.PI * 10 - v * Math.PI * 8) * 0.25;
      const ripple = fbm(u * 14, v * 14, 3, 709) * 0.4;
      height[y * size + x] = 0.5 + (w1 + w2) * 0.3 + ripple;
    }
  }
  return buildNormalFromHeight(height, size, 2.4, anisotropy, 3, 3);
}

export function createAlpinePbrTextureSet(textureSize: number, anisotropy: number): AlpinePbrTextureSet {
  const size = Math.max(128, Math.min(512, textureSize));
  const road = createRoadBundle(size, anisotropy);
  const terrain = createTerrainBundle(size, anisotropy);
  const rock = createRockBundle(Math.min(256, size), anisotropy);
  const tunnel = createTunnelBundle(Math.min(256, size), anisotropy);
  const concrete = createConcreteBundle(Math.min(256, size), anisotropy);
  const timber = createTimberBundle(Math.min(256, size), anisotropy);
  const waterNormal = createWaterNormalTexture(Math.min(256, size), anisotropy);

  const disposeBundle = (b: PbrTextureBundle) => {
    b.map.dispose();
    b.normalMap.dispose();
    b.roughnessMap.dispose();
    b.aoMap.dispose();
    b.emissiveMap?.dispose();
  };

  return {
    road,
    terrain,
    rock,
    tunnel,
    concrete,
    timber,
    waterNormal,
    dispose: () => {
      disposeBundle(road);
      disposeBundle(terrain);
      disposeBundle(rock);
      disposeBundle(tunnel);
      disposeBundle(concrete);
      disposeBundle(timber);
      waterNormal.dispose();
    },
  };
}
