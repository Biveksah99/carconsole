import * as THREE from 'three';

/**
 * Generates procedural photogrammetry-style cobblestone height + albedo + normal textures
 * for the pit plaza apron showcasing true raymarched Parallax Occlusion Mapping (POM).
 */
export function createCobblestonePOMTextures(): {
  map: THREE.CanvasTexture;
  heightMap: THREE.CanvasTexture;
  normalMap: THREE.CanvasTexture;
  dispose: () => void;
} {
  const size = 256;
  const ac = document.createElement('canvas');
  ac.width = size;
  ac.height = size;
  const actx = ac.getContext('2d')!;

  const hc = document.createElement('canvas');
  hc.width = size;
  hc.height = size;
  const hctx = hc.getContext('2d')!;

  // Mortar base
  actx.fillStyle = '#393632';
  actx.fillRect(0, 0, size, size);
  hctx.fillStyle = '#181818';
  hctx.fillRect(0, 0, size, size);

  let seed = 1337;
  const rand = () => {
    seed = (seed * 16807) % 2147483647;
    return (seed - 1) / 2147483646;
  };

  const rows = 8;
  const cols = 6;
  const cellH = size / rows;
  const cellW = size / cols;

  for (let r = 0; r < rows; r++) {
    const offset = r % 2 === 0 ? 0 : cellW * 0.5;
    for (let c = -1; c <= cols; c++) {
      const bx = c * cellW + offset + 3;
      const by = r * cellH + 3;
      const bw = cellW - 6;
      const bh = cellH - 6;

      const tone = 92 + Math.floor(rand() * 44);
      const warm = Math.floor(rand() * 14);
      actx.fillStyle = `rgb(${tone + warm},${tone + 4},${tone - 4})`;
      actx.beginPath();
      actx.roundRect(bx, by, bw, bh, 5);
      actx.fill();

      // Subtle micro grain inside each stone
      for (let g = 0; g < 18; g++) {
        const gv = tone - 20 + Math.floor(rand() * 40);
        actx.fillStyle = `rgba(${gv},${gv},${gv},0.45)`;
        actx.fillRect(bx + rand() * bw, by + rand() * bh, 2, 2);
      }

      // Rounded pillow height profile for deep POM parallax
      const hv = 185 + Math.floor(rand() * 55);
      const grad = hctx.createRadialGradient(bx + bw * 0.5, by + bh * 0.5, 2, bx + bw * 0.5, by + bh * 0.5, Math.max(bw, bh) * 0.65);
      grad.addColorStop(0, `rgb(${hv},${hv},${hv})`);
      grad.addColorStop(0.75, `rgb(${Math.round(hv * 0.78)},${Math.round(hv * 0.78)},${Math.round(hv * 0.78)})`);
      grad.addColorStop(1, 'rgb(30,30,30)');
      hctx.fillStyle = grad;
      hctx.beginPath();
      hctx.roundRect(bx, by, bw, bh, 5);
      hctx.fill();
    }
  }

  // Build tangent-space normal map from height canvas
  const hData = hctx.getImageData(0, 0, size, size).data;
  const nc = document.createElement('canvas');
  nc.width = size;
  nc.height = size;
  const nctx = nc.getContext('2d')!;
  const nImg = nctx.createImageData(size, size);
  const sampleH = (x: number, y: number) => hData[(((y + size) % size) * size + ((x + size) % size)) * 4] / 255;

  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const dX = (sampleH(x + 1, y) - sampleH(x - 1, y)) * 3.2;
      const dY = (sampleH(x, y + 1) - sampleH(x, y - 1)) * 3.2;
      const len = Math.hypot(-dX, -dY, 1) || 1;
      const idx = (y * size + x) * 4;
      nImg.data[idx] = Math.round(((-dX / len) * 0.5 + 0.5) * 255);
      nImg.data[idx + 1] = Math.round(((-dY / len) * 0.5 + 0.5) * 255);
      nImg.data[idx + 2] = Math.round(((1 / len) * 0.5 + 0.5) * 255);
      nImg.data[idx + 3] = 255;
    }
  }
  nctx.putImageData(nImg, 0, 0);

  const map = new THREE.CanvasTexture(ac);
  const heightMap = new THREE.CanvasTexture(hc);
  const normalMap = new THREE.CanvasTexture(nc);
  for (const t of [map, heightMap, normalMap]) {
    t.wrapS = THREE.RepeatWrapping;
    t.wrapT = THREE.RepeatWrapping;
    t.repeat.set(6, 18);
    t.anisotropy = 8;
  }
  map.colorSpace = THREE.SRGBColorSpace;

  return {
    map,
    heightMap,
    normalMap,
    dispose: () => {
      map.dispose();
      heightMap.dispose();
      normalMap.dispose();
    },
  };
}

