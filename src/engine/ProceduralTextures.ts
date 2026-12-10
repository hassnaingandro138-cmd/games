import * as THREE from 'three';

export interface ProceduralTexturePack {
  asphaltMap: THREE.CanvasTexture;
  asphaltNormalMap: THREE.DataTexture;
  asphaltRoughnessMap: THREE.CanvasTexture;
  dirtRoadMap: THREE.CanvasTexture;
  dirtRoadNormalMap: THREE.DataTexture;
  terrainDetailMap: THREE.CanvasTexture;
  terrainNormalMap: THREE.DataTexture;
  waterNormalsMap: THREE.DataTexture;
  rockNormalMap: THREE.DataTexture;
  barkMap: THREE.CanvasTexture;
  barkNormalMap: THREE.DataTexture;
  pineBranchMap: THREE.CanvasTexture;
  leafClusterMap: THREE.CanvasTexture;
  palmFrondMap: THREE.CanvasTexture;
  grassClumpMap: THREE.CanvasTexture;
  carFlakeNormalMap: THREE.DataTexture;
  buildingFacadeMap: THREE.CanvasTexture;
  buildingEmissiveMap: THREE.CanvasTexture;
  buildingNormalMap: THREE.DataTexture;
  limestoneFacadeMap: THREE.CanvasTexture;
  plazaTileMap: THREE.CanvasTexture;
  digitalBillboardMap: THREE.CanvasTexture;
  shopSignMap: THREE.CanvasTexture;
  gasStationSignMap: THREE.CanvasTexture;
  parkingConcreteMap: THREE.CanvasTexture;
  contactShadowMap: THREE.CanvasTexture;
  particleSoftMap: THREE.CanvasTexture;
  checkeredBannerMap: THREE.CanvasTexture;
  festivalBannerMap: THREE.CanvasTexture;
  horizonPlateMap: THREE.CanvasTexture;
  chevronArrowMap: THREE.CanvasTexture;
  balloonStripesMap: THREE.CanvasTexture;
  anamorphicFlareMap: THREE.CanvasTexture;
  dispose: () => void;
}

function makeCanvas(w: number, h: number): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d')!;
  return [canvas, ctx];
}

function hash2D(x: number, y: number): number {
  const n = Math.sin(x * 127.1 + y * 311.7) * 43758.5453123;
  return n - Math.floor(n);
}

// Tileable periodic value noise
function periodicNoise(u: number, v: number, period: number, seed = 0): number {
  const x = u * period;
  const y = v * period;
  const x0 = Math.floor(x) % period;
  const y0 = Math.floor(y) % period;
  const x1 = (x0 + 1) % period;
  const y1 = (y0 + 1) % period;
  const fx = x - Math.floor(x);
  const fy = y - Math.floor(y);
  const ux = fx * fx * (3 - 2 * fx);
  const uy = fy * fy * (3 - 2 * fy);

  const a = hash2D(x0 + seed, y0 + seed);
  const b = hash2D(x1 + seed, y0 + seed);
  const c = hash2D(x0 + seed, y1 + seed);
  const d = hash2D(x1 + seed, y1 + seed);
  return a + (b - a) * ux + (c - a) * uy + (a - b - c + d) * ux * uy;
}

function heightFieldToNormalTexture(
  heights: Float32Array,
  size: number,
  strength: number,
  anisotropy: number,
): THREE.DataTexture {
  const data = new Uint8Array(size * size * 4);
  for (let y = 0; y < size; y++) {
    const ym = (y - 1 + size) % size;
    const yp = (y + 1) % size;
    for (let x = 0; x < size; x++) {
      const xm = (x - 1 + size) % size;
      const xp = (x + 1) % size;
      const hL = heights[y * size + xm];
      const hR = heights[y * size + xp];
      const hD = heights[ym * size + x];
      const hU = heights[yp * size + x];
      const dx = (hL - hR) * strength;
      const dy = (hD - hU) * strength;
      const dz = 1.0;
      const invLen = 1.0 / Math.hypot(dx, dy, dz);
      const idx = (y * size + x) * 4;
      data[idx] = Math.round((dx * invLen * 0.5 + 0.5) * 255);
      data[idx + 1] = Math.round((dy * invLen * 0.5 + 0.5) * 255);
      data[idx + 2] = Math.round((dz * invLen * 0.5 + 0.5) * 255);
      data[idx + 3] = 255;
    }
  }
  const tex = new THREE.DataTexture(data, size, size, THREE.RGBAFormat);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.anisotropy = anisotropy;
  tex.magFilter = THREE.LinearFilter;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.generateMipmaps = true;
  tex.needsUpdate = true;
  return tex;
}

