import * as THREE from 'three';
import { Reflector } from 'three/examples/jsm/objects/Reflector.js';
import { PickupRuntimeState, SkillType, TrackDefinition, TrackSample } from '@apex-grid/shared';
import { GOLDEN_HOUR_SUN_DIR } from './hdri';
import {
  createCobblestonePOMTextures,
  createParallaxOcclusionMaterial,
  createWaterRippleMaterial,
} from './shaders';
import { createSmokeParticleTexture, createSparkParticleTexture, TrackTextureSet } from './textures';

export interface TrackEnvironment {
  group: THREE.Group;
  countdownLights: THREE.MeshStandardMaterial[];
  particleSystem: ParticleSystem;
  setCountdownLights: (remainingMs: number, phase: string) => void;
  setReflectionsEnabled: (enabled: boolean) => void;
  syncPickups: (pickups: PickupRuntimeState[] | undefined, timeSec: number) => void;
  updateAtmosphere: (timeSec: number, cameraPos: THREE.Vector3) => void;
  dispose: () => void;
}

interface Particle {
  active: boolean;
  pos: THREE.Vector3;
  vel: THREE.Vector3;
  life: number;
  maxLife: number;
  size: number;
  kind: 'smoke' | 'dust' | 'spark' | 'exhaust';
}

export class ParticleSystem {
  readonly group = new THREE.Group();
  private particles: Particle[] = [];
  private maxSmoke = 260;
  private maxSparks = 110;
  private maxExhaust = 60;
  private moteCount = 140;

  private smokeGeo: THREE.BufferGeometry;
  private smokeMat: THREE.PointsMaterial;
  private smokePoints: THREE.Points;

  private sparkGeo: THREE.BufferGeometry;
  private sparkMat: THREE.PointsMaterial;
  private sparkPoints: THREE.Points;

  private exhaustGeo: THREE.BufferGeometry;
  private exhaustMat: THREE.PointsMaterial;
  private exhaustPoints: THREE.Points;

  private moteGeo: THREE.BufferGeometry;
  private moteMat: THREE.PointsMaterial;
  private motePoints: THREE.Points;
  private moteBasePositions: Float32Array;

  private smokeTex: THREE.CanvasTexture;
  private sparkTex: THREE.CanvasTexture;

