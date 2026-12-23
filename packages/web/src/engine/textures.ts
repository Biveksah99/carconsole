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
  asphaltRoughnessMap: THREE.CanvasTexture;
  asphaltBumpMap: THREE.CanvasTexture;
  curbMap: THREE.CanvasTexture;
  gravelMap: THREE.CanvasTexture;
  grassMap: THREE.CanvasTexture;
  concreteMap: THREE.CanvasTexture;
  carbonMap: THREE.CanvasTexture;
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

export function createTrackTextures(): TrackTextureSet {
  const rand = seededRand(42);

  // 1. Asphalt Albedo (with aggregate grain, subtle tire marks, edge lines, cracks)
  const [ac, actx] = makeCanvas(512, 512);
  actx.fillStyle = '#2d3138';
  actx.fillRect(0, 0, 512, 512);

  // Subtle aggregate speckles
  for (let i = 0; i < 18000; i++) {
    const x = rand() * 512;
    const y = rand() * 512;
    const v = 34 + Math.floor(rand() * 26);
    actx.fillStyle = `rgb(${v},${v + 2},${v + 5})`;
    actx.fillRect(x, y, rand() > 0.7 ? 2 : 1, rand() > 0.7 ? 2 : 1);
  }

  // Darkened racing groove / rubber tire marks
  const grooveLeft = actx.createLinearGradient(110, 0, 210, 0);
  grooveLeft.addColorStop(0, 'rgba(15,17,20,0)');
  grooveLeft.addColorStop(0.5, 'rgba(15,17,20,0.28)');
  grooveLeft.addColorStop(1, 'rgba(15,17,20,0)');
  actx.fillStyle = grooveLeft;
  actx.fillRect(110, 0, 100, 512);

  const grooveRight = actx.createLinearGradient(302, 0, 402, 0);
  grooveRight.addColorStop(0, 'rgba(15,17,20,0)');
  grooveRight.addColorStop(0.5, 'rgba(15,17,20,0.28)');
  grooveRight.addColorStop(1, 'rgba(15,17,20,0)');
  actx.fillStyle = grooveRight;
  actx.fillRect(302, 0, 100, 512);

  // Hairline surface cracks
  actx.strokeStyle = 'rgba(12,14,17,0.45)';
  actx.lineWidth = 1;
  for (let c = 0; c < 6; c++) {
    let cx = rand() * 512;
    let cy = rand() * 512;
    actx.beginPath();
    actx.moveTo(cx, cy);
    for (let s = 0; s < 8; s++) {
      cx += (rand() - 0.5) * 32;
      cy += rand() * 26;
      actx.lineTo(cx, cy);
    }
    actx.stroke();
  }

  // Crisp white track limit lines along edges
  actx.fillStyle = 'rgba(235, 240, 245, 0.9)';
  actx.fillRect(14, 0, 12, 512);
  actx.fillRect(486, 0, 12, 512);

  // Subtle dashed centerline guide
  actx.fillStyle = 'rgba(220, 226, 232, 0.16)';
  for (let y = 0; y < 512; y += 128) {
    actx.fillRect(253, y + 18, 6, 62);
  }

  const asphaltMap = configureRepeat(new THREE.CanvasTexture(ac), 1, 1, true);

  // 2. Asphalt Roughness
  const [rc, rctx] = makeCanvas(256, 256);
  rctx.fillStyle = '#c8c8c8';
  rctx.fillRect(0, 0, 256, 256);
  for (let i = 0; i < 6000; i++) {
    const v = 160 + Math.floor(rand() * 75);
    rctx.fillStyle = `rgb(${v},${v},${v})`;
    rctx.fillRect(rand() * 256, rand() * 256, 2, 2);
  }
  // Slightly glossier polished rubber tire groove
  rctx.fillStyle = 'rgba(110,110,110,0.45)';
  rctx.fillRect(62, 0, 32, 256);
  rctx.fillRect(162, 0, 32, 256);
  const asphaltRoughnessMap = configureRepeat(new THREE.CanvasTexture(rc), 1, 1, false);

  // 3. Asphalt Bump
  const [bc, bctx] = makeCanvas(256, 256);
  bctx.fillStyle = '#808080';
  bctx.fillRect(0, 0, 256, 256);
  for (let i = 0; i < 8000; i++) {
    const v = 80 + Math.floor(rand() * 100);
    bctx.fillStyle = `rgb(${v},${v},${v})`;
    bctx.fillRect(rand() * 256, rand() * 256, 2, 2);
  }
  const asphaltBumpMap = configureRepeat(new THREE.CanvasTexture(bc), 1, 1, false);

  // 4. Motorsport red/white curbs
  const [cc, cctx] = makeCanvas(128, 256);
  for (let y = 0; y < 256; y += 64) {
    cctx.fillStyle = (y / 64) % 2 === 0 ? '#c92a2a' : '#eef1f4';
    cctx.fillRect(0, y, 128, 64);
  }
  // Slight weathering
  for (let i = 0; i < 1200; i++) {
    cctx.fillStyle = rand() > 0.5 ? 'rgba(0,0,0,0.08)' : 'rgba(255,255,255,0.05)';
    cctx.fillRect(rand() * 128, rand() * 256, 3, 2);
  }
  const curbMap = configureRepeat(new THREE.CanvasTexture(cc), 1, 1, true);

  // 5. Gravel runoff trap
  const [gvc, gvctx] = makeCanvas(256, 256);
  gvctx.fillStyle = '#b4a58d';
  gvctx.fillRect(0, 0, 256, 256);
  for (let i = 0; i < 7000; i++) {
    const base = 145 + Math.floor(rand() * 55);
    gvctx.fillStyle = `rgb(${base},${base - 12},${base - 28})`;
    gvctx.fillRect(rand() * 256, rand() * 256, 2 + rand() * 2, 2 + rand() * 2);
  }
  const gravelMap = configureRepeat(new THREE.CanvasTexture(gvc), 1, 1, true);

  // 6. Lush Riviera grass terrain
  const [grc, grctx] = makeCanvas(512, 512);
  grctx.fillStyle = '#3f6233';
  grctx.fillRect(0, 0, 512, 512);
  // Subtle mowed stripes
  for (let x = 0; x < 512; x += 64) {
    grctx.fillStyle = (x / 64) % 2 === 0 ? 'rgba(255,255,255,0.035)' : 'rgba(0,0,0,0.035)';
    grctx.fillRect(x, 0, 64, 512);
  }
  for (let i = 0; i < 14000; i++) {
    const r = 46 + Math.floor(rand() * 34);
    const g = 78 + Math.floor(rand() * 44);
    const b = 34 + Math.floor(rand() * 26);
    grctx.fillStyle = `rgb(${r},${g},${b})`;
    grctx.fillRect(rand() * 512, rand() * 512, 3, 2);
  }
  const grassMap = configureRepeat(new THREE.CanvasTexture(grc), 34, 34, true);

  // 7. Brushed concrete (walls/grandstands)
  const [cnc, cnctx] = makeCanvas(256, 256);
  cnctx.fillStyle = '#9aa1a8';
  cnctx.fillRect(0, 0, 256, 256);
  for (let i = 0; i < 4000; i++) {
    const v = 135 + Math.floor(rand() * 40);
    cnctx.fillStyle = `rgb(${v},${v + 2},${v + 4})`;
    cnctx.fillRect(rand() * 256, rand() * 256, 4, 2);
  }
  cnctx.strokeStyle = 'rgba(60,65,72,0.3)';
  cnctx.lineWidth = 2;
  cnctx.strokeRect(0, 0, 256, 128);
  cnctx.strokeRect(0, 128, 256, 128);
  const concreteMap = configureRepeat(new THREE.CanvasTexture(cnc), 2, 1, true);

  // 8. Carbon fiber weave (aero accents)
  const [cbc, cbctx] = makeCanvas(64, 64);
  cbctx.fillStyle = '#181a1f';
  cbctx.fillRect(0, 0, 64, 64);
  for (let y = 0; y < 64; y += 8) {
    for (let x = 0; x < 64; x += 8) {
      cbctx.fillStyle = ((x + y) / 8) % 2 === 0 ? '#272b33' : '#121418';
      cbctx.fillRect(x, y, 6, 4);
      cbctx.fillStyle = '#20242b';
      cbctx.fillRect(x + 2, y + 4, 6, 4);
    }
  }
  const carbonMap = configureRepeat(new THREE.CanvasTexture(cbc), 4, 4, true);

  // 9. Start / Finish checkered line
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
    asphaltRoughnessMap,
    asphaltBumpMap,
    curbMap,
    gravelMap,
    grassMap,
    concreteMap,
    carbonMap,
    finishLineMap,
    dispose: () => {
      asphaltMap.dispose();
      asphaltRoughnessMap.dispose();
      asphaltBumpMap.dispose();
      curbMap.dispose();
      gravelMap.dispose();
      grassMap.dispose();
      concreteMap.dispose();
      carbonMap.dispose();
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
  const grad = ctx.createRadialGradient(64, 128, 16, 64, 128, 118);
  grad.addColorStop(0, 'rgba(0,0,0,0.68)');
  grad.addColorStop(0.55, 'rgba(0,0,0,0.34)');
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
  g.addColorStop(0, 'rgba(235,238,242,0.85)');
  g.addColorStop(0.45, 'rgba(210,214,220,0.42)');
  g.addColorStop(1, 'rgba(190,195,200,0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 64, 64);
  const tex = new THREE.CanvasTexture(c);
  tex.needsUpdate = true;
  return tex;
}