export function createProceduralTextures(maxAnisotropy: number): ProceduralTexturePack {
  const aniso = Math.min(8, Math.max(1, maxAnisotropy));

  // 1. Realistic Asphalt Road Texture (Albeit dark weathered mineral aggregate, cracks, tire tracks & worn lane markings)
  const [asphaltCanvas, aCtx] = makeCanvas(512, 512);
  aCtx.fillStyle = '#252a32';
  aCtx.fillRect(0, 0, 512, 512);

  // Subtle longitudinal asphalt paving seam & aggregate shading
  for (let x = 0; x < 512; x += 64) {
    aCtx.fillStyle = 'rgba(12, 16, 22, 0.14)';
    aCtx.fillRect(x, 0, 3, 512);
  }
  // Multi-scale mineral aggregate grain
  for (let i = 0; i < 24000; i++) {
    const px = (Math.abs(Math.sin(i * 12.9898) * 43758.5453) % 1) * 512;
    const py = (Math.abs(Math.cos(i * 78.233) * 19341.231) % 1) * 512;
    const shade = 26 + (i % 34);
    const warmShift = i % 7 === 0 ? 4 : 0;
    aCtx.fillStyle = `rgb(${shade + warmShift},${shade + 2},${shade + 5})`;
    aCtx.fillRect(px, py, i % 4 === 0 ? 2 : 1.5, i % 4 === 0 ? 2 : 1.5);
  }
  // Realistic asphalt tar repair lines & hair cracks
  aCtx.strokeStyle = 'rgba(10, 12, 16, 0.55)';
  aCtx.lineWidth = 1.6;
  for (let c = 0; c < 14; c++) {
    let cx = (c * 97) % 512;
    let cy = (c * 143) % 512;
    aCtx.beginPath();
    aCtx.moveTo(cx, cy);
    for (let s = 0; s < 8; s++) {
      cx += Math.sin(c * 3.1 + s * 1.9) * 18;
      cy += Math.cos(c * 2.7 + s * 1.4) * 24;
      aCtx.lineTo(cx, cy);
    }
    aCtx.stroke();
  }
  // Worn rubber tire tracks in travel lanes
  for (const laneX of [68, 186, 282, 392]) {
    const trk = aCtx.createLinearGradient(laneX, 0, laneX + 58, 0);
    trk.addColorStop(0, 'rgba(12, 15, 20, 0)');
    trk.addColorStop(0.5, 'rgba(12, 15, 20, 0.34)');
    trk.addColorStop(1, 'rgba(12, 15, 20, 0)');
    aCtx.fillStyle = trk;
    aCtx.fillRect(laneX, 0, 58, 512);
  }
  // Asphalt border wear & subtle edge dust
  const edgeL = aCtx.createLinearGradient(0, 0, 22, 0);
  edgeL.addColorStop(0, 'rgba(68, 64, 56, 0.45)');
  edgeL.addColorStop(1, 'rgba(68, 64, 56, 0)');
  aCtx.fillStyle = edgeL;
  aCtx.fillRect(0, 0, 22, 512);

  // Crisp left white shoulder line & double/solid yellow highway right edge
  aCtx.fillStyle = 'rgba(241, 245, 249, 0.88)';
  aCtx.fillRect(20, 0, 9, 512);
  aCtx.fillStyle = 'rgba(234, 179, 8, 0.92)';
  aCtx.fillRect(474, 0, 12, 512);

  // Dashed lane dividers with subtle stone-chip speckle wear
  aCtx.fillStyle = 'rgba(248, 250, 252, 0.84)';
  for (let y = 18; y < 512; y += 128) {
    aCtx.fillRect(168, y, 7, 70);
    aCtx.fillRect(344, y, 7, 70);
  }
  // Micro-speckle wear over painted stripes so they blend naturally
  for (let i = 0; i < 650; i++) {
    const sx = i % 2 === 0 ? 168 + (i % 7) : 344 + (i % 7);
    const sy = (i * 41) % 512;
    aCtx.fillStyle = 'rgba(35, 40, 48, 0.48)';
    aCtx.fillRect(sx, sy, 2, 2);
  }

  const asphaltMap = new THREE.CanvasTexture(asphaltCanvas);
  asphaltMap.colorSpace = THREE.SRGBColorSpace;
  asphaltMap.wrapS = THREE.RepeatWrapping;
  asphaltMap.wrapT = THREE.RepeatWrapping;
  asphaltMap.anisotropy = aniso;

  // 1b. Asphalt Tangent-Space Normal Map (256x256 tileable aggregate + micro cracks)
  const aspNSize = 256;
  const aspHeights = new Float32Array(aspNSize * aspNSize);
  for (let y = 0; y < aspNSize; y++) {
    for (let x = 0; x < aspNSize; x++) {
      const u = x / aspNSize;
      const v = y / aspNSize;
      const macro = periodicNoise(u, v, 8, 1.3) * 0.4;
      const pebble = periodicNoise(u, v, 48, 7.7) * 0.45;
      const micro = hash2D(x * 1.7, y * 1.3) * 0.25;
      aspHeights[y * aspNSize + x] = macro + pebble + micro;
    }
  }
  const asphaltNormalMap = heightFieldToNormalTexture(aspHeights, aspNSize, 1.8, aniso);

  // 1c. Asphalt Roughness & Puddle Map (Dark = mirror-glossy wet puddle, mid = damp tarmac, bright = dry stone shoulder)
  const [roughCanvas, rCtx] = makeCanvas(512, 512);
  rCtx.fillStyle = '#8b8b8b'; // Natural weathered dry/damp stone tarmac
  rCtx.fillRect(0, 0, 512, 512);
  for (const laneX of [64, 182, 278, 386]) {
    const wetGrad = rCtx.createLinearGradient(laneX, 0, laneX + 68, 0);
    wetGrad.addColorStop(0, '#888888');
    wetGrad.addColorStop(0.5, '#1c1c1c');
    wetGrad.addColorStop(1, '#888888');
    rCtx.fillStyle = wetGrad;
    rCtx.fillRect(laneX, 0, 68, 512);
  }
  for (let i = 0; i < 220; i++) {
    const px = (Math.abs(Math.sin(i * 51.3) * 8192.1) % 430) + 40;
    const py = Math.abs(Math.cos(i * 19.7) * 4096.3) % 512;
    const rad = 14 + (i % 34);
    const pGrad = rCtx.createRadialGradient(px, py, 2, px, py, rad);
    pGrad.addColorStop(0, 'rgba(12,12,12,0.92)');
    pGrad.addColorStop(0.7, 'rgba(28,28,28,0.55)');
    pGrad.addColorStop(1, 'rgba(130,130,130,0)');
    rCtx.fillStyle = pGrad;
    rCtx.beginPath();
    rCtx.arc(px, py, rad, 0, Math.PI * 2);
    rCtx.fill();
  }
  const asphaltRoughnessMap = new THREE.CanvasTexture(roughCanvas);
  asphaltRoughnessMap.wrapS = THREE.RepeatWrapping;
  asphaltRoughnessMap.wrapT = THREE.RepeatWrapping;
  asphaltRoughnessMap.anisotropy = aniso;

  // 2. Dirt / Gravel Road Set
  const [dirtCanvas, dCtx] = makeCanvas(512, 512);
  dCtx.fillStyle = '#75583d';
  dCtx.fillRect(0, 0, 512, 512);
  for (let i = 0; i < 18000; i++) {
    const px = Math.abs(Math.sin(i * 45.164) * 94123.1) % 512;
    const py = Math.abs(Math.cos(i * 19.713) * 31942.7) % 512;
    const v = (i % 42) - 21;
    dCtx.fillStyle = `rgb(${118 + v},${88 + v},${60 + Math.floor(v * 0.7)})`;
    dCtx.fillRect(px, py, (i % 3) + 1.5, (i % 3) + 1.5);
  }
  dCtx.fillStyle = 'rgba(62, 42, 26, 0.38)';
  dCtx.fillRect(108, 0, 66, 512);
  dCtx.fillRect(338, 0, 66, 512);
  const dirtRoadMap = new THREE.CanvasTexture(dirtCanvas);
  dirtRoadMap.colorSpace = THREE.SRGBColorSpace;
  dirtRoadMap.wrapS = THREE.RepeatWrapping;
  dirtRoadMap.wrapT = THREE.RepeatWrapping;
  dirtRoadMap.anisotropy = aniso;

  const dirtHeights = new Float32Array(256 * 256);
  for (let y = 0; y < 256; y++) {
    for (let x = 0; x < 256; x++) {
      const u = x / 256;
      const v = y / 256;
      const rut = -Math.exp(-Math.pow((u - 0.28) * 9, 2)) - Math.exp(-Math.pow((u - 0.72) * 9, 2));
      dirtHeights[y * 256 + x] =
        rut * 0.45 + periodicNoise(u, v, 14, 3.1) * 0.45 + periodicNoise(u, v, 42, 9.4) * 0.25;
    }
  }
  const dirtRoadNormalMap = heightFieldToNormalTexture(dirtHeights, 256, 2.2, aniso);

  // 3. Terrain Surface Detail & Normal Map
  const [terrCanvas, tCtx] = makeCanvas(512, 512);
  tCtx.fillStyle = '#dcdcdc';
  tCtx.fillRect(0, 0, 512, 512);
  for (let i = 0; i < 22000; i++) {
    const px = Math.abs(Math.sin(i * 91.7) * 51823.4) % 512;
    const py = Math.abs(Math.cos(i * 37.3) * 84217.9) % 512;
    const shade = 186 + (i % 66);
    tCtx.fillStyle = `rgb(${shade},${shade},${shade - (i % 8)})`;
    tCtx.fillRect(px, py, 2.5, 2.5);
  }
  const terrainDetailMap = new THREE.CanvasTexture(terrCanvas);
  terrainDetailMap.colorSpace = THREE.SRGBColorSpace;
  terrainDetailMap.wrapS = THREE.RepeatWrapping;
  terrainDetailMap.wrapT = THREE.RepeatWrapping;
  terrainDetailMap.repeat.set(95, 95);
  terrainDetailMap.anisotropy = aniso;

  const terrHeights = new Float32Array(256 * 256);
  for (let y = 0; y < 256; y++) {
    for (let x = 0; x < 256; x++) {
      const u = x / 256;
      const v = y / 256;
      terrHeights[y * 256 + x] =
        periodicNoise(u, v, 6, 4.2) * 0.55 +
        periodicNoise(u, v, 18, 8.1) * 0.3 +
        periodicNoise(u, v, 44, 15.6) * 0.15;
    }
  }
  const terrainNormalMap = heightFieldToNormalTexture(terrHeights, 256, 2.4, aniso);
  terrainNormalMap.repeat.set(70, 70);

  // 4. Seamless Ocean Water Ripples Normal Map (256x256 periodic multi-wave field)
  const wSize = 256;
  const waterHeights = new Float32Array(wSize * wSize);
  for (let y = 0; y < wSize; y++) {
    for (let x = 0; x < wSize; x++) {
      const u = (x / wSize) * Math.PI * 2;
      const v = (y / wSize) * Math.PI * 2;
      const h =
        Math.sin(u * 2 + v * 1) * 0.4 +
        Math.cos(u * 3 - v * 2) * 0.28 +
        Math.sin(u * 5 + v * 4 + 1.2) * 0.18 +
        Math.cos(u * 8 - v * 7 + 0.5) * 0.1 +
        Math.sin(u * 13 + v * 11) * 0.05;
      waterHeights[y * wSize + x] = h;
    }
  }
  const waterNormalsMap = heightFieldToNormalTexture(waterHeights, wSize, 1.45, aniso);

  // 5. Stratified Natural Rock Normal Map (256x256)
  const rockHeights = new Float32Array(256 * 256);
  for (let y = 0; y < 256; y++) {
    for (let x = 0; x < 256; x++) {
      const u = x / 256;
      const v = y / 256;
      const strata = Math.sin(v * Math.PI * 10 + periodicNoise(u, v, 6, 1.1) * 3.5) * 0.4;
      const crack = Math.abs(periodicNoise(u, v, 12, 5.2) - 0.5) * 0.9;
      rockHeights[y * 256 + x] = strata + crack + periodicNoise(u, v, 32, 9.7) * 0.25;
    }
  }
  const rockNormalMap = heightFieldToNormalTexture(rockHeights, 256, 3.2, aniso);

  // 6. Furrowed Tree Bark Albedo + Normal Map
  const [barkCanvas, bkCtx] = makeCanvas(256, 256);
  bkCtx.fillStyle = '#4a3525';
  bkCtx.fillRect(0, 0, 256, 256);
  for (let x = 0; x < 256; x += 4) {
    const shade = Math.floor(Math.sin(x * 0.4) * 14);
    bkCtx.fillStyle = `rgb(${68 + shade},${48 + shade},${34 + shade})`;
    bkCtx.fillRect(x, 0, 3, 256);
  }
  for (let i = 0; i < 4500; i++) {
    const px = (i * 73) % 256;
    const py = (i * 37) % 256;
    const dark = i % 3 === 0;
    bkCtx.fillStyle = dark ? 'rgba(28, 18, 12, 0.45)' : 'rgba(110, 84, 64, 0.28)';
    bkCtx.fillRect(px, py, 2, 10 + (i % 14));
  }
  const barkMap = new THREE.CanvasTexture(barkCanvas);
  barkMap.colorSpace = THREE.SRGBColorSpace;
  barkMap.wrapS = THREE.RepeatWrapping;
  barkMap.wrapT = THREE.RepeatWrapping;
  barkMap.anisotropy = aniso;

  const barkHeights = new Float32Array(128 * 128);
  for (let y = 0; y < 128; y++) {
    for (let x = 0; x < 128; x++) {
      const u = x / 128;
      const v = y / 128;
      barkHeights[y * 128 + x] =
        Math.sin(u * Math.PI * 18 + periodicNoise(u, v, 4, 2.0) * 2.2) * 0.55 +
        periodicNoise(u, v, 16, 6.2) * 0.35;
    }
  }
  const barkNormalMap = heightFieldToNormalTexture(barkHeights, 128, 2.4, aniso);

  // 7. Botanical Alpha-Cutout Foliage Cards
  // 7a. Pine / Fir Needle Cluster Branch Card
  const [pineCanvas, pLeafCtx] = makeCanvas(256, 256);
  pLeafCtx.clearRect(0, 0, 256, 256);
  pLeafCtx.strokeStyle = '#3b281c';
  pLeafCtx.lineWidth = 5;
  pLeafCtx.beginPath();
  pLeafCtx.moveTo(128, 248);
  pLeafCtx.quadraticCurveTo(124, 140, 128, 26);
  pLeafCtx.stroke();
  for (let b = 0; b < 90; b++) {
    const t = b / 90;
    const y = 232 - t * 202;
    const spread = (1 - t * 0.65) * 95;
    const side = b % 2 === 0 ? 1 : -1;
    pLeafCtx.strokeStyle =
      b % 5 === 0 ? '#4d7c41' : b % 3 === 0 ? '#2f572e' : '#214023';
    pLeafCtx.lineWidth = 3.2;
    pLeafCtx.beginPath();
    pLeafCtx.moveTo(128, y);
    pLeafCtx.quadraticCurveTo(
      128 + side * spread * 0.5,
      y - 10,
      128 + side * spread,
      y - 22,
    );
    pLeafCtx.stroke();
    // Sub-needles
    for (let k = 1; k <= 5; k++) {
      const kt = k / 5;
      const nx = 128 + side * spread * kt;
      const ny = y - 20 * kt;
      pLeafCtx.lineWidth = 2;
      pLeafCtx.beginPath();
      pLeafCtx.moveTo(nx, ny);
      pLeafCtx.lineTo(nx + side * 14, ny - 14);
      pLeafCtx.stroke();
    }
  }
  const pineBranchMap = new THREE.CanvasTexture(pineCanvas);
  pineBranchMap.colorSpace = THREE.SRGBColorSpace;
  pineBranchMap.anisotropy = aniso;

  // 7b. Broadleaf Oak / Olive Foliage Cluster Card
  const [leafCanvas, lCtx] = makeCanvas(256, 256);
  lCtx.clearRect(0, 0, 256, 256);
  lCtx.strokeStyle = '#473020';
  lCtx.lineWidth = 3;
  lCtx.beginPath();
  lCtx.moveTo(128, 244);
  lCtx.lineTo(128, 52);
  lCtx.stroke();
  const leafPalette = ['#2f5e2c', '#3d7334', '#4e873e', '#264a24', '#639445'];
  for (let i = 0; i < 140; i++) {
    const ang = (i * 2.39996);
    const rad = Math.sqrt(i / 140) * 102;
    const lx = 128 + Math.cos(ang) * rad;
    const ly = 126 + Math.sin(ang) * rad * 0.92;
    lCtx.save();
    lCtx.translate(lx, ly);
    lCtx.rotate(ang + (i % 5) * 0.3);
    lCtx.fillStyle = leafPalette[i % leafPalette.length];
    lCtx.beginPath();
    lCtx.ellipse(0, 0, 14 + (i % 6), 8 + (i % 4), 0, 0, Math.PI * 2);
    lCtx.fill();
    lCtx.restore();
  }
  const leafClusterMap = new THREE.CanvasTexture(leafCanvas);
  leafClusterMap.colorSpace = THREE.SRGBColorSpace;
  leafClusterMap.anisotropy = aniso;

  // 7c. Pinnate Tropical Palm Frond Alpha Card
  const [palmCanvas, pfCtx] = makeCanvas(256, 256);
  pfCtx.clearRect(0, 0, 256, 256);
  // Central stem (bottom -> top)
  const stemGrad = pfCtx.createLinearGradient(128, 256, 128, 8);
  stemGrad.addColorStop(0, '#5a7830');
  stemGrad.addColorStop(1, '#7ea83e');
  pfCtx.strokeStyle = stemGrad;
  pfCtx.lineWidth = 5;
  pfCtx.beginPath();
  pfCtx.moveTo(128, 256);
  pfCtx.lineTo(128, 10);
  pfCtx.stroke();
  // Pinnate leaflets fanning outward
  for (let y = 242; y >= 16; y -= 7) {
    const t = 1 - y / 256;
    const span = Math.sin(Math.pow(t, 0.72) * Math.PI) * 116;
    if (span < 6) continue;
    for (const side of [-1, 1]) {
      pfCtx.fillStyle = y % 14 === 0 ? '#4d8734' : '#3a6e29';
      pfCtx.beginPath();
      pfCtx.moveTo(128, y);
      pfCtx.quadraticCurveTo(
        128 + side * span * 0.55,
        y - 16,
        128 + side * span,
        y - 3,
      );
      pfCtx.quadraticCurveTo(
        128 + side * span * 0.45,
        y - 6,
        128,
        y + 3,
      );
      pfCtx.closePath();
      pfCtx.fill();
    }
  }
  const palmFrondMap = new THREE.CanvasTexture(palmCanvas);
  palmFrondMap.colorSpace = THREE.SRGBColorSpace;
  palmFrondMap.anisotropy = aniso;

  // 7d. Meadow Grass Blade Clump & Wildflowers Alpha Card
  const [grassCanvas, grCtx] = makeCanvas(256, 256);
  grCtx.clearRect(0, 0, 256, 256);
  for (let b = 0; b < 46; b++) {
    const bx = 28 + (b / 46) * 200;
    const h = 115 + ((b * 37) % 110);
    const lean = Math.sin(b * 1.9) * 32;
    const gGrad = grCtx.createLinearGradient(bx, 256, bx + lean, 256 - h);
    gGrad.addColorStop(0, '#2a4d22');
    gGrad.addColorStop(0.6, b % 4 === 0 ? '#658f38' : '#4a7a30');
    gGrad.addColorStop(1, b % 5 === 0 ? '#b7aa4e' : '#7ba644');
    grCtx.fillStyle = gGrad;
    grCtx.beginPath();
    grCtx.moveTo(bx - 5, 256);
    grCtx.quadraticCurveTo(bx + lean * 0.4, 256 - h * 0.55, bx + lean, 256 - h);
    grCtx.quadraticCurveTo(bx + lean * 0.4 + 4, 256 - h * 0.5, bx + 5, 256);
    grCtx.closePath();
    grCtx.fill();

    // Subtle meadow wildflower tips on occasional blades
    if (b % 9 === 0) {
      grCtx.fillStyle = b % 18 === 0 ? '#fef08a' : '#f8fafc';
      grCtx.beginPath();
      grCtx.arc(bx + lean, 256 - h, 4.5, 0, Math.PI * 2);
      grCtx.fill();
    }
  }
  const grassClumpMap = new THREE.CanvasTexture(grassCanvas);
  grassClumpMap.colorSpace = THREE.SRGBColorSpace;
  grassClumpMap.anisotropy = aniso;

  // 8. Automotive Metallic Paint Clearcoat Micro-Flake Normal Map (128x128)
  const flakeHeights = new Float32Array(128 * 128);
  for (let i = 0; i < 128 * 128; i++) {
    flakeHeights[i] = hash2D(i % 128, Math.floor(i / 128)) * 0.28;
  }
  const carFlakeNormalMap = heightFieldToNormalTexture(flakeHeights, 128, 0.35, aniso);
  carFlakeNormalMap.repeat.set(16, 16);

  // 9. Modern Architectural Curtain-Wall Glass & Mullion Facade + Emissive + Normal
  const [bldgCanvas, bCtx] = makeCanvas(512, 512);
  const [bldgEmCanvas, beCtx] = makeCanvas(512, 512);
  const bldgHeights = new Float32Array(256 * 256);

  bCtx.fillStyle = '#18202c';
  bCtx.fillRect(0, 0, 512, 512);
  beCtx.fillStyle = '#000000';
  beCtx.fillRect(0, 0, 512, 512);

  const cols = 16;
  const rows = 24;
  const cw = 512 / cols;
  const rh = 512 / rows;
  for (let r = 0; r < rows; r++) {
    // Concrete structural spandrel band every floor
    bCtx.fillStyle = '#2d3748';
    bCtx.fillRect(0, r * rh, 512, 4);
    for (let c = 0; c < cols; c++) {
      const seed = Math.abs(Math.sin(r * 31.7 + c * 17.3) * 43758.5) % 1;
      const lit = seed > 0.44;
      const warm = seed > 0.72;
      const winGrad = bCtx.createLinearGradient(c * cw, r * rh, c * cw, (r + 1) * rh);
      if (lit) {
        winGrad.addColorStop(0, '#5a7ea6');
        winGrad.addColorStop(1, '#375170');
      } else {
        winGrad.addColorStop(0, '#2a3a52');
        winGrad.addColorStop(1, '#1a2536');
      }
      bCtx.fillStyle = winGrad;
      bCtx.fillRect(c * cw + 3, r * rh + 4, cw - 6, rh - 6);
      if (lit) {
        beCtx.fillStyle = warm ? '#fbbf24' : '#93c5fd';
        beCtx.fillRect(c * cw + 4, r * rh + 5, cw - 8, rh - 8);
      }
    }
  }
  for (let y = 0; y < 256; y++) {
    const ry = (y / 256) * rows;
    const fracY = ry - Math.floor(ry);
    for (let x = 0; x < 256; x++) {
      const cx = (x / 256) * cols;
      const fracX = cx - Math.floor(cx);
      const isFrame = fracX < 0.12 || fracX > 0.88 || fracY < 0.2;
      bldgHeights[y * 256 + x] = isFrame ? 0.85 : 0.1;
    }
  }

  const buildingFacadeMap = new THREE.CanvasTexture(bldgCanvas);
  buildingFacadeMap.colorSpace = THREE.SRGBColorSpace;
  buildingFacadeMap.wrapS = THREE.RepeatWrapping;
  buildingFacadeMap.wrapT = THREE.RepeatWrapping;
  buildingFacadeMap.anisotropy = aniso;

  const buildingEmissiveMap = new THREE.CanvasTexture(bldgEmCanvas);
  buildingEmissiveMap.colorSpace = THREE.SRGBColorSpace;
  buildingEmissiveMap.wrapS = THREE.RepeatWrapping;
  buildingEmissiveMap.wrapT = THREE.RepeatWrapping;
  buildingEmissiveMap.anisotropy = aniso;

  const buildingNormalMap = heightFieldToNormalTexture(bldgHeights, 256, 1.5, aniso);

  // 10. Soft Radial Contact Shadow (100% transparent border, zero white background)
  const [csCanvas, csCtx] = makeCanvas(256, 256);
  csCtx.clearRect(0, 0, 256, 256);
  const csGrad = csCtx.createRadialGradient(128, 128, 18, 128, 128, 118);
  csGrad.addColorStop(0, 'rgba(0,0,0,0.90)');
  csGrad.addColorStop(0.48, 'rgba(0,0,0,0.52)');
  csGrad.addColorStop(0.82, 'rgba(0,0,0,0.12)');
  csGrad.addColorStop(1, 'rgba(0,0,0,0.0)');
  csCtx.fillStyle = csGrad;
  csCtx.fillRect(0, 0, 256, 256);
  const contactShadowMap = new THREE.CanvasTexture(csCanvas);

  // 11. Soft Particle Sprite
  const [pCanvas, pCtx] = makeCanvas(128, 128);
  const pGrad = pCtx.createRadialGradient(64, 64, 4, 64, 64, 62);
  pGrad.addColorStop(0, 'rgba(255,255,255,0.95)');
  pGrad.addColorStop(0.45, 'rgba(255,255,255,0.55)');
  pGrad.addColorStop(1, 'rgba(255,255,255,0.0)');
  pCtx.fillStyle = pGrad;
  pCtx.fillRect(0, 0, 128, 128);
  const particleSoftMap = new THREE.CanvasTexture(pCanvas);

  // 12. Festival Archway Checkered & Neon Banner
  const [chkCanvas, chkCtx] = makeCanvas(512, 128);
  const chkGrad = chkCtx.createLinearGradient(0, 0, 512, 0);
  chkGrad.addColorStop(0, '#4F46E5');
  chkGrad.addColorStop(0.5, '#EC4899');
  chkGrad.addColorStop(1, '#7C3AED');
  chkCtx.fillStyle = chkGrad;
  chkCtx.fillRect(0, 0, 512, 128);
  chkCtx.fillStyle = 'rgba(255,255,255,0.16)';
  for (let x = 0; x < 512; x += 32) {
    chkCtx.fillRect(x, 0, 14, 128);
  }
  chkCtx.fillStyle = '#FFFFFF';
  chkCtx.font = 'bold italic 46px sans-serif';
  chkCtx.textAlign = 'center';
  chkCtx.textBaseline = 'middle';
  chkCtx.fillText('EXTREME HORIZON', 256, 64);
  const checkeredBannerMap = new THREE.CanvasTexture(chkCanvas);
  checkeredBannerMap.colorSpace = THREE.SRGBColorSpace;
  checkeredBannerMap.anisotropy = aniso;

  // 13. RACING FESTIVAL Grandstand Banner
  const [festCanvas, fCtx] = makeCanvas(512, 256);
  const fGrad = fCtx.createLinearGradient(0, 0, 512, 256);
  fGrad.addColorStop(0, '#EC4899');
  fGrad.addColorStop(0.55, '#DB2777');
  fGrad.addColorStop(1, '#7C3AED');
  fCtx.fillStyle = fGrad;
  fCtx.fillRect(0, 0, 512, 256);
  fCtx.fillStyle = '#FACC15';
  fCtx.fillRect(0, 0, 512, 16);
  fCtx.fillRect(0, 240, 512, 16);
  fCtx.fillStyle = '#FFFFFF';
  fCtx.font = 'bold italic 74px sans-serif';
  fCtx.textAlign = 'center';
  fCtx.fillText('RACING', 256, 112);
  fCtx.font = 'bold italic 68px sans-serif';
  fCtx.fillText('FESTIVAL', 256, 195);
  const festivalBannerMap = new THREE.CanvasTexture(festCanvas);
  festivalBannerMap.colorSpace = THREE.SRGBColorSpace;
  festivalBannerMap.anisotropy = aniso;

  // 14. HORIZON Rear License Plate
  const [plateCanvas, plCtx] = makeCanvas(256, 96);
  plCtx.fillStyle = '#F8FAFC';
  plCtx.fillRect(0, 0, 256, 96);
  plCtx.strokeStyle = '#0F172A';
  plCtx.lineWidth = 6;
  plCtx.strokeRect(4, 4, 248, 88);
  plCtx.fillStyle = '#DC2626';
  plCtx.fillRect(8, 8, 240, 14);
  plCtx.fillStyle = '#0F172A';
  plCtx.font = 'bold 42px sans-serif';
  plCtx.textAlign = 'center';
  plCtx.textBaseline = 'middle';
  plCtx.fillText('HORIZON', 128, 56);
  const horizonPlateMap = new THREE.CanvasTexture(plateCanvas);
  horizonPlateMap.colorSpace = THREE.SRGBColorSpace;
  horizonPlateMap.anisotropy = aniso;

  // 15. Glowing Cyan Racing-Line Chevron Arrow
  const [chevCanvas, chCtx] = makeCanvas(128, 128);
  chCtx.clearRect(0, 0, 128, 128);
  chCtx.fillStyle = '#22D3EE';
  chCtx.beginPath();
  chCtx.moveTo(64, 18);
  chCtx.lineTo(116, 86);
  chCtx.lineTo(94, 108);
  chCtx.lineTo(64, 68);
  chCtx.lineTo(34, 108);
  chCtx.lineTo(12, 86);
  chCtx.closePath();
  chCtx.fill();
  const chevronArrowMap = new THREE.CanvasTexture(chevCanvas);
  chevronArrowMap.colorSpace = THREE.SRGBColorSpace;

  // 16. Colorful Hot Air Balloon Stripes
  const [balCanvas, balCtx] = makeCanvas(256, 256);
  const stripeColors = ['#EF4444', '#F8FAFC', '#F59E0B', '#EC4899', '#3B82F6', '#F8FAFC'];
  for (let i = 0; i < stripeColors.length; i++) {
    balCtx.fillStyle = stripeColors[i];
    balCtx.fillRect((i * 256) / stripeColors.length, 0, 256 / stripeColors.length + 1, 256);
  }
  const balloonStripesMap = new THREE.CanvasTexture(balCanvas);
  balloonStripesMap.colorSpace = THREE.SRGBColorSpace;

  // 17. Warm Travertine Limestone Luxury Hotel & Boutique Facade
  const [limeCanvas, lmCtx] = makeCanvas(512, 512);
  lmCtx.fillStyle = '#dfd3be';
  lmCtx.fillRect(0, 0, 512, 512);
  for (let i = 0; i < 6000; i++) {
    const lx = (i * 89) % 512;
    const ly = (i * 53) % 512;
    lmCtx.fillStyle = i % 2 === 0 ? 'rgba(255,250,240,0.22)' : 'rgba(166,148,118,0.2)';
    lmCtx.fillRect(lx, ly, 4, 2);
  }
  const lmCols = 8;
  const lmRows = 10;
  const lcw = 512 / lmCols;
  const lrh = 512 / lmRows;
  for (let r = 0; r < lmRows; r++) {
    lmCtx.fillStyle = '#c5b496';
    lmCtx.fillRect(0, r * lrh, 512, 5);
    for (let c = 0; c < lmCols; c++) {
      // Recessed warm bronze-tinted glass balcony windows
      lmCtx.fillStyle = '#332e2a';
      lmCtx.fillRect(c * lcw + 10, r * lrh + 10, lcw - 20, lrh - 16);
      const gl = lmCtx.createLinearGradient(0, r * lrh + 10, 0, (r + 1) * lrh - 6);
      gl.addColorStop(0, r > 7 ? '#f6d38b' : '#4a6178');
      gl.addColorStop(1, '#222b36');
      lmCtx.fillStyle = gl;
      lmCtx.fillRect(c * lcw + 13, r * lrh + 13, lcw - 26, lrh - 22);
    }
  }
  const limestoneFacadeMap = new THREE.CanvasTexture(limeCanvas);
  limestoneFacadeMap.colorSpace = THREE.SRGBColorSpace;
  limestoneFacadeMap.wrapS = THREE.RepeatWrapping;
  limestoneFacadeMap.wrapT = THREE.RepeatWrapping;
  limestoneFacadeMap.anisotropy = aniso;

  // 18. Travertine & Granite City Plaza Promenade Pavers
  const [plazaCanvas, pzCtx] = makeCanvas(512, 512);
  pzCtx.fillStyle = '#cfc5b4';
  pzCtx.fillRect(0, 0, 512, 512);
  const tile = 64;
  for (let y = 0; y < 512; y += tile) {
    for (let x = 0; x < 512; x += tile) {
      const alt = ((x / tile + y / tile) % 2) === 0;
      pzCtx.fillStyle = alt ? '#d6ccb9' : '#c2b69f';
      pzCtx.fillRect(x + 2, y + 2, tile - 4, tile - 4);
      pzCtx.strokeStyle = 'rgba(72, 66, 56, 0.35)';
      pzCtx.lineWidth = 2;
      pzCtx.strokeRect(x + 1, y + 1, tile - 2, tile - 2);
    }
  }
  const plazaTileMap = new THREE.CanvasTexture(plazaCanvas);
  plazaTileMap.colorSpace = THREE.SRGBColorSpace;
  plazaTileMap.wrapS = THREE.RepeatWrapping;
  plazaTileMap.wrapT = THREE.RepeatWrapping;
  plazaTileMap.anisotropy = aniso;

  // 19. Animated Digital Luxury Neon Billboard
  const [bbCanvas, bbCtx] = makeCanvas(512, 256);
  const bbGrad = bbCtx.createLinearGradient(0, 0, 512, 256);
  bbGrad.addColorStop(0, '#090d1a');
  bbGrad.addColorStop(0.5, '#1e1b4b');
  bbGrad.addColorStop(1, '#0f172a');
  bbCtx.fillStyle = bbGrad;
  bbCtx.fillRect(0, 0, 512, 256);
  bbCtx.fillStyle = '#f59e0b';
  bbCtx.fillRect(0, 0, 512, 10);
  bbCtx.fillRect(0, 246, 512, 10);
  bbCtx.fillStyle = '#22d3ee';
  bbCtx.fillRect(28, 34, 10, 188);
  bbCtx.fillStyle = '#ffffff';
  bbCtx.font = 'bold 54px sans-serif';
  bbCtx.textAlign = 'center';
  bbCtx.fillText('HORIZON MOTORS', 266, 104);
  bbCtx.fillStyle = '#fbbf24';
  bbCtx.font = 'bold 30px sans-serif';
  bbCtx.fillText('DOWNTOWN LUXURY BOULEVARD', 266, 162);
  bbCtx.fillStyle = '#38bdf8';
  bbCtx.font = 'bold 24px sans-serif';
  bbCtx.fillText('GALLERIA · VALET · HYPERCAR SHOWROOM', 266, 206);
  const digitalBillboardMap = new THREE.CanvasTexture(bbCanvas);
  digitalBillboardMap.colorSpace = THREE.SRGBColorSpace;
  digitalBillboardMap.wrapS = THREE.RepeatWrapping;
  digitalBillboardMap.wrapT = THREE.RepeatWrapping;
  digitalBillboardMap.anisotropy = aniso;

  // 20. Luxury Boutique & Cafe Illuminated Facade Sign
  const [shopCanvas, shCtx] = makeCanvas(512, 128);
  shCtx.fillStyle = '#141720';
  shCtx.fillRect(0, 0, 512, 128);
  shCtx.strokeStyle = '#d4af37';
  shCtx.lineWidth = 4;
  shCtx.strokeRect(6, 6, 500, 116);
  shCtx.fillStyle = '#f8e4a8';
  shCtx.font = 'bold 40px sans-serif';
  shCtx.textAlign = 'center';
  shCtx.textBaseline = 'middle';
  shCtx.fillText('AURELIA · BOUTIQUE & CAFE', 256, 64);
  const shopSignMap = new THREE.CanvasTexture(shopCanvas);
  shopSignMap.colorSpace = THREE.SRGBColorSpace;
  shopSignMap.anisotropy = aniso;

  // 21. Apex Fuel 24H Canopy Fascia
  const [gasCanvas, gCtx] = makeCanvas(512, 128);
  const gGrad = gCtx.createLinearGradient(0, 0, 512, 0);
  gGrad.addColorStop(0, '#0f172a');
  gGrad.addColorStop(0.5, '#0284c7');
  gGrad.addColorStop(1, '#0f172a');
  gCtx.fillStyle = gGrad;
  gCtx.fillRect(0, 0, 512, 128);
  gCtx.fillStyle = '#facc15';
  gCtx.fillRect(0, 108, 512, 12);
  gCtx.fillStyle = '#ffffff';
  gCtx.font = 'bold italic 52px sans-serif';
  gCtx.textAlign = 'center';
  gCtx.textBaseline = 'middle';
  gCtx.fillText('APEX FUEL  ·  24H', 256, 58);
  const gasStationSignMap = new THREE.CanvasTexture(gasCanvas);
  gasStationSignMap.colorSpace = THREE.SRGBColorSpace;
  gasStationSignMap.anisotropy = aniso;

  // 22. Multi-Story Parking Concrete & Yellow Bay Striping
  const [parkCanvas, pkCtx] = makeCanvas(512, 512);
  pkCtx.fillStyle = '#4b5563';
  pkCtx.fillRect(0, 0, 512, 512);
  for (let i = 0; i < 6000; i++) {
    const px = (i * 71) % 512;
    const py = (i * 113) % 512;
    pkCtx.fillStyle = i % 2 === 0 ? 'rgba(255,255,255,0.06)' : 'rgba(15,23,42,0.1)';
    pkCtx.fillRect(px, py, 3, 3);
  }
  pkCtx.fillStyle = '#eab308';
  for (let x = 32; x < 512; x += 96) {
    pkCtx.fillRect(x, 20, 8, 170);
    pkCtx.fillRect(x, 322, 8, 170);
  }
  pkCtx.fillStyle = 'rgba(248, 250, 252, 0.72)';
  pkCtx.fillRect(0, 252, 512, 8);
  const parkingConcreteMap = new THREE.CanvasTexture(parkCanvas);
  parkingConcreteMap.colorSpace = THREE.SRGBColorSpace;
  parkingConcreteMap.wrapS = THREE.RepeatWrapping;
  parkingConcreteMap.wrapT = THREE.RepeatWrapping;
  parkingConcreteMap.anisotropy = aniso;

  // 23. Anamorphic Warm-Amber Headlight Lens Flare Streak
  const [flareCanvas, flCtx] = makeCanvas(256, 64);
  flCtx.clearRect(0, 0, 256, 64);
  const hGrad = flCtx.createLinearGradient(0, 32, 256, 32);
  hGrad.addColorStop(0.0, 'rgba(255,155,40,0)');
  hGrad.addColorStop(0.28, 'rgba(255,175,65,0.22)');
  hGrad.addColorStop(0.46, 'rgba(255,220,145,0.85)');
  hGrad.addColorStop(0.5, 'rgba(255,248,225,1)');
  hGrad.addColorStop(0.54, 'rgba(255,220,145,0.85)');
  hGrad.addColorStop(0.72, 'rgba(255,175,65,0.22)');
  hGrad.addColorStop(1.0, 'rgba(255,155,40,0)');
  flCtx.fillStyle = hGrad;
  flCtx.fillRect(0, 26, 256, 12);

  const cGrad = flCtx.createRadialGradient(128, 32, 1, 128, 32, 32);
  cGrad.addColorStop(0.0, 'rgba(255,250,235,0.98)');
  cGrad.addColorStop(0.35, 'rgba(255,185,75,0.62)');
  cGrad.addColorStop(1.0, 'rgba(255,140,30,0)');
  flCtx.fillStyle = cGrad;
  flCtx.fillRect(92, 0, 72, 64);

  const anamorphicFlareMap = new THREE.CanvasTexture(flareCanvas);
  anamorphicFlareMap.colorSpace = THREE.SRGBColorSpace;

  return {
    asphaltMap,
    asphaltNormalMap,
    asphaltRoughnessMap,
    dirtRoadMap,
    dirtRoadNormalMap,
    terrainDetailMap,
    terrainNormalMap,
    waterNormalsMap,
    rockNormalMap,
    barkMap,
    barkNormalMap,
    pineBranchMap,
    leafClusterMap,
    palmFrondMap,
    grassClumpMap,
    carFlakeNormalMap,
    buildingFacadeMap,
    buildingEmissiveMap,
    buildingNormalMap,
    limestoneFacadeMap,
    plazaTileMap,
    digitalBillboardMap,
    shopSignMap,
    gasStationSignMap,
    parkingConcreteMap,
    contactShadowMap,
    particleSoftMap,
    checkeredBannerMap,
    festivalBannerMap,
    horizonPlateMap,
    chevronArrowMap,
    balloonStripesMap,
    anamorphicFlareMap,
    dispose: () => {
      asphaltMap.dispose();
      asphaltNormalMap.dispose();
      asphaltRoughnessMap.dispose();
      dirtRoadMap.dispose();
      dirtRoadNormalMap.dispose();
      terrainDetailMap.dispose();
      terrainNormalMap.dispose();
      waterNormalsMap.dispose();
      rockNormalMap.dispose();
      barkMap.dispose();
      barkNormalMap.dispose();
      pineBranchMap.dispose();
      leafClusterMap.dispose();
      palmFrondMap.dispose();
      grassClumpMap.dispose();
      carFlakeNormalMap.dispose();
      buildingFacadeMap.dispose();
      buildingEmissiveMap.dispose();
      buildingNormalMap.dispose();
      limestoneFacadeMap.dispose();
      plazaTileMap.dispose();
      digitalBillboardMap.dispose();
      shopSignMap.dispose();
      gasStationSignMap.dispose();
      parkingConcreteMap.dispose();
      contactShadowMap.dispose();
      particleSoftMap.dispose();
      checkeredBannerMap.dispose();
      festivalBannerMap.dispose();
      horizonPlateMap.dispose();
      chevronArrowMap.dispose();
      balloonStripesMap.dispose();
      anamorphicFlareMap.dispose();
    },
  };
}