/**
 * Raymarched Parallax Occlusion Mapping (POM) ShaderMaterial.
 * Gives cobblestone/stone pit plazas true 3D depth relief as the camera moves.
 */
export function createParallaxOcclusionMaterial(
  map: THREE.Texture,
  heightMap: THREE.Texture,
  normalMap: THREE.Texture,
  sunDir: THREE.Vector3
): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    uniforms: {
      uMap: { value: map },
      uHeightMap: { value: heightMap },
      uNormalMap: { value: normalMap },
      uSunDir: { value: sunDir.clone().normalize() },
      uHeightScale: { value: 0.048 },
      uRepeat: { value: new THREE.Vector2(6, 18) },
    },
    vertexShader: `
      varying vec2 vUv;
      varying vec3 vWorldPos;
      varying vec3 vWorldNormal;
      void main() {
        vUv = uv;
        vec4 wp = modelMatrix * vec4(position, 1.0);
        vWorldPos = wp.xyz;
        vWorldNormal = normalize(mat3(modelMatrix) * normal);
        gl_Position = projectionMatrix * viewMatrix * wp;
      }
    `,
    fragmentShader: `
      uniform sampler2D uMap;
      uniform sampler2D uHeightMap;
      uniform sampler2D uNormalMap;
      uniform vec3 uSunDir;
      uniform float uHeightScale;
      uniform vec2 uRepeat;

      varying vec2 vUv;
      varying vec3 vWorldPos;
      varying vec3 vWorldNormal;

      vec2 parallaxOcclusionMap(vec2 uv, vec3 viewDirTS) {
        const float minLayers = 6.0;
        const float maxLayers = 14.0;
        float numLayers = mix(maxLayers, minLayers, abs(viewDirTS.z));
        float layerDepth = 1.0 / numLayers;
        float currentLayerDepth = 0.0;
        vec2 P = viewDirTS.xy / max(viewDirTS.z, 0.18) * uHeightScale;
        vec2 deltaUv = P / numLayers;

        vec2 currentUv = uv;
        float currentDepth = 1.0 - texture2D(uHeightMap, currentUv).r;

        for (int i = 0; i < 14; i++) {
          if (currentLayerDepth >= currentDepth) break;
          currentUv -= deltaUv;
          currentDepth = 1.0 - texture2D(uHeightMap, currentUv).r;
          currentLayerDepth += layerDepth;
        }

        // Linear interpolation between last two steps for silky depth
        vec2 prevUv = currentUv + deltaUv;
        float afterDepth = currentDepth - currentLayerDepth;
        float beforeDepth = (1.0 - texture2D(uHeightMap, prevUv).r) - currentLayerDepth + layerDepth;
        float weight = afterDepth / (afterDepth - beforeDepth + 0.0001);
        return mix(currentUv, prevUv, clamp(weight, 0.0, 1.0));
      }

      void main() {
        vec3 N = normalize(vWorldNormal);
        vec3 T = normalize(vec3(1.0, 0.0, 0.0));
        vec3 B = normalize(cross(N, T));
        mat3 TBN = mat3(T, B, N);

        vec3 viewWorld = normalize(cameraPosition - vWorldPos);
        vec3 viewTS = normalize(vec3(dot(viewWorld, T), dot(viewWorld, B), dot(viewWorld, N)));

        vec2 pomUv = parallaxOcclusionMap(vUv * uRepeat, viewTS);
        vec3 albedo = texture2D(uMap, pomUv).rgb;
        vec3 nTS = texture2D(uNormalMap, pomUv).rgb * 2.0 - 1.0;
        vec3 normalW = normalize(TBN * nTS);

        float diff = max(dot(normalW, uSunDir), 0.0);
        vec3 H = normalize(uSunDir + viewWorld);
        float spec = pow(max(dot(normalW, H), 0.0), 42.0) * 0.32;
        float ao = mix(0.62, 1.0, texture2D(uHeightMap, pomUv).r);

        vec3 ambient = albedo * vec3(0.42, 0.48, 0.56) * ao;
        vec3 direct = (albedo * diff * vec3(1.05, 0.94, 0.8) + vec3(spec) * vec3(1.0, 0.92, 0.78)) * ao;
        gl_FragColor = vec4(ambient + direct, 1.0);
      }
    `,
  });
}