  constructor() {
    this.smokeTex = createSmokeParticleTexture();
    this.sparkTex = createSparkParticleTexture();

    // 1. Tire Smoke & Off-Track Gravel Dust
    this.smokeGeo = new THREE.BufferGeometry();
    this.smokeGeo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(this.maxSmoke * 3), 3));
    this.smokeGeo.setAttribute('color', new THREE.BufferAttribute(new Float32Array(this.maxSmoke * 3), 3));
    this.smokeMat = new THREE.PointsMaterial({
      size: 2.5,
      map: this.smokeTex,
      transparent: true,
      opacity: 0.48,
      depthWrite: false,
      vertexColors: true,
      sizeAttenuation: true,
    });
    this.smokePoints = new THREE.Points(this.smokeGeo, this.smokeMat);
    this.smokePoints.frustumCulled = false;
    this.group.add(this.smokePoints);

    // 2. Collision Sparks (radial glowing additive sprites)
    this.sparkGeo = new THREE.BufferGeometry();
    this.sparkGeo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(this.maxSparks * 3), 3));
    this.sparkMat = new THREE.PointsMaterial({
      size: 0.65,
      map: this.sparkTex,
      color: 0xffd066,
      transparent: true,
      opacity: 0.98,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      sizeAttenuation: true,
    });
    this.sparkPoints = new THREE.Points(this.sparkGeo, this.sparkMat);
    this.sparkPoints.frustumCulled = false;
    this.group.add(this.sparkPoints);

    // 3. Exhaust Backfire / Flame Pops
    this.exhaustGeo = new THREE.BufferGeometry();
    this.exhaustGeo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(this.maxExhaust * 3), 3));
    this.exhaustMat = new THREE.PointsMaterial({
      size: 0.72,
      map: this.sparkTex,
      color: 0xff7b29,
      transparent: true,
      opacity: 0.92,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      sizeAttenuation: true,
    });
    this.exhaustPoints = new THREE.Points(this.exhaustGeo, this.exhaustMat);
    this.exhaustPoints.frustumCulled = false;
    this.group.add(this.exhaustPoints);

    // 4. Floating Golden Sunlit Atmospheric Dust Motes
    this.moteGeo = new THREE.BufferGeometry();
    const motePositions = new Float32Array(this.moteCount * 3);
    this.moteBasePositions = new Float32Array(this.moteCount * 3);
    for (let i = 0; i < this.moteCount; i++) {
      const mx = (Math.random() - 0.5) * 90;
      const my = 0.8 + Math.random() * 16;
      const mz = (Math.random() - 0.5) * 90;
      motePositions[i * 3] = mx;
      motePositions[i * 3 + 1] = my;
      motePositions[i * 3 + 2] = mz;
      this.moteBasePositions[i * 3] = mx;
      this.moteBasePositions[i * 3 + 1] = my;
      this.moteBasePositions[i * 3 + 2] = mz;
    }
    this.moteGeo.setAttribute('position', new THREE.BufferAttribute(motePositions, 3));
    this.moteMat = new THREE.PointsMaterial({
      size: 0.34,
      map: this.sparkTex,
      color: 0xffe8b8,
      transparent: true,
      opacity: 0.34,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      sizeAttenuation: true,
    });
    this.motePoints = new THREE.Points(this.moteGeo, this.moteMat);
    this.motePoints.frustumCulled = false;
    this.group.add(this.motePoints);

    for (let i = 0; i < this.maxSmoke; i++) {
      this.particles.push({ active: false, pos: new THREE.Vector3(), vel: new THREE.Vector3(), life: 0, maxLife: 1, size: 1, kind: 'smoke' });
    }
    for (let i = 0; i < this.maxSparks; i++) {
      this.particles.push({ active: false, pos: new THREE.Vector3(), vel: new THREE.Vector3(), life: 0, maxLife: 0.4, size: 0.5, kind: 'spark' });
    }
    for (let i = 0; i < this.maxExhaust; i++) {
      this.particles.push({ active: false, pos: new THREE.Vector3(), vel: new THREE.Vector3(), life: 0, maxLife: 0.16, size: 0.5, kind: 'exhaust' });
    }
  }

  emitSmoke(x: number, y: number, z: number, vx: number, vz: number, isDust = false): void {
    for (let i = 0; i < this.maxSmoke; i++) {
      const p = this.particles[i];
      if (!p.active) {
        p.active = true;
        p.kind = isDust ? 'dust' : 'smoke';
        p.pos.set(x + (Math.random() - 0.5) * 0.7, y + 0.2, z + (Math.random() - 0.5) * 0.7);
        p.vel.set(vx * 0.12 + (Math.random() - 0.5) * 1.8, 0.9 + Math.random() * 1.5, vz * 0.12 + (Math.random() - 0.5) * 1.8);
        p.life = 0;
        p.maxLife = isDust ? 0.7 + Math.random() * 0.4 : 0.8 + Math.random() * 0.5;
        return;
      }
    }
  }

  emitSparks(x: number, y: number, z: number, count = 10): void {
    let spawned = 0;
    const start = this.maxSmoke;
    const end = start + this.maxSparks;
    for (let i = start; i < end && spawned < count; i++) {
      const p = this.particles[i];
      if (!p.active) {
        p.active = true;
        p.kind = 'spark';
        p.pos.set(x + (Math.random() - 0.5) * 0.4, y + 0.45, z + (Math.random() - 0.5) * 0.4);
        p.vel.set((Math.random() - 0.5) * 13, 3.0 + Math.random() * 6.5, (Math.random() - 0.5) * 13);
        p.life = 0;
        p.maxLife = 0.26 + Math.random() * 0.3;
        spawned++;
      }
    }
  }

  emitExhaustPop(x: number, y: number, z: number, vx: number, vz: number): void {
    const start = this.maxSmoke + this.maxSparks;
    for (let i = start; i < this.particles.length; i++) {
      const p = this.particles[i];
      if (!p.active) {
        p.active = true;
        p.kind = 'exhaust';
        p.pos.set(x, y + 0.28, z);
        p.vel.set(-vx * 0.15 + (Math.random() - 0.5) * 0.6, 0.35 + Math.random() * 0.5, -vz * 0.15 + (Math.random() - 0.5) * 0.6);
        p.life = 0;
        p.maxLife = 0.12 + Math.random() * 0.08;
        return;
      }
    }
  }

  update(dt: number, timeSec = 0, cameraPos?: THREE.Vector3): void {
    const smokePos = this.smokeGeo.getAttribute('position') as THREE.BufferAttribute;
    const smokeCol = this.smokeGeo.getAttribute('color') as THREE.BufferAttribute;
    const sparkPos = this.sparkGeo.getAttribute('position') as THREE.BufferAttribute;
    const exhaustPos = this.exhaustGeo.getAttribute('position') as THREE.BufferAttribute;

    for (let i = 0; i < this.maxSmoke; i++) {
      const p = this.particles[i];
      if (!p.active) {
        smokePos.setXYZ(i, 0, -500, 0);
        smokeCol.setXYZ(i, 0, 0, 0);
        continue;
      }
      p.life += dt;
      if (p.life >= p.maxLife) {
        p.active = false;
        smokePos.setXYZ(i, 0, -500, 0);
        continue;
      }
      p.pos.addScaledVector(p.vel, dt);
      p.vel.multiplyScalar(0.955);
      p.vel.y += 0.35 * dt;
      const fade = 1 - p.life / p.maxLife;
      smokePos.setXYZ(i, p.pos.x, p.pos.y, p.pos.z);
      if (p.kind === 'dust') {
        smokeCol.setXYZ(i, 0.78 * fade, 0.66 * fade, 0.5 * fade);
      } else {
        smokeCol.setXYZ(i, 0.94 * fade, 0.95 * fade, 0.98 * fade);
      }
    }

    const sparkStart = this.maxSmoke;
    for (let j = 0; j < this.maxSparks; j++) {
      const p = this.particles[sparkStart + j];
      if (!p.active) {
        sparkPos.setXYZ(j, 0, -500, 0);
        continue;
      }
      p.life += dt;
      if (p.life >= p.maxLife) {
        p.active = false;
        sparkPos.setXYZ(j, 0, -500, 0);
        continue;
      }
      p.vel.y -= 16 * dt;
      p.pos.addScaledVector(p.vel, dt);
      // Bounce gently off ground plane
      if (p.pos.y < 0.08 && p.vel.y < 0) {
        p.pos.y = 0.08;
        p.vel.y *= -0.45;
        p.vel.x *= 0.8;
        p.vel.z *= 0.8;
      }
      sparkPos.setXYZ(j, p.pos.x, p.pos.y, p.pos.z);
    }

    const exStart = this.maxSmoke + this.maxSparks;
    for (let k = 0; k < this.maxExhaust; k++) {
      const p = this.particles[exStart + k];
      if (!p.active) {
        exhaustPos.setXYZ(k, 0, -500, 0);
        continue;
      }
      p.life += dt;
      if (p.life >= p.maxLife) {
        p.active = false;
        exhaustPos.setXYZ(k, 0, -500, 0);
        continue;
      }
      p.pos.addScaledVector(p.vel, dt);
      exhaustPos.setXYZ(k, p.pos.x, p.pos.y, p.pos.z);
    }

    // Drift golden sunlit dust motes gently around the camera volume
    if (cameraPos) {
      const motePos = this.moteGeo.getAttribute('position') as THREE.BufferAttribute;
      for (let m = 0; m < this.moteCount; m++) {
        const bx = this.moteBasePositions[m * 3];
        const by = this.moteBasePositions[m * 3 + 1];
        const bz = this.moteBasePositions[m * 3 + 2];
        const px = cameraPos.x + bx + Math.sin(timeSec * 0.35 + m * 1.7) * 2.4;
        const py = Math.max(0.6, by + Math.cos(timeSec * 0.28 + m * 0.9) * 1.1);
        const pz = cameraPos.z + bz + Math.cos(timeSec * 0.32 + m * 1.3) * 2.4;
        motePos.setXYZ(m, px, py, pz);
      }
      motePos.needsUpdate = true;
    }

    smokePos.needsUpdate = true;
    smokeCol.needsUpdate = true;
    sparkPos.needsUpdate = true;
    exhaustPos.needsUpdate = true;
  }

  dispose(): void {
    this.smokeGeo.dispose();
    this.smokeMat.dispose();
    this.sparkGeo.dispose();
    this.sparkMat.dispose();
    this.exhaustGeo.dispose();
    this.exhaustMat.dispose();
    this.moteGeo.dispose();
    this.moteMat.dispose();
    this.smokeTex.dispose();
    this.sparkTex.dispose();
  }
}

