import * as THREE from 'three';

function seededRand(seed: number): () => number {
  let s = seed % 2147483647;
  if (s <= 0) s += 2147483646;
  return () => {
    s = (s * 16807) % 2147483647;
    return (s - 1) / 2147483646;
  };
}

export interface TrackTextureSet {
  asphaltMap: THREE.CanvasTexture;
  asphaltNormalMap: THREE.CanvasTexture;
  asphaltRoughnessMap: THREE.CanvasTexture;
  curbMap: THREE.CanvasTexture;
  curbNormalMap: THREE.CanvasTexture;
  curbRoughnessMap: THREE.CanvasTexture;
  gravelMap: THREE.CanvasTexture;
  gravelNormalMap: THREE.CanvasTexture;
  grassMap: THREE.CanvasTexture;
  grassNormalMap: THREE.CanvasTexture;
  concreteMap: THREE.CanvasTexture;
  concreteNormalMap: THREE.CanvasTexture;
  carbonMap: THREE.CanvasTexture;
  carbonNormalMap: THREE.CanvasTexture;
  guardrailNormalMap: THREE.CanvasTexture;
  guardrailRoughnessMap: THREE.CanvasTexture;
  finishLineMap: THREE.CanvasTexture;
  dispose: () => void;
}

function makeCanvas(w: number, h: number): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const ctx = c.getContext('2d')!;
  return [c, ctx];
}

function configureRepeat(tex: THREE.CanvasTexture, rx: number, ry: number, srgb = true): THREE.CanvasTexture {
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(rx, ry);
  tex.anisotropy = 8;
  if (srgb) tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

/**
 * Converts a grayscale height canvas into a crisp tangent-space PBR Normal Map using a Sobel filter.
 */
function heightCanvasToNormalMap(heightCanvas: HTMLCanvasElement, strength = 2.0): THREE.CanvasTexture {
  const w = heightCanvas.width;
  const h = heightCanvas.height;
  const srcCtx = heightCanvas.getContext('2d')!;
  const src = srcCtx.getImageData(0, 0, w, h).data;

  const [outCanvas, outCtx] = makeCanvas(w, h);
  const outImg = outCtx.createImageData(w, h);
  const dst = outImg.data;

  const sampleH = (x: number, y: number) => {
    const wx = ((x % w) + w) % w;
    const wy = ((y % h) + h) % h;
    return src[(wy * w + wx) * 4] / 255;
  };

  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const tl = sampleH(x - 1, y - 1);
      const t = sampleH(x, y - 1);
      const tr = sampleH(x + 1, y - 1);
      const l = sampleH(x - 1, y);
      const r = sampleH(x + 1, y);
      const bl = sampleH(x - 1, y + 1);
      const b = sampleH(x, y + 1);
      const br = sampleH(x + 1, y + 1);

      const dX = (tr + 2 * r + br) - (tl + 2 * l + bl);
      const dY = (bl + 2 * b + br) - (tl + 2 * t + tr);

      let nx = -dX * strength;
      let ny = -dY * strength;
      let nz = 1.0;
      const len = Math.sqrt(nx * nx + ny * ny + nz * nz) || 1;
      nx /= len;
      ny /= len;
      nz /= len;

      const idx = (y * w + x) * 4;
      dst[idx] = Math.round((nx * 0.5 + 0.5) * 255);
      dst[idx + 1] = Math.round((ny * 0.5 + 0.5) * 255);
      dst[idx + 2] = Math.round((nz * 0.5 + 0.5) * 255);
      dst[idx + 3] = 255;
    }
  }

  outCtx.putImageData(outImg, 0, 0);
  const tex = new THREE.CanvasTexture(outCanvas);
  return configureRepeat(tex, 1, 1, false);
}