/**
 * Interactive Water Ripple Simulation ShaderMaterial:
 * Combines continuous wind-driven surface ripples, sun Fresnel glints,
 * and dynamic expanding concentric ring ripples from passing cars.
 */
export function createWaterRippleMaterial(sunDir: THREE.Vector3): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    transparent: true,
    uniforms: {
      uTime: { value: 0 },
      uSunDir: { value: sunDir.clone().normalize() },
      uSkyColor: { value: new THREE.Color('#7aaee0') },
      uDeepColor: { value: new THREE.Color('#0f3854') },
      uShallowColor: { value: new THREE.Color('#227093') },
      uRipplePos: { value: [new THREE.Vector2(82, 16), new THREE.Vector2(90, 22), new THREE.Vector2(74, 12), new THREE.Vector2(84, 8)] },
      uRipplePhase: { value: [0.0, 1.3, 2.7, 4.1] },
    },
    vertexShader: `
      uniform float uTime;
      varying vec2 vUv;
      varying vec3 vWorldPos;
      void main() {
        vUv = uv;
        vec4 wp = modelMatrix * vec4(position, 1.0);
        // Subtle live wave displacement
        wp.y += sin(wp.x * 0.22 + uTime * 1.4) * 0.08 + cos(wp.z * 0.18 - uTime * 1.1) * 0.06;
        vWorldPos = wp.xyz;
        gl_Position = projectionMatrix * viewMatrix * wp;
      }
    `,
    fragmentShader: `
      uniform float uTime;
      uniform vec3 uSunDir;
      uniform vec3 uSkyColor;
      uniform vec3 uDeepColor;
      uniform vec3 uShallowColor;
      uniform vec2 uRipplePos[4];
      uniform float uRipplePhase[4];
      varying vec2 vUv;
      varying vec3 vWorldPos;

      float waveHeight(vec2 p) {
        float h = 0.0;
        h += sin(p.x * 0.45 + uTime * 1.9) * 0.018;
        h += cos(p.y * 0.52 - uTime * 1.55) * 0.015;
        h += sin((p.x + p.y) * 0.85 + uTime * 2.4) * 0.009;
        // Expanding concentric ring ripples
        for (int i = 0; i < 4; i++) {
          float dist = length(p - uRipplePos[i]);
          float age = fract((uTime * 0.35 + uRipplePhase[i] * 0.25));
          float radius = age * 28.0;
          float ring = exp(-pow(dist - radius, 2.0) * 0.32) * (1.0 - age);
          h += sin((dist - radius) * 3.4) * ring * 0.095;
        }
        return h;
      }

      void main() {
        vec2 p = vWorldPos.xz;
        float eps = 0.35;
        float hL = waveHeight(p - vec2(eps, 0.0));
        float hR = waveHeight(p + vec2(eps, 0.0));
        float hD = waveHeight(p - vec2(0.0, eps));
        float hU = waveHeight(p + vec2(0.0, eps));
        vec3 N = normalize(vec3(hL - hR, 0.55, hD - hU));

        vec3 V = normalize(cameraPosition - vWorldPos);
        float fresnel = pow(1.0 - max(dot(N, V), 0.0), 3.2);
        vec3 H = normalize(uSunDir + V);
        float spec = pow(max(dot(N, H), 0.0), 120.0) * 2.2;

        float edgeDist = length(vUv - 0.5) * 2.0;
        vec3 waterCol = mix(uDeepColor, uShallowColor, smoothstep(0.35, 1.0, edgeDist));
        vec3 col = mix(waterCol, uSkyColor, clamp(fresnel * 0.88 + 0.12, 0.0, 1.0));
        col += vec3(1.0, 0.93, 0.78) * spec;

        gl_FragColor = vec4(col, 0.88);
      }
    `,
  });
}

/**
 * Heat Haze Distortion ShaderPass:
 * Subtle thermal shimmer rising across the lower horizon and intensified behind the car during Nitro Boost.
 */