function buildRibbonGeometry(
  samples: TrackSample[],
  offsetLeft: (s: TrackSample) => number,
  offsetRight: (s: TrackSample) => number,
  yOffset: number,
  uvScaleV: number,
  uvRepeatU = 1
): THREE.BufferGeometry {
  const n = samples.length;
  const positions: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];

  for (let i = 0; i <= n; i++) {
    const s = samples[i % n];
    const dist = i === n ? samples[n - 1].distance + 6.5 : s.distance;
    const oL = offsetLeft(s);
    const oR = offsetRight(s);

    const lx = s.point.x + s.right.x * oL;
    const ly = s.point.y + s.right.y * oL + yOffset;
    const lz = s.point.z + s.right.z * oL;

    const rx = s.point.x + s.right.x * oR;
    const ry = s.point.y + s.right.y * oR + yOffset;
    const rz = s.point.z + s.right.z * oR;

    positions.push(lx, ly, lz, rx, ry, rz);
    const v = dist * uvScaleV;
    uvs.push(0, v, uvRepeatU, v);

    if (i < n) {
      const base = i * 2;
      // Right-handed track basis: tangent x worldUp = right (-X when heading +Z),
      // so (base, base+1, base+2) yields upward (+Y) front-facing normals.
      indices.push(base, base + 1, base + 2);
      indices.push(base + 1, base + 3, base + 2);
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

function createSkyDome(): THREE.Mesh {
  const skyGeo = new THREE.SphereGeometry(980, 36, 24);
  const skyMat = new THREE.ShaderMaterial({
    side: THREE.BackSide,
    depthWrite: false,
    uniforms: {
      topColor: { value: new THREE.Color('#21519c') },
      midColor: { value: new THREE.Color('#6ba1dc') },
      horizonColor: { value: new THREE.Color('#f0c89c') },
      groundColor: { value: new THREE.Color('#707e68') },
      sunDir: { value: GOLDEN_HOUR_SUN_DIR.clone() },
      sunColor: { value: new THREE.Color('#fff2cf') },
    },
    vertexShader: `
      varying vec3 vWorldPos;
      void main() {
        vec4 worldPos = modelMatrix * vec4(position, 1.0);
        vWorldPos = normalize(worldPos.xyz);
        gl_Position = projectionMatrix * viewMatrix * worldPos;
      }
    `,
    fragmentShader: `
      uniform vec3 topColor;
      uniform vec3 midColor;
      uniform vec3 horizonColor;
      uniform vec3 groundColor;
      uniform vec3 sunDir;
      uniform vec3 sunColor;
      varying vec3 vWorldPos;
      void main() {
        float h = vWorldPos.y;
        vec3 col;
        if (h >= 0.0) {
          vec3 lowMix = mix(horizonColor, midColor, smoothstep(0.0, 0.34, h));
          col = mix(lowMix, topColor, smoothstep(0.24, 0.92, h));
        } else {
          col = mix(horizonColor, groundColor, clamp(-h * 3.5, 0.0, 1.0));
        }
        float sunAmt = max(dot(vWorldPos, sunDir), 0.0);
        col += sunColor * pow(sunAmt, 220.0) * 1.9;
        col += sunColor * pow(sunAmt, 28.0) * 0.42;
        col += vec3(1.0, 0.78, 0.52) * pow(sunAmt, 5.0) * 0.22;
        gl_FragColor = vec4(col, 1.0);
      }
    `,
  });
  return new THREE.Mesh(skyGeo, skyMat);
}

/**
 * Builds subtle volumetric god-rays (light shafts) & drifting ground mist planes
 * using additive/translucent custom GLSL shaders.
 */
function createVolumetricFogSystem(): {
  group: THREE.Group;
  uniforms: { uTime: { value: number } };
  dispose: () => void;
} {
  const group = new THREE.Group();
  const uniforms = { uTime: { value: 0 } };
  const disposables: Array<{ dispose: () => void }> = [];

  // 1. Volumetric Golden-Hour God-Ray Shafts slanting from the sun over the start/finish gantry
  const rayMat = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide,
    uniforms: {
      uTime: uniforms.uTime,
      uColor: { value: new THREE.Color('#ffdca2') },
    },
    vertexShader: `
      varying vec2 vUv;
      varying vec3 vNormal;
      varying vec3 vViewDir;
      void main() {
        vUv = uv;
        vec4 mvPos = modelViewMatrix * vec4(position, 1.0);
        vNormal = normalize(normalMatrix * normal);
        vViewDir = normalize(-mvPos.xyz);
        gl_Position = projectionMatrix * mvPos;
      }
    `,
    fragmentShader: `
      uniform float uTime;
      uniform vec3 uColor;
      varying vec2 vUv;
      varying vec3 vNormal;
      varying vec3 vViewDir;
      void main() {
        float edgeFade = pow(abs(dot(vNormal, vViewDir)), 1.6);
        float verticalFade = smoothstep(0.0, 0.28, vUv.y) * smoothstep(1.0, 0.15, vUv.y);
        float shimmer = 0.85 + 0.15 * sin(uTime * 0.4 + vUv.y * 6.2831);
        float alpha = edgeFade * verticalFade * shimmer * 0.048;
        gl_FragColor = vec4(uColor * alpha, alpha);
      }
    `,
  });

  const shaftGeo = new THREE.CylinderGeometry(3.2, 18.0, 125, 16, 1, true);
  const shaftPositions = [
    new THREE.Vector3(24, 34, 18),
    new THREE.Vector3(-12, 38, -22),
    new THREE.Vector3(54, 42, -52),
    new THREE.Vector3(-24, 44, 64),
  ];

  // Align cones along sun vector
  const up = new THREE.Vector3(0, 1, 0);
  const q = new THREE.Quaternion().setFromUnitVectors(up, GOLDEN_HOUR_SUN_DIR);

  for (const pos of shaftPositions) {
    const shaft = new THREE.Mesh(shaftGeo, rayMat);
    shaft.position.copy(pos);
    shaft.quaternion.copy(q);
    group.add(shaft);
  }
  disposables.push(shaftGeo, rayMat);

  // 2. Drifting Valley Volumetric Mist / Haze Sheets (distant horizon atmosphere)
  const mistMat = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    uniforms: {
      uTime: uniforms.uTime,
      uColor: { value: new THREE.Color('#f4dec6') },
    },
    vertexShader: `
      varying vec2 vUv;
      void main() {
        vUv = uv;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: `
      uniform float uTime;
      uniform vec3 uColor;
      varying vec2 vUv;
      float hash(vec2 p) {
        return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453123);
      }
      float noise(vec2 p) {
        vec2 i = floor(p);
        vec2 f = fract(p);
        vec2 u = f * f * (3.0 - 2.0 * f);
        return mix(
          mix(hash(i + vec2(0.0, 0.0)), hash(i + vec2(1.0, 0.0)), u.x),
          mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), u.x),
          u.y
        );
      }
      void main() {
        vec2 centered = vUv - 0.5;
        float radial = 1.0 - smoothstep(0.18, 0.5, length(centered));
        vec2 flow = vUv * 4.5 + vec2(uTime * 0.015, uTime * 0.008);
        float n = noise(flow) * 0.65 + noise(flow * 2.1 + 3.4) * 0.35;
        float alpha = radial * smoothstep(0.28, 0.78, n) * 0.2;
        gl_FragColor = vec4(uColor, alpha);
      }
    `,
  });

  const mistGeo = new THREE.PlaneGeometry(340, 340);
  const mistLayers = [
    { x: 165, y: 12, z: 110, s: 1.35 },
    { x: -135, y: 16, z: 45, s: 1.25 },
    { x: 140, y: 19, z: -165, s: 1.45 },
    { x: 260, y: 24, z: -40, s: 1.5 },
  ];
  for (const l of mistLayers) {
    const m = new THREE.Mesh(mistGeo, mistMat);
    m.rotation.x = -Math.PI / 2;
    m.position.set(l.x, l.y, l.z);
    m.scale.setScalar(l.s);
    group.add(m);
  }
  disposables.push(mistGeo, mistMat);

  return {
    group,
    uniforms,
    dispose: () => {
      for (const d of disposables) d.dispose();
    },
  };
}

export function buildTrackEnvironment(
  track: TrackDefinition,
  textures: TrackTextureSet
): TrackEnvironment {
  const group = new THREE.Group();
  const disposables: Array<{ dispose: () => void }> = [];
  const reflectors: Reflector[] = [];
  const trackSamples = track.samples;

  // Sky dome aligned with HDRI sun direction
  const sky = createSkyDome();
  group.add(sky);

  // Volumetric fog god-rays & distant valley mist
  const volumetric = createVolumetricFogSystem();
  group.add(volumetric.group);

  // Soft sunlit clouds (high above circuit)
  const cloudMat = new THREE.MeshBasicMaterial({
    color: 0xfff5ea,
    transparent: true,
    opacity: 0.48,
    depthWrite: false,
  });
  const cloudGeo = new THREE.SphereGeometry(30, 12, 8);
  cloudGeo.scale(2.8, 0.34, 1.45);
  for (let i = 0; i < 16; i++) {
    const cloud = new THREE.Mesh(cloudGeo, cloudMat);
    const angle = (i / 16) * Math.PI * 2 + 0.3;
    const radius = 340 + (i % 3) * 140;
    cloud.position.set(140 + Math.cos(angle) * radius, 148 + (i % 4) * 22, Math.sin(angle) * radius);
    cloud.rotation.y = angle;
    group.add(cloud);
  }
  disposables.push(cloudGeo, cloudMat);

  // Rolling grass terrain plane sized for the expanded 4.2 km circuit
  const terrainGeo = new THREE.PlaneGeometry(1800, 1800, 112, 112);
  terrainGeo.rotateX(-Math.PI / 2);
  const tPos = terrainGeo.getAttribute('position') as THREE.BufferAttribute;
  for (let i = 0; i < tPos.count; i++) {
    const x = tPos.getX(i);
    const z = tPos.getZ(i);
    const worldX = x + 220;
    let bestD2 = Infinity;
    let bestY = 0;
    for (let k = 0; k < trackSamples.length; k += 4) {
      const sp = trackSamples[k].point;
      const dx = worldX - sp.x;
      const dz = z - sp.z;
      const d2 = dx * dx + dz * dz;
      if (d2 < bestD2) {
        bestD2 = d2;
        bestY = sp.y;
      }
    }
    const dist = Math.sqrt(bestD2);
    const rolling = Math.sin(worldX * 0.01) * Math.cos(z * 0.011) * 7.5 + Math.sin((worldX + z) * 0.006) * 5.2;
    const mountainFactor = Math.max(0, (dist - 210) / 310);
    const mountains = mountainFactor * mountainFactor * (46 + Math.abs(Math.sin(worldX * 0.012 + z * 0.009)) * 62);
    const blend = Math.min(1, Math.max(0, (dist - 26) / 68));
    const y = (bestY - 0.18) * (1 - blend) + (rolling + mountains - 2.0) * blend;
    tPos.setY(i, y);
  }
  terrainGeo.computeVertexNormals();
  const terrainMat = new THREE.MeshStandardMaterial({
    map: textures.grassMap,
    normalMap: textures.grassNormalMap,
    normalScale: new THREE.Vector2(0.85, 0.85),
    roughness: 0.94,
    metalness: 0.0,
    envMapIntensity: 0.72,
  });
  const terrain = new THREE.Mesh(terrainGeo, terrainMat);
  terrain.receiveShadow = true;
  terrain.position.x = 220;
  group.add(terrain);
  disposables.push(terrainGeo, terrainMat);

  // Asphalt road surface ribbon (full PBR with normal + roughness maps)
  const asphaltGeo = buildRibbonGeometry(
    trackSamples,
    (s) => -s.halfWidth,
    (s) => s.halfWidth,
    0.02,
    0.055
  );
  const asphaltMat = new THREE.MeshStandardMaterial({
    map: textures.asphaltMap,
    normalMap: textures.asphaltNormalMap,
    normalScale: new THREE.Vector2(0.85, 0.85),
    roughnessMap: textures.asphaltRoughnessMap,
    roughness: 0.82,
    metalness: 0.08,
    envMapIntensity: 1.15,
  });
  const asphalt = new THREE.Mesh(asphaltGeo, asphaltMat);
  asphalt.receiveShadow = true;
  group.add(asphalt);
  disposables.push(asphaltGeo, asphaltMat);

  // =========================================================================
  // PLANAR REFLECTIONS (Real-time Three.js Reflector)
  // 1) Wet-sheen reflective mirror strip along the Start/Finish showcase straight
  // 2) Coastal Mediterranean reflection lagoon beside the pit complex
  // =========================================================================
  const startS = trackSamples[0];
  const gridHeading = Math.atan2(startS.tangent.x, startS.tangent.z);

  const straightReflectorGeo = new THREE.PlaneGeometry(startS.halfWidth * 1.92, 54);
  const straightReflector = new Reflector(straightReflectorGeo, {
    clipBias: 0.004,
    textureWidth: 512,
    textureHeight: 512,
    color: 0x2c3440,
  });
  straightReflector.rotation.x = -Math.PI / 2;
  straightReflector.rotation.z = -gridHeading;
  straightReflector.position.set(startS.point.x, startS.point.y + 0.026, startS.point.z - 4);
  group.add(straightReflector);
  reflectors.push(straightReflector);

  // Subtle feathered wet-asphalt tint overlay so planar reflections blend seamlessly into the road
  const [maskCanvas, maskCtx] = (() => {
    const c = document.createElement('canvas');
    c.width = 64;
    c.height = 256;
    const ctx = c.getContext('2d')!;
    const grad = ctx.createLinearGradient(0, 0, 0, 256);
    grad.addColorStop(0.0, 'rgba(28,32,40,1.0)');
    grad.addColorStop(0.18, 'rgba(26,30,38,0.68)');
    grad.addColorStop(0.82, 'rgba(26,30,38,0.68)');
    grad.addColorStop(1.0, 'rgba(28,32,40,1.0)');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, 64, 256);
    return [c, ctx] as const;
  })();
  void maskCtx;
  const wetMaskTex = new THREE.CanvasTexture(maskCanvas);
  wetMaskTex.colorSpace = THREE.SRGBColorSpace;

  const wetOverlayGeo = new THREE.PlaneGeometry(startS.halfWidth * 1.94, 54.4);
  const wetOverlayMat = new THREE.MeshPhysicalMaterial({
    color: 0xffffff,
    map: wetMaskTex,
    roughness: 0.22,
    metalness: 0.08,
    transparent: true,
    opacity: 0.78,
    depthWrite: false,
    clearcoat: 0.9,
    clearcoatRoughness: 0.16,
    polygonOffset: true,
    polygonOffsetFactor: -1,
  });
  const wetOverlay = new THREE.Mesh(wetOverlayGeo, wetOverlayMat);
  wetOverlay.rotation.x = -Math.PI / 2;
  wetOverlay.rotation.z = -gridHeading;
  wetOverlay.position.set(startS.point.x, startS.point.y + 0.029, startS.point.z - 4);
  wetOverlay.receiveShadow = true;
  group.add(wetOverlay);
  disposables.push(straightReflectorGeo, wetOverlayGeo, wetOverlayMat, wetMaskTex);

  // =========================================================================
  // INTERACTIVE WATER RIPPLE SIMULATION LAGOON (GLSL multi-wave + concentric ripples)
  // =========================================================================
  const lagoonGeo = new THREE.CircleGeometry(62, 48);
  const rippleMat = createWaterRippleMaterial(GOLDEN_HOUR_SUN_DIR);
  const lagoon = new THREE.Mesh(lagoonGeo, rippleMat);
  lagoon.rotation.x = -Math.PI / 2;
  lagoon.position.set(112, 0.36, 20);
  group.add(lagoon);

  // Subtle stone rim around the lagoon
  const rimGeo = new THREE.RingGeometry(61.0, 64.2, 48);
  const rimMat = new THREE.MeshStandardMaterial({
    map: textures.concreteMap,
    normalMap: textures.concreteNormalMap,
    roughness: 0.85,
  });
  const lagoonRim = new THREE.Mesh(rimGeo, rimMat);
  lagoonRim.rotation.x = -Math.PI / 2;
  lagoonRim.position.set(112, 0.38, 20);
  lagoonRim.receiveShadow = true;
  group.add(lagoonRim);
  disposables.push(lagoonGeo, rippleMat, rimGeo, rimMat);

  // =========================================================================
  // PARALLAX OCCLUSION MAPPING (POM) COBBLESTONE PIT PLAZA APRON
  // =========================================================================
  const pomTextures = createCobblestonePOMTextures();
  const pomMat = createParallaxOcclusionMaterial(
    pomTextures.map,
    pomTextures.heightMap,
    pomTextures.normalMap,
    GOLDEN_HOUR_SUN_DIR
  );
  const pomPlazaGeo = new THREE.PlaneGeometry(16, 110);
  const pomPlaza = new THREE.Mesh(pomPlazaGeo, pomMat);
  pomPlaza.rotation.x = -Math.PI / 2;
  pomPlaza.position.set(22, 0.04, 10);
  group.add(pomPlaza);
  disposables.push(pomPlazaGeo, pomMat, pomTextures);

  // Red & white motorsport curbs PBR (left and right)
  const leftCurbGeo = buildRibbonGeometry(
    trackSamples,
    (s) => -s.halfWidth - s.curbWidth,
    (s) => -s.halfWidth + 0.05,
    0.05,
    0.22
  );
  const rightCurbGeo = buildRibbonGeometry(
    trackSamples,
    (s) => s.halfWidth - 0.05,
    (s) => s.halfWidth + s.curbWidth,
    0.05,
    0.22
  );
  const curbMat = new THREE.MeshStandardMaterial({
    map: textures.curbMap,
    normalMap: textures.curbNormalMap,
    normalScale: new THREE.Vector2(1.1, 1.1),
    roughnessMap: textures.curbRoughnessMap,
    roughness: 0.65,
    metalness: 0.06,
  });
  const leftCurb = new THREE.Mesh(leftCurbGeo, curbMat);
  const rightCurb = new THREE.Mesh(rightCurbGeo, curbMat);
  leftCurb.receiveShadow = true;
  rightCurb.receiveShadow = true;
  group.add(leftCurb, rightCurb);
  disposables.push(leftCurbGeo, rightCurbGeo, curbMat);

  // Gravel runoff strips PBR
  const leftGravelGeo = buildRibbonGeometry(
    trackSamples,
    (s) => -s.barrierOffset - 0.4,
    (s) => -s.halfWidth - s.curbWidth + 0.1,
    0.0,
    0.1
  );
  const rightGravelGeo = buildRibbonGeometry(
    trackSamples,
    (s) => s.halfWidth + s.curbWidth - 0.1,
    (s) => s.barrierOffset + 0.4,
    0.0,
    0.1
  );
  const gravelMat = new THREE.MeshStandardMaterial({
    map: textures.gravelMap,
    normalMap: textures.gravelNormalMap,
    normalScale: new THREE.Vector2(1.2, 1.2),
    roughness: 0.96,
    metalness: 0.0,
  });
  const leftGravel = new THREE.Mesh(leftGravelGeo, gravelMat);
  const rightGravel = new THREE.Mesh(rightGravelGeo, gravelMat);
  leftGravel.receiveShadow = true;
  rightGravel.receiveShadow = true;
  group.add(leftGravel, rightGravel);
  disposables.push(leftGravelGeo, rightGravelGeo, gravelMat);

  // Galvanized W-beam steel guardrails PBR
  const railMat = new THREE.MeshStandardMaterial({
    color: 0xd4dae2,
    normalMap: textures.guardrailNormalMap,
    normalScale: new THREE.Vector2(1.4, 1.4),
    roughnessMap: textures.guardrailRoughnessMap,
    metalness: 0.82,
    roughness: 0.34,
    side: THREE.DoubleSide,
    envMapIntensity: 1.45,
  });
  const concreteMat = new THREE.MeshStandardMaterial({
    map: textures.concreteMap,
    normalMap: textures.concreteNormalMap,
    normalScale: new THREE.Vector2(0.9, 0.9),
    roughness: 0.86,
    metalness: 0.05,
  });

  const buildBarrierWall = (side: -1 | 1) => {
    const positions: number[] = [];
    const uvs: number[] = [];
    const indices: number[] = [];
    const n = trackSamples.length;
    for (let i = 0; i <= n; i++) {
      const s = trackSamples[i % n];
      const lat = side * s.barrierOffset;
      const bx = s.point.x + s.right.x * lat;
      const by = s.point.y + s.right.y * lat;
      const bz = s.point.z + s.right.z * lat;
      positions.push(bx, by - 0.1, bz, bx, by + 1.12, bz);
      const u = (i / n) * 4;
      uvs.push(u, 0, u, 1);
      if (i < n) {
        const b = i * 2;
        if (side === 1) {
          indices.push(b, b + 1, b + 2, b + 1, b + 3, b + 2);
        } else {
          indices.push(b, b + 2, b + 1, b + 1, b + 2, b + 3);
        }
      }
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
    geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
    geo.setIndex(indices);
    geo.computeVertexNormals();
    const mesh = new THREE.Mesh(geo, railMat);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    group.add(mesh);
    disposables.push(geo);
  };
  buildBarrierWall(-1);
  buildBarrierWall(1);
  disposables.push(railMat, concreteMat);

  // Start/Finish checkered strip
  const finishGeo = new THREE.PlaneGeometry(startS.halfWidth * 2 - 0.4, 3.6);
  const finishMat = new THREE.MeshStandardMaterial({
    map: textures.finishLineMap,
    roughness: 0.58,
    metalness: 0.05,
    polygonOffset: true,
    polygonOffsetFactor: -2,
  });
  const finishStrip = new THREE.Mesh(finishGeo, finishMat);
  finishStrip.rotation.x = -Math.PI / 2;
  finishStrip.rotation.z = -gridHeading;
  finishStrip.position.set(startS.point.x, startS.point.y + 0.048, startS.point.z);
  finishStrip.receiveShadow = true;
  group.add(finishStrip);
  disposables.push(finishGeo, finishMat);

  // Starting grid box markings (7 slots)
  const gridMarkMat = new THREE.MeshBasicMaterial({ color: 0xf1f5f9, opacity: 0.85, transparent: true });
  const gridMarkGeo = new THREE.PlaneGeometry(2.6, 0.22);
  const gridSideGeo = new THREE.PlaneGeometry(0.18, 2.2);
  for (const slot of track.gridPositions) {
    const front = new THREE.Mesh(gridMarkGeo, gridMarkMat);
    front.rotation.x = -Math.PI / 2;
    front.rotation.z = -slot.heading;
    front.position.set(slot.x + Math.sin(slot.heading) * 2.1, slot.y + 0.048, slot.z + Math.cos(slot.heading) * 2.1);
    group.add(front);

    for (const s of [-1, 1]) {
      const sideLine = new THREE.Mesh(gridSideGeo, gridMarkMat);
      sideLine.rotation.x = -Math.PI / 2;
      sideLine.rotation.z = -slot.heading;
      sideLine.position.set(
        slot.x + Math.sin(slot.heading) * 1.1 + Math.cos(slot.heading) * (s * 1.25),
        slot.y + 0.048,
        slot.z + Math.cos(slot.heading) * 1.1 - Math.sin(slot.heading) * (s * 1.25)
      );
      group.add(sideLine);
    }
  }
  disposables.push(gridMarkGeo, gridSideGeo, gridMarkMat);

  // Start/Finish Gantry + interactive 5-light countdown array
  const gantry = new THREE.Group();
  gantry.position.set(startS.point.x, startS.point.y, startS.point.z);
  gantry.rotation.y = gridHeading;

  const span = startS.halfWidth * 2 + 6.5;
  const pillarMat = new THREE.MeshStandardMaterial({ color: 0x1c222a, metalness: 0.68, roughness: 0.36 });
  const pillarGeo = new THREE.BoxGeometry(1.1, 10.6, 1.1);
  for (const side of [-1, 1]) {
    const pillar = new THREE.Mesh(pillarGeo, pillarMat);
    pillar.position.set(side * (span * 0.5), 5.3, 0);
    pillar.castShadow = true;
    pillar.receiveShadow = true;
    gantry.add(pillar);
  }
  const beamGeo = new THREE.BoxGeometry(span + 1.2, 1.7, 1.6);
  const beam = new THREE.Mesh(beamGeo, pillarMat);
  beam.position.set(0, 10.4, 0);
  beam.castShadow = true;
  gantry.add(beam);

  const bannerAccentGeo = new THREE.BoxGeometry(span - 1.2, 0.28, 1.7);
  const bannerAccentMat = new THREE.MeshStandardMaterial({ color: 0xe11d48, emissive: 0xbe123c, emissiveIntensity: 0.75 });
  const bannerAccent = new THREE.Mesh(bannerAccentGeo, bannerAccentMat);
  bannerAccent.position.set(0, 11.3, 0);
  gantry.add(bannerAccent);

  const countdownLights: THREE.MeshStandardMaterial[] = [];
  const lightGeo = new THREE.CircleGeometry(0.42, 20);
  for (let i = 0; i < 5; i++) {
    const mat = new THREE.MeshStandardMaterial({
      color: 0x262930,
      emissive: 0x000000,
      emissiveIntensity: 0,
      roughness: 0.2,
    });
    countdownLights.push(mat);
    const lx = (i - 2) * 1.35;
    for (const face of [-1, 1]) {
      const lamp = new THREE.Mesh(lightGeo, mat);
      lamp.position.set(lx, 10.35, face * 0.86);
      if (face === -1) lamp.rotation.y = Math.PI;
      gantry.add(lamp);
    }
  }
  group.add(gantry);
  disposables.push(pillarGeo, pillarMat, beamGeo, bannerAccentGeo, bannerAccentMat, lightGeo, ...countdownLights);

  // Spectator Grandstands along main straight
  const buildGrandstand = (x: number, y: number, z: number, rotY: number, lengthM = 58) => {
    const stand = new THREE.Group();
    stand.position.set(x, y, z);
    stand.rotation.y = rotY;

    const base = new THREE.Mesh(new THREE.BoxGeometry(lengthM, 6.2, 12), concreteMat);
    base.position.set(0, 3.1, 0);
    base.castShadow = true;
    base.receiveShadow = true;
    stand.add(base);

    const seatColors = [0xd9262e, 0x1e63d6, 0xe8edf2, 0xf59e0b, 0x334155];
    for (let r = 0; r < 5; r++) {
      const tier = new THREE.Mesh(
        new THREE.BoxGeometry(lengthM - 1.5, 0.9, 1.8),
        new THREE.MeshStandardMaterial({ color: seatColors[r % seatColors.length], roughness: 0.72 })
      );
      tier.position.set(0, 1.4 + r * 1.05, 4.4 - r * 1.85);
      tier.receiveShadow = true;
      stand.add(tier);
    }

    const roof = new THREE.Mesh(
      new THREE.BoxGeometry(lengthM + 2, 0.45, 14.5),
      new THREE.MeshStandardMaterial({ color: 0xe6ecf2, metalness: 0.42, roughness: 0.34 })
    );
    roof.position.set(0, 11.2, 1.0);
    roof.rotation.x = 0.08;
    roof.castShadow = true;
    stand.add(roof);

    for (let c = -2; c <= 2; c++) {
      const col = new THREE.Mesh(new THREE.BoxGeometry(0.6, 11.2, 0.6), pillarMat);
      col.position.set(c * (lengthM * 0.22), 5.6, -5.2);
      stand.add(col);
    }
    group.add(stand);
  };

  buildGrandstand(-29, 0, -28, Math.PI / 2, 64);
  buildGrandstand(-29, 0, 48, Math.PI / 2, 54);

  // Pit garage complex on opposite side of straight
  const pitBuilding = new THREE.Mesh(
    new THREE.BoxGeometry(14, 7.5, 92),
    new THREE.MeshStandardMaterial({
      color: 0x262d38,
      normalMap: textures.concreteNormalMap,
      roughness: 0.48,
      metalness: 0.42,
    })
  );
  pitBuilding.position.set(31, 3.75, 10);
  pitBuilding.castShadow = true;
  pitBuilding.receiveShadow = true;
  group.add(pitBuilding);

  const pitTrim = new THREE.Mesh(
    new THREE.BoxGeometry(14.4, 0.55, 92.6),
    new THREE.MeshStandardMaterial({ color: 0xe11d48, emissive: 0x9f1239, emissiveIntensity: 0.45, roughness: 0.3 })
  );
  pitTrim.position.set(31, 7.55, 10);
  group.add(pitTrim);

  // =========================================================================
  // PROCEDURAL INSTANCING (Trees, Shrubs, Photogrammetry Boulders, Turn Chevrons)
  // =========================================================================
  const treeCount = 420;
  const trunkGeo = new THREE.CylinderGeometry(0.28, 0.44, 3.2, 7);
  const trunkMat = new THREE.MeshStandardMaterial({ color: 0x5c4033, roughness: 0.95 });
  const crownGeo = new THREE.ConeGeometry(2.6, 7.6, 8);
  const crownMat = new THREE.MeshStandardMaterial({ color: 0x2f5e28, roughness: 0.86 });

  const trunks = new THREE.InstancedMesh(trunkGeo, trunkMat, treeCount);
  const crowns = new THREE.InstancedMesh(crownGeo, crownMat, treeCount);
  trunks.castShadow = true;
  crowns.castShadow = true;
  crowns.receiveShadow = true;

  const dummy = new THREE.Object3D();
  const crownColor = new THREE.Color();
  let placed = 0;
  for (let i = 0; i < trackSamples.length && placed < treeCount; i++) {
    const s = trackSamples[i];
    const side = placed % 2 === 0 ? 1 : -1;
    const dist = s.barrierOffset + 12 + ((i * 23) % 68);
    const tx = s.point.x + s.right.x * (side * dist);
    const tz = s.point.z + s.right.z * (side * dist);
    if (tx > -48 && tx < 50 && tz > -95 && tz < 105) continue;
    if (Math.hypot(tx - 112, tz - 20) < 68) continue;

    const scale = 0.82 + ((placed * 37) % 100) / 130;
    const baseY = s.point.y - 0.5;

    dummy.position.set(tx, baseY + 1.5 * scale, tz);
    dummy.scale.set(scale, scale, scale);
    dummy.rotation.y = placed * 1.1;
    dummy.updateMatrix();
    trunks.setMatrixAt(placed, dummy.matrix);

    dummy.position.set(tx, baseY + 5.7 * scale, tz);
    dummy.scale.set(scale, scale * (0.9 + (placed % 3) * 0.24), scale);
    dummy.updateMatrix();
    crowns.setMatrixAt(placed, dummy.matrix);

    crownColor.setHSL(0.27 + ((placed * 13) % 10) * 0.009, 0.44, 0.23 + ((placed * 7) % 10) * 0.013);
    crowns.setColorAt(placed, crownColor);
    placed++;
  }
  trunks.count = placed;
  crowns.count = placed;
  trunks.instanceMatrix.needsUpdate = true;
  crowns.instanceMatrix.needsUpdate = true;
  if (crowns.instanceColor) crowns.instanceColor.needsUpdate = true;
  group.add(trunks, crowns);
  disposables.push(trunkGeo, trunkMat, crownGeo, crownMat);

  // Instanced faceted limestone boulders / cliff rocks
  const rockCount = 160;
  const rockGeo = new THREE.DodecahedronGeometry(1.4, 1);
  const rockPos = rockGeo.getAttribute('position') as THREE.BufferAttribute;
  for (let i = 0; i < rockPos.count; i++) {
    const rx = rockPos.getX(i);
    const ry = rockPos.getY(i);
    const rz = rockPos.getZ(i);
    const jitter = 0.84 + Math.abs(Math.sin(rx * 3.1 + ry * 2.7 + rz * 1.9)) * 0.34;
    rockPos.setXYZ(i, rx * jitter, ry * jitter * 0.68, rz * jitter);
  }
  rockGeo.computeVertexNormals();
  const rockMat = new THREE.MeshStandardMaterial({
    map: textures.concreteMap,
    normalMap: textures.concreteNormalMap,
    color: 0x8b857b,
    roughness: 0.92,
    metalness: 0.04,
  });
  const rocks = new THREE.InstancedMesh(rockGeo, rockMat, rockCount);
  rocks.castShadow = true;
  rocks.receiveShadow = true;
  let rPlaced = 0;
  for (let i = 0; i < trackSamples.length && rPlaced < rockCount; i += 3) {
    const s = trackSamples[i];
    const side = rPlaced % 2 === 0 ? -1 : 1;
    const dist = s.barrierOffset + 6 + ((i * 17) % 34);
    const rx = s.point.x + s.right.x * (side * dist);
    const rz = s.point.z + s.right.z * (side * dist);
    if (rx > -42 && rx < 42 && rz > -85 && rz < 95) continue;
    const sc = 0.7 + ((rPlaced * 29) % 100) / 85;
    dummy.position.set(rx, s.point.y + 0.1 * sc, rz);
    dummy.rotation.set(rPlaced * 0.4, rPlaced * 1.3, rPlaced * 0.2);
    dummy.scale.set(sc * 1.3, sc, sc * 1.1);
    dummy.updateMatrix();
    rocks.setMatrixAt(rPlaced, dummy.matrix);
    rPlaced++;
  }
  rocks.count = rPlaced;
  rocks.instanceMatrix.needsUpdate = true;
  group.add(rocks);
  disposables.push(rockGeo, rockMat);

  // Instanced dangerous-turn chevron warning boards on sharp curves
  const chevronGeo = new THREE.BoxGeometry(2.4, 1.3, 0.2);
  const chevronMat = new THREE.MeshStandardMaterial({
    color: 0xfacc15,
    emissive: 0xca8a04,
    emissiveIntensity: 0.55,
    roughness: 0.35,
  });
  const maxChevrons = 90;
  const chevrons = new THREE.InstancedMesh(chevronGeo, chevronMat, maxChevrons);
  let cPlaced = 0;
  for (let i = 0; i < trackSamples.length && cPlaced < maxChevrons; i += 4) {
    const s = trackSamples[i];
    if (Math.abs(s.curvature) < 0.0085) continue;
    const outerSide = s.curvature > 0 ? -1 : 1;
    const cx = s.point.x + s.right.x * (outerSide * (s.barrierOffset + 0.6));
    const cz = s.point.z + s.right.z * (outerSide * (s.barrierOffset + 0.6));
    dummy.position.set(cx, s.point.y + 1.8, cz);
    dummy.rotation.set(0, Math.atan2(-s.right.x * outerSide, -s.right.z * outerSide), 0);
    dummy.scale.set(1, 1, 1);
    dummy.updateMatrix();
    chevrons.setMatrixAt(cPlaced, dummy.matrix);
    cPlaced++;
  }
  chevrons.count = cPlaced;
  chevrons.instanceMatrix.needsUpdate = true;
  group.add(chevrons);
  disposables.push(chevronGeo, chevronMat);

  // =========================================================================
  // TRACK OBSTACLES (roadwork chicane barriers & slalom bollards)
  // =========================================================================
  const obsBarrierGeo = new THREE.BoxGeometry(4.0, 1.25, 1.1);
  const obsBarrierMat = new THREE.MeshStandardMaterial({
    color: 0xf97316,
    emissive: 0x7c2d12,
    emissiveIntensity: 0.25,
    roughness: 0.42,
    metalness: 0.15,
  });
  const obsBollardGeo = new THREE.CylinderGeometry(0.28, 0.48, 1.35, 12);
  const obsBollardMat = new THREE.MeshStandardMaterial({
    color: 0xef4444,
    emissive: 0x991b1b,
    emissiveIntensity: 0.35,
    roughness: 0.38,
  });
  for (const obs of track.obstacles) {
    const mesh = new THREE.Mesh(
      obs.kind === 'bollard' ? obsBollardGeo : obsBarrierGeo,
      obs.kind === 'bollard' ? obsBollardMat : obsBarrierMat
    );
    mesh.position.set(obs.x, obs.y + (obs.kind === 'bollard' ? 0.68 : 0.62), obs.z);
    mesh.rotation.y = obs.heading;
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    group.add(mesh);
  }
  disposables.push(obsBarrierGeo, obsBarrierMat, obsBollardGeo, obsBollardMat);

  // =========================================================================
  // GLOWING SKILL / POWER-UP PICKUPS (4-6s benefits on track!)
  // =========================================================================
  const skillColors: Record<SkillType, number> = {
    turbo: 0xf59e0b,    // Amber: Turbo Surge 5s
    grip: 0x22c55e,     // Emerald: Super Grip 6s
    shield: 0x38bdf8,   // Cyan: Shield 5s
    cooldown: 0xa855f7, // Violet: Instant Nitro Refill 4s
  };
  const pickupMeshes = new Map<string, { group: THREE.Group; baseY: number }>();
  const ringGeo = new THREE.TorusGeometry(1.45, 0.14, 12, 28);
  const coreGeo = new THREE.OctahedronGeometry(0.68, 0);

  for (const pickup of track.pickups) {
    const col = skillColors[pickup.skill];
    const pGroup = new THREE.Group();
    pGroup.position.set(pickup.x, pickup.y, pickup.z);

    const ringMat = new THREE.MeshStandardMaterial({
      color: col,
      emissive: col,
      emissiveIntensity: 2.0,
      roughness: 0.15,
    });
    const coreMat = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      emissive: col,
      emissiveIntensity: 2.6,
      roughness: 0.1,
    });
    const ring = new THREE.Mesh(ringGeo, ringMat);
    const core = new THREE.Mesh(coreGeo, coreMat);
    pGroup.add(ring, core);
    group.add(pGroup);
    pickupMeshes.set(pickup.id, { group: pGroup, baseY: pickup.y });
    disposables.push(ringMat, coreMat);
  }
  disposables.push(ringGeo, coreGeo);

  // Trackside stadium floodlight poles at key corners
  const poleGeo = new THREE.CylinderGeometry(0.18, 0.26, 14, 8);
  const lampHeadGeo = new THREE.BoxGeometry(2.4, 0.7, 0.7);
  const lampHeadMat = new THREE.MeshStandardMaterial({ color: 0xffffff, emissive: 0xfff3d4, emissiveIntensity: 1.65 });
  for (let i = 0; i < trackSamples.length; i += 36) {
    const s = trackSamples[i];
    const side = (i / 36) % 2 === 0 ? 1 : -1;
    const px = s.point.x + s.right.x * (side * (s.barrierOffset + 4.5));
    const pz = s.point.z + s.right.z * (side * (s.barrierOffset + 4.5));
    const pole = new THREE.Mesh(poleGeo, pillarMat);
    pole.position.set(px, s.point.y + 7, pz);
    group.add(pole);
    const head = new THREE.Mesh(lampHeadGeo, lampHeadMat);
    head.position.set(px, s.point.y + 14.1, pz);
    head.rotation.y = Math.atan2(-s.right.x * side, -s.right.z * side);
    group.add(head);
  }
  disposables.push(poleGeo, lampHeadGeo, lampHeadMat);

  // Dynamic particle system (tire smoke, dust, collision sparks, exhaust pops, dust motes)
  const particleSystem = new ParticleSystem();
  group.add(particleSystem.group);

  const setCountdownLights = (remainingMs: number, phase: string) => {
    if (phase === 'countdown') {
      if (remainingMs < 350) {
        for (const m of countdownLights) {
          m.color.set(0x22c55e);
          m.emissive.set(0x22c55e);
          m.emissiveIntensity = 4.2;
        }
      } else {
        const litCount = Math.min(5, Math.max(0, 6 - Math.ceil(remainingMs / 650)));
        countdownLights.forEach((m, idx) => {
          if (idx < litCount) {
            m.color.set(0xef4444);
            m.emissive.set(0xff1e27);
            m.emissiveIntensity = 3.8;
          } else {
            m.color.set(0x262930);
            m.emissive.set(0x000000);
            m.emissiveIntensity = 0;
          }
        });
      }
    } else if (phase === 'racing') {
      for (const m of countdownLights) {
        m.color.set(0x16a34a);
        m.emissive.set(0x22c55e);
        m.emissiveIntensity = 0.85;
      }
    } else {
      for (const m of countdownLights) {
        m.color.set(0x262930);
        m.emissive.set(0x000000);
        m.emissiveIntensity = 0;
      }
    }
  };

  const setReflectionsEnabled = (enabled: boolean) => {
    for (const r of reflectors) {
      r.visible = enabled;
    }
    wetOverlay.visible = enabled;
  };

  const syncPickups = (pickups: PickupRuntimeState[] | undefined, timeSec: number) => {
    for (const [id, entry] of pickupMeshes.entries()) {
      const state = pickups?.find((p) => p.id === id);
      const visible = state ? state.available : true;
      entry.group.visible = visible;
      if (visible) {
        entry.group.position.y = entry.baseY + Math.sin(timeSec * 3.0 + entry.group.position.x * 0.1) * 0.26;
        entry.group.rotation.y = timeSec * 1.8;
      }
    }
  };

  const updateAtmosphere = (timeSec: number, _cameraPos: THREE.Vector3) => {
    volumetric.uniforms.uTime.value = timeSec;
    rippleMat.uniforms.uTime.value = timeSec;
    syncPickups(undefined, timeSec);
  };

  const dispose = () => {
    particleSystem.dispose();
    volumetric.dispose();
    for (const r of reflectors) {
      r.dispose();
    }
    for (const d of disposables) d.dispose();
  };

  return {
    group,
    countdownLights,
    particleSystem,
    setCountdownLights,
    setReflectionsEnabled,
    syncPickups,
    updateAtmosphere,
    dispose,
  };
}