export function createTrackTextures(): TrackTextureSet {
  const rand = seededRand(42);

  // 1. Asphalt PBR (Albedo + Normal + Roughness)
  const [ac, actx] = makeCanvas(512, 512);
  actx.fillStyle = '#282c34';
  actx.fillRect(0, 0, 512, 512);

  // Fine stone aggregate speckles
  for (let i = 0; i < 24000; i++) {
    const x = rand() * 512;
    const y = rand() * 512;
    const v = 28 + Math.floor(rand() * 34);
    const sz = rand() > 0.72 ? 2 : 1;
    actx.fillStyle = `rgb(${v},${v + 2},${v + 5})`;
    actx.fillRect(x, y, sz, sz);
  }

  // Darkened racing groove / rubber tire marks
  const addGroove = (cx: number, w: number) => {
    const g = actx.createLinearGradient(cx - w, 0, cx + w, 0);
    g.addColorStop(0, 'rgba(10,12,15,0)');
    g.addColorStop(0.5, 'rgba(10,12,15,0.34)');
    g.addColorStop(1, 'rgba(10,12,15,0)');
    actx.fillStyle = g;
    actx.fillRect(cx - w, 0, w * 2, 512);
  };
  addGroove(158, 56);
  addGroove(354, 56);

  // Subtle weathered surface cracks
  actx.strokeStyle = 'rgba(10,12,15,0.5)';
  actx.lineWidth = 1.2;
  for (let c = 0; c < 7; c++) {
    let cx = rand() * 512;
    let cy = rand() * 512;
    actx.beginPath();
    actx.moveTo(cx, cy);
    for (let s = 0; s < 9; s++) {
      cx += (rand() - 0.5) * 34;
      cy += rand() * 28;
      actx.lineTo(cx, cy);
    }
    actx.stroke();
  }

  // Crisp painted white track edge lines
  actx.fillStyle = 'rgba(240, 244, 248, 0.94)';
  actx.fillRect(14, 0, 13, 512);
  actx.fillRect(485, 0, 13, 512);

  // Subtle center racing line dashes
  actx.fillStyle = 'rgba(225, 232, 240, 0.14)';
  for (let y = 0; y < 512; y += 128) {
    actx.fillRect(253, y + 18, 6, 62);
  }
  const asphaltMap = configureRepeat(new THREE.CanvasTexture(ac), 1, 1, true);

  // Asphalt Height -> Normal
  const [ahc, ahctx] = makeCanvas(256, 256);
  ahctx.fillStyle = '#808080';
  ahctx.fillRect(0, 0, 256, 256);
  for (let i = 0; i < 16000; i++) {
    const v = 55 + Math.floor(rand() * 145);
    ahctx.fillStyle = `rgb(${v},${v},${v})`;
    ahctx.fillRect(rand() * 256, rand() * 256, rand() > 0.6 ? 2 : 1, rand() > 0.6 ? 2 : 1);
  }
  const asphaltNormalMap = heightCanvasToNormalMap(ahc, 1.45);

  // Asphalt Roughness (damp-sheen racing line + matte aggregate shoulders)
  const [rc, rctx] = makeCanvas(256, 256);
  rctx.fillStyle = '#c4c4c4';
  rctx.fillRect(0, 0, 256, 256);
  for (let i = 0; i < 8000; i++) {
    const v = 148 + Math.floor(rand() * 88);
    rctx.fillStyle = `rgb(${v},${v},${v})`;
    rctx.fillRect(rand() * 256, rand() * 256, 2, 2);
  }
  // Glossy polished rubber tire grooves catch HDR golden sun glints
  const rGroove = (cx: number, w: number) => {
    const g = rctx.createLinearGradient(cx - w, 0, cx + w, 0);
    g.addColorStop(0, 'rgba(62,62,62,0)');
    g.addColorStop(0.5, 'rgba(54,54,54,0.72)');
    g.addColorStop(1, 'rgba(62,62,62,0)');
    rctx.fillStyle = g;
    rctx.fillRect(cx - w, 0, w * 2, 256);
  };
  rGroove(79, 28);
  rGroove(177, 28);
  const asphaltRoughnessMap = configureRepeat(new THREE.CanvasTexture(rc), 1, 1, false);

  // 2. Motorsport red/white curbs PBR
  const [cc, cctx] = makeCanvas(128, 256);
  const [chc, chctx] = makeCanvas(128, 256);
  const [crc, crctx] = makeCanvas(128, 256);
  chctx.fillStyle = '#808080';
  chctx.fillRect(0, 0, 128, 256);
  crctx.fillStyle = '#9e9e9e';
  crctx.fillRect(0, 0, 128, 256);

  for (let y = 0; y < 256; y += 64) {
    cctx.fillStyle = (y / 64) % 2 === 0 ? '#c9242c' : '#eef1f5';
    cctx.fillRect(0, y, 128, 64);
    // Rumble ribs in height map
    for (let r = 0; r < 64; r += 8) {
      chctx.fillStyle = r < 4 ? '#c0c0c0' : '#4a4a4a';
      chctx.fillRect(0, y + r, 128, 4);
    }
    crctx.fillStyle = (y / 64) % 2 === 0 ? '#888888' : '#b2b2b2';
    crctx.fillRect(0, y, 128, 64);
  }
  for (let i = 0; i < 1600; i++) {
    cctx.fillStyle = rand() > 0.5 ? 'rgba(0,0,0,0.09)' : 'rgba(255,255,255,0.06)';
    cctx.fillRect(rand() * 128, rand() * 256, 3, 2);
  }
  const curbMap = configureRepeat(new THREE.CanvasTexture(cc), 1, 1, true);
  const curbNormalMap = heightCanvasToNormalMap(chc, 2.2);
  const curbRoughnessMap = configureRepeat(new THREE.CanvasTexture(crc), 1, 1, false);

  // 3. Gravel runoff trap PBR
  const [gvc, gvctx] = makeCanvas(256, 256);
  const [gvhc, gvhctx] = makeCanvas(256, 256);
  gvctx.fillStyle = '#b4a38a';
  gvctx.fillRect(0, 0, 256, 256);
  gvhctx.fillStyle = '#707070';
  gvhctx.fillRect(0, 0, 256, 256);
  for (let i = 0; i < 9000; i++) {
    const x = rand() * 256;
    const y = rand() * 256;
    const base = 135 + Math.floor(rand() * 72);
    const sz = 1.8 + rand() * 2.4;
    gvctx.fillStyle = `rgb(${base},${base - 13},${base - 30})`;
    gvctx.fillRect(x, y, sz, sz);
    const hv = 60 + Math.floor(rand() * 190);
    gvhctx.fillStyle = `rgb(${hv},${hv},${hv})`;
    gvhctx.fillRect(x, y, sz, sz);
  }
  const gravelMap = configureRepeat(new THREE.CanvasTexture(gvc), 1, 1, true);
  const gravelNormalMap = heightCanvasToNormalMap(gvhc, 2.4);

  // 4. Lush Riviera grass terrain PBR
  const [grc, grctx] = makeCanvas(512, 512);
  const [grhc, grhctx] = makeCanvas(256, 256);
  grctx.fillStyle = '#3c5e30';
  grctx.fillRect(0, 0, 512, 512);
  grhctx.fillStyle = '#808080';
  grhctx.fillRect(0, 0, 256, 256);
  for (let x = 0; x < 512; x += 64) {
    grctx.fillStyle = (x / 64) % 2 === 0 ? 'rgba(255,255,255,0.045)' : 'rgba(0,0,0,0.045)';
    grctx.fillRect(x, 0, 64, 512);
  }
  for (let i = 0; i < 18000; i++) {
    const r = 44 + Math.floor(rand() * 38);
    const g = 76 + Math.floor(rand() * 48);
    const b = 30 + Math.floor(rand() * 26);
    grctx.fillStyle = `rgb(${r},${g},${b})`;
    grctx.fillRect(rand() * 512, rand() * 512, 3, 2);
  }
  for (let i = 0; i < 10000; i++) {
    const hv = 65 + Math.floor(rand() * 130);
    grhctx.fillStyle = `rgb(${hv},${hv},${hv})`;
    grhctx.fillRect(rand() * 256, rand() * 256, 2, 2);
  }
  const grassMap = configureRepeat(new THREE.CanvasTexture(grc), 34, 34, true);
  const grassNormalMap = configureRepeat(heightCanvasToNormalMap(grhc, 1.3), 34, 34, false);

  // 5. Brushed architectural concrete PBR
  const [cnc, cnctx] = makeCanvas(256, 256);
  const [cnhc, cnhctx] = makeCanvas(256, 256);
  cnctx.fillStyle = '#a0a7ae';
  cnctx.fillRect(0, 0, 256, 256);
  cnhctx.fillStyle = '#888888';
  cnhctx.fillRect(0, 0, 256, 256);
  for (let i = 0; i < 4500; i++) {
    const v = 135 + Math.floor(rand() * 45);
    cnctx.fillStyle = `rgb(${v},${v + 2},${v + 4})`;
    cnctx.fillRect(rand() * 256, rand() * 256, 4, 2);
    const hv = 100 + Math.floor(rand() * 55);
    cnhctx.fillStyle = `rgb(${hv},${hv},${hv})`;
    cnhctx.fillRect(rand() * 256, rand() * 256, 3, 2);
  }
  cnctx.strokeStyle = 'rgba(55,60,68,0.38)';
  cnctx.lineWidth = 2;
  cnctx.strokeRect(0, 0, 256, 128);
  cnctx.strokeRect(0, 128, 256, 128);
  cnhctx.strokeStyle = '#202020';
  cnhctx.lineWidth = 3;
  cnhctx.strokeRect(0, 0, 256, 128);
  cnhctx.strokeRect(0, 128, 256, 128);
  const concreteMap = configureRepeat(new THREE.CanvasTexture(cnc), 2, 1, true);
  const concreteNormalMap = heightCanvasToNormalMap(cnhc, 1.8);

  // 6. Carbon fiber weave PBR (for supercar aero parts!)
  const [cbc, cbctx] = makeCanvas(64, 64);
  const [cbhc, cbhctx] = makeCanvas(64, 64);
  cbctx.fillStyle = '#15171c';
  cbctx.fillRect(0, 0, 64, 64);
  cbhctx.fillStyle = '#404040';
  cbhctx.fillRect(0, 0, 64, 64);
  for (let y = 0; y < 64; y += 8) {
    for (let x = 0; x < 64; x += 8) {
      const alt = ((x + y) / 8) % 2 === 0;
      cbctx.fillStyle = alt ? '#2f343e' : '#12141a';
      cbctx.fillRect(x, y, 7, 4);
      cbctx.fillStyle = alt ? '#1d2128' : '#292e37';
      cbctx.fillRect(x + 2, y + 4, 6, 4);

      cbhctx.fillStyle = alt ? '#d0d0d0' : '#4a4a4a';
      cbhctx.fillRect(x, y, 7, 4);
      cbhctx.fillStyle = alt ? '#606060' : '#c0c0c0';
      cbhctx.fillRect(x + 2, y + 4, 6, 4);
    }
  }
  const carbonMap = configureRepeat(new THREE.CanvasTexture(cbc), 4, 4, true);
  const carbonNormalMap = configureRepeat(heightCanvasToNormalMap(cbhc, 2.2), 4, 4, false);

  // 7. Galvanized W-beam steel guardrail normal & roughness
  const [grlhc, grlhctx] = makeCanvas(128, 128);
  const [grlrc, grlrctx] = makeCanvas(128, 128);
  for (let y = 0; y < 128; y++) {
    const wave = Math.sin((y / 128) * Math.PI * 4) * 0.5 + 0.5;
    const hv = Math.round(45 + wave * 165);
    grlhctx.fillStyle = `rgb(${hv},${hv},${hv})`;
    grlhctx.fillRect(0, y, 128, 1);

    const rv = Math.round(68 + (1 - wave) * 65);
    grlrctx.fillStyle = `rgb(${rv},${rv},${rv})`;
    grlrctx.fillRect(0, y, 128, 1);
  }
  for (let i = 0; i < 1200; i++) {
    const v = 50 + Math.floor(rand() * 90);
    grlrctx.fillStyle = `rgba(${v},${v},${v},0.35)`;
    grlrctx.fillRect(rand() * 128, rand() * 128, 4, 2);
  }
  const guardrailNormalMap = configureRepeat(heightCanvasToNormalMap(grlhc, 3.0), 18, 1, false);
  const guardrailRoughnessMap = configureRepeat(new THREE.CanvasTexture(grlrc), 18, 1, false);

  // 8. Start / Finish checkered line
  const [fc, fctx] = makeCanvas(512, 128);
  const sq = 32;
  for (let y = 0; y < 128; y += sq) {
    for (let x = 0; x < 512; x += sq) {
      fctx.fillStyle = ((x / sq) + (y / sq)) % 2 === 0 ? '#f4f6f8' : '#14171c';
      fctx.fillRect(x, y, sq, sq);
    }
  }
  const finishLineMap = configureRepeat(new THREE.CanvasTexture(fc), 1, 1, true);
  finishLineMap.wrapS = THREE.ClampToEdgeWrapping;
  finishLineMap.wrapT = THREE.ClampToEdgeWrapping;

  return {
    asphaltMap,
    asphaltNormalMap,
    asphaltRoughnessMap,
    curbMap,
    curbNormalMap,
    curbRoughnessMap,
    gravelMap,
    gravelNormalMap,
    grassMap,
    grassNormalMap,
    concreteMap,
    concreteNormalMap,
    carbonMap,
    carbonNormalMap,
    guardrailNormalMap,
    guardrailRoughnessMap,
    finishLineMap,
    dispose: () => {
      asphaltMap.dispose();
      asphaltNormalMap.dispose();
      asphaltRoughnessMap.dispose();
      curbMap.dispose();
      curbNormalMap.dispose();
      curbRoughnessMap.dispose();
      gravelMap.dispose();
      gravelNormalMap.dispose();
      grassMap.dispose();
      grassNormalMap.dispose();
      concreteMap.dispose();
      concreteNormalMap.dispose();
      carbonMap.dispose();
      carbonNormalMap.dispose();
      guardrailNormalMap.dispose();
      guardrailRoughnessMap.dispose();
      finishLineMap.dispose();
    },
  };
}