export const HeatHazeShader = {
  uniforms: {
    tDiffuse: { value: null },
    uTime: { value: 0 },
    uStrength: { value: 0.0 },
  },
  vertexShader: `
    varying vec2 vUv;
    void main() {
      vUv = uv;
      gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
    }
  `,
  fragmentShader: `
    uniform sampler2D tDiffuse;
    uniform float uTime;
    uniform float uStrength;
    varying vec2 vUv;
    void main() {
      if (uStrength < 0.0001) {
        gl_FragColor = texture2D(tDiffuse, vUv);
        return;
      }
      // Localized behind car exhaust (lower center) + faint distant horizon heat band
      vec2 exhaustCenter = vec2(0.5, 0.24);
      float exhaustMask = exp(-dot(vUv - exhaustCenter, vUv - exhaustCenter) * 14.0);
      float horizonMask = exp(-pow((vUv.y - 0.58) * 6.5, 2.0)) * 0.32;
      float mask = clamp(exhaustMask + horizonMask, 0.0, 1.0);

      float waveX = sin(vUv.y * 62.0 - uTime * 11.0 + vUv.x * 18.0) * 0.0042;
      float waveY = cos(vUv.x * 48.0 - uTime * 9.0) * 0.0024;
      vec2 distortedUv = clamp(vUv + vec2(waveX, waveY) * mask * uStrength, 0.001, 0.999);
      gl_FragColor = texture2D(tDiffuse, distortedUv);
    }
  `,
};

/**
 * Screen-Space Radial God Rays (Crepuscular Sun Scatter) ShaderPass:
 * Gently illuminates rays radiating outward from the projected sun screen position.
 */
export const GodRaysScreenShader = {
  uniforms: {
    tDiffuse: { value: null },
    uSunScreen: { value: new THREE.Vector2(0.75, 0.78) },
    uIntensity: { value: 0.16 },
    uRayColor: { value: new THREE.Color('#ffe2b0') },
  },
  vertexShader: `
    varying vec2 vUv;
    void main() {
      vUv = uv;
      gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
    }
  `,
  fragmentShader: `
    uniform sampler2D tDiffuse;
    uniform vec2 uSunScreen;
    uniform float uIntensity;
    uniform vec3 uRayColor;
    varying vec2 vUv;
    void main() {
      vec4 base = texture2D(tDiffuse, vUv);
      if (uIntensity < 0.005) {
        gl_FragColor = base;
        return;
      }
      vec2 delta = (vUv - uSunScreen) * 0.045;
      vec2 coord = vUv;
      float illum = 0.0;
      float weight = 1.0;
      for (int i = 0; i < 8; i++) {
        coord -= delta;
        vec3 s = texture2D(tDiffuse, clamp(coord, 0.001, 0.999)).rgb;
        float bright = max(dot(s, vec3(0.299, 0.587, 0.114)) - 0.62, 0.0);
        illum += bright * weight;
        weight *= 0.84;
      }
      float sunDist = length(vUv - uSunScreen);
      float radialFade = exp(-sunDist * 1.45);
      vec3 rays = uRayColor * illum * radialFade * uIntensity;
      gl_FragColor = vec4(base.rgb + rays, base.a);
    }
  `,
};

/**
 * Velocity-Weighted Speed / Per-Object Motion Blur ShaderPass:
 * Keeps the player car in the lower-center crisp while smoothly streaking
 * surrounding road & trackside objects radially during high speed and Nitro Boost.
 */
export const SpeedMotionBlurShader = {
  uniforms: {
    tDiffuse: { value: null },
    uBlurAmount: { value: 0.0 },
  },
  vertexShader: `
    varying vec2 vUv;
    void main() {
      vUv = uv;
      gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
    }
  `,
  fragmentShader: `
    uniform sampler2D tDiffuse;
    uniform float uBlurAmount;
    varying vec2 vUv;
    void main() {
      if (uBlurAmount < 0.001) {
        gl_FragColor = texture2D(tDiffuse, vUv);
        return;
      }
      vec2 center = vec2(0.5, 0.36);
      vec2 dir = vUv - center;
      float dist = length(dir);
      // Protect center car silhouette so hero car stays razor-sharp!
      float edgeMask = smoothstep(0.18, 0.68, dist);
      vec2 stepUv = dir * uBlurAmount * edgeMask * 0.022;

      vec3 acc = vec3(0.0);
      acc += texture2D(tDiffuse, vUv).rgb * 0.32;
      acc += texture2D(tDiffuse, clamp(vUv - stepUv * 0.5, 0.001, 0.999)).rgb * 0.24;
      acc += texture2D(tDiffuse, clamp(vUv - stepUv * 1.0, 0.001, 0.999)).rgb * 0.20;
      acc += texture2D(tDiffuse, clamp(vUv - stepUv * 1.5, 0.001, 0.999)).rgb * 0.14;
      acc += texture2D(tDiffuse, clamp(vUv - stepUv * 2.0, 0.001, 0.999)).rgb * 0.10;
      gl_FragColor = vec4(acc, 1.0);
    }
  `,
};
