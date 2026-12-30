import * as THREE from 'three';

/**
 * Generates a procedural High Dynamic Range (HDR) equirectangular environment texture
 * representing a golden-hour Mediterranean Riviera sky with a bright solar disc,
 * Mie scattering horizon glow, soft studio-like cloud bands, and warm ground bounce.
 *
 * Returns a PMREM-prefiltered environment texture plus the normalized sun direction vector
 * so scene lighting, sky dome, volumetric fog, and reflections all match 1:1.
 */
export const GOLDEN_HOUR_SUN_DIR = new THREE.Vector3(0.58, 0.34, 0.74).normalize();

export interface HDRIEnvironment {
  envMap: THREE.Texture;
  renderTarget: THREE.WebGLRenderTarget;
  sunDirection: THREE.Vector3;
  dispose: () => void;
}

function smoothstep(edge0: number, edge1: number, x: number): number {
  const t = Math.max(0, Math.min(1, (x - edge0) / (edge1 - edge0)));
  return t * t * (3 - 2 * t);
}

function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

function createProceduralHDRDataTexture(width = 256, height = 128): THREE.DataTexture {
  // Use FloatType (supported widely for equirectangular PMREM input in Three.js)
  const data = new Float32Array(width * height * 4);
  const sunDir = GOLDEN_HOUR_SUN_DIR;

  for (let y = 0; y < height; y++) {
    // v = 0 bottom (-Y), v = 1 top (+Y)
    const v = (y + 0.5) / height;
    const phi = (1 - v) * Math.PI; // 0 = zenith, PI = nadir
    const sinPhi = Math.sin(phi);
    const cosPhi = Math.cos(phi);

    for (let x = 0; x < width; x++) {
      const u = (x + 0.5) / width;
      const theta = u * Math.PI * 2;
      const dx = -sinPhi * Math.cos(theta);
      const dy = cosPhi;
      const dz = sinPhi * Math.sin(theta);

      let r = 0;
      let g = 0;
      let b = 0;

      if (dy >= 0) {
        // Sky hemisphere: deep azure zenith -> crisp sky blue -> warm golden-peach horizon
        const h = Math.pow(dy, 0.48);
        const hr = lerp(1.35, 0.24, h);
        const hg = lerp(1.06, 0.48, h);
        const hb = lerp(0.86, 0.96, h);

        // Subtle atmospheric Rayleigh warmth near horizon
        const horizonBand = Math.exp(-dy * 5.2);
        r = hr + horizonBand * 0.55;
        g = hg + horizonBand * 0.28;
        b = hb + horizonBand * 0.08;

        // Soft luminous cloud ribbons for realistic car clearcoat specular streaks
        const cloudFreq1 = Math.sin(theta * 3.0 + dy * 8.0) * 0.5 + 0.5;
        const cloudFreq2 = Math.cos(theta * 5.0 - dy * 14.0 + 1.2) * 0.5 + 0.5;
        const cloudMask = smoothstep(0.08, 0.42, dy) * (1 - smoothstep(0.55, 0.88, dy));
        const cloud = smoothstep(0.54, 0.92, cloudFreq1 * 0.65 + cloudFreq2 * 0.35) * cloudMask;
        r += cloud * 1.15;
        g += cloud * 1.06;
        b += cloud * 0.96;

        // Opposite cool sky bounce strip (gives cars sleek studio-style two-tone reflection)
        const antiSun = Math.max(0, -(dx * sunDir.x + dz * sunDir.z));
        const rimStrip = Math.pow(antiSun, 3.0) * smoothstep(0.05, 0.35, dy) * (1 - smoothstep(0.4, 0.72, dy));
        r += rimStrip * 0.45;
        g += rimStrip * 0.68;
        b += rimStrip * 1.1;
      } else {
        // Ground bounce hemisphere: warm olive-slate terrain with subtle horizon reflection
        const depth = Math.min(1, -dy * 2.5);
        r = lerp(0.78, 0.14, depth);
        g = lerp(0.68, 0.17, depth);
        b = lerp(0.56, 0.12, depth);
      }

      // True HDR Sun Disc & Mie Scattering Halo (values > 1.0 drive specular glints)
      const sunDot = Math.max(0, dx * sunDir.x + dy * sunDir.y + dz * sunDir.z);
      const mieWide = Math.pow(sunDot, 7.0) * 0.65;
      const mieTight = Math.pow(sunDot, 48.0) * 2.8;
      const sunDisc = Math.pow(sunDot, 420.0) * 14.0;

      r += (mieWide + mieTight) * 1.15 + sunDisc * 1.15;
      g += (mieWide + mieTight) * 0.82 + sunDisc * 0.98;
      b += (mieWide + mieTight) * 0.48 + sunDisc * 0.78;

      const idx = (y * width + x) * 4;
      data[idx] = r;
      data[idx + 1] = g;
      data[idx + 2] = b;
      data[idx + 3] = 1.0;
    }
  }

  const tex = new THREE.DataTexture(data, width, height, THREE.RGBAFormat, THREE.FloatType);
  tex.mapping = THREE.EquirectangularReflectionMapping;
  tex.colorSpace = THREE.LinearSRGBColorSpace;
  tex.magFilter = THREE.LinearFilter;
  tex.minFilter = THREE.LinearFilter;
  tex.needsUpdate = true;
  return tex;
}