export function createNumberDecalTexture(num: number, accentHex = '#ffffff'): THREE.CanvasTexture {
  const [c, ctx] = makeCanvas(128, 128);
  ctx.clearRect(0, 0, 128, 128);

  // White racing roundel
  ctx.fillStyle = 'rgba(248, 250, 252, 0.94)';
  ctx.beginPath();
  ctx.roundRect(10, 20, 108, 88, 14);
  ctx.fill();

  ctx.strokeStyle = accentHex;
  ctx.lineWidth = 5;
  ctx.stroke();

  ctx.fillStyle = '#0f172a';
  ctx.font = '800 62px Rajdhani, Inter, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(String(num), 64, 67);

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}

export function createSoftShadowTexture(): THREE.CanvasTexture {
  const [c, ctx] = makeCanvas(128, 256);
  const grad = ctx.createRadialGradient(64, 128, 14, 64, 128, 122);
  grad.addColorStop(0, 'rgba(0,0,0,0.74)');
  grad.addColorStop(0.52, 'rgba(0,0,0,0.36)');
  grad.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 128, 256);
  const tex = new THREE.CanvasTexture(c);
  tex.needsUpdate = true;
  return tex;
}

export function createSmokeParticleTexture(): THREE.CanvasTexture {
  const [c, ctx] = makeCanvas(64, 64);
  const g = ctx.createRadialGradient(32, 32, 2, 32, 32, 30);
  g.addColorStop(0, 'rgba(245,248,252,0.92)');
  g.addColorStop(0.42, 'rgba(218,224,232,0.48)');
  g.addColorStop(1, 'rgba(195,202,210,0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 64, 64);
  const tex = new THREE.CanvasTexture(c);
  tex.needsUpdate = true;
  return tex;
}

export function createSparkParticleTexture(): THREE.CanvasTexture {
  const [c, ctx] = makeCanvas(64, 64);
  const g = ctx.createRadialGradient(32, 32, 0, 32, 32, 30);
  g.addColorStop(0, 'rgba(255,255,230,1)');
  g.addColorStop(0.28, 'rgba(255,190,64,0.9)');
  g.addColorStop(0.65, 'rgba(255,105,20,0.38)');
  g.addColorStop(1, 'rgba(255,60,0,0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 64, 64);
  const tex = new THREE.CanvasTexture(c);
  tex.needsUpdate = true;
  return tex;
}