/**
 * Builds the HDRI environment map via PMREMGenerator.
 * Falls back gracefully to a rich HDR-like scene PMREM if float textures aren't supported.
 */
export function createHDRIEnvironment(renderer: THREE.WebGLRenderer): HDRIEnvironment {
  const pmrem = new THREE.PMREMGenerator(renderer);
  pmrem.compileEquirectangularShader();

  let rt: THREE.WebGLRenderTarget;
  const supportsFloat =
    renderer.capabilities.isWebGL2 ||
    renderer.extensions.has('OES_texture_float_linear') ||
    renderer.extensions.has('OES_texture_float');

  if (supportsFloat) {
    try {
      const hdrTex = createProceduralHDRDataTexture(256, 128);
      rt = pmrem.fromEquirectangular(hdrTex);
      hdrTex.dispose();
    } catch {
      rt = buildFallbackEnvRT(pmrem);
    }
  } else {
    rt = buildFallbackEnvRT(pmrem);
  }

  pmrem.dispose();

  return {
    envMap: rt.texture,
    renderTarget: rt,
    sunDirection: GOLDEN_HOUR_SUN_DIR.clone(),
    dispose: () => {
      rt.dispose();
    },
  };
}

function buildFallbackEnvRT(pmrem: THREE.PMREMGenerator): THREE.WebGLRenderTarget {
  const envScene = new THREE.Scene();
  envScene.background = new THREE.Color('#9cbde0');

  const sunPatch = new THREE.Mesh(
    new THREE.SphereGeometry(8, 16, 16),
    new THREE.MeshBasicMaterial({ color: new THREE.Color(4.5, 3.8, 2.8) })
  );
  sunPatch.position.copy(GOLDEN_HOUR_SUN_DIR).multiplyScalar(32);
  envScene.add(sunPatch);

  const skyPanel = new THREE.Mesh(
    new THREE.PlaneGeometry(80, 28),
    new THREE.MeshBasicMaterial({ color: new THREE.Color(1.4, 1.55, 1.85), side: THREE.DoubleSide })
  );
  skyPanel.position.set(0, 24, -18);
  skyPanel.rotation.x = Math.PI / 2;
  envScene.add(skyPanel);

  const horizonGlow = new THREE.Mesh(
    new THREE.CylinderGeometry(45, 45, 12, 24, 1, true),
    new THREE.MeshBasicMaterial({ color: new THREE.Color(1.25, 1.05, 0.85), side: THREE.BackSide })
  );
  horizonGlow.position.y = 4;
  envScene.add(horizonGlow);

  const groundPanel = new THREE.Mesh(
    new THREE.PlaneGeometry(100, 100),
    new THREE.MeshBasicMaterial({ color: '#394638', side: THREE.DoubleSide })
  );
  groundPanel.position.y = -8;
  groundPanel.rotation.x = Math.PI / 2;
  envScene.add(groundPanel);

  const rt = pmrem.fromScene(envScene, 0.04);
  envScene.traverse((obj) => {
    if (obj instanceof THREE.Mesh) {
      obj.geometry.dispose();
      (obj.material as THREE.Material).dispose();
    }
  });
  return rt;
}
