import * as THREE from 'three';
import { TrackDefinition, TrackSample } from '@apex-grid/shared';
import { createSmokeParticleTexture, TrackTextureSet } from './textures';

export interface TrackEnvironment {
  group: THREE.Group;
  countdownLights: THREE.MeshStandardMaterial[];
  particleSystem: ParticleSystem;
  setCountdownLights: (remainingMs: number, phase: string) => void;
  dispose: () => void;
}

interface Particle {
  active: boolean;
  pos: THREE.Vector3;
  vel: THREE.Vector3;
  life: number;
  maxLife: number;
  size: number;
  kind: 'smoke' | 'dust' | 'spark';
}

export class ParticleSystem {
  readonly group = new THREE.Group();
  private particles: Particle[] = [];
  private smokeGeo: THREE.BufferGeometry;
  private smokeMat: THREE.PointsMaterial;
  private smokePoints: THREE.Points;
  private sparkGeo: THREE.BufferGeometry;
  private sparkMat: THREE.PointsMaterial;
  private sparkPoints: THREE.Points;
  private maxSmoke = 220;
  private maxSparks = 80;
  private smokeTex: THREE.CanvasTexture;

  constructor() {
    this.smokeTex = createSmokeParticleTexture();

    this.smokeGeo = new THREE.BufferGeometry();
    this.smokeGeo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(this.maxSmoke * 3), 3));
    this.smokeGeo.setAttribute('color', new THREE.BufferAttribute(new Float32Array(this.maxSmoke * 3), 3));
    this.smokeMat = new THREE.PointsMaterial({
      size: 2.2,
      map: this.smokeTex,
      transparent: true,
      opacity: 0.45,
      depthWrite: false,
      vertexColors: true,
      sizeAttenuation: true,
    });
    this.smokePoints = new THREE.Points(this.smokeGeo, this.smokeMat);
    this.smokePoints.frustumCulled = false;
    this.group.add(this.smokePoints);

    this.sparkGeo = new THREE.BufferGeometry();
    this.sparkGeo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(this.maxSparks * 3), 3));
    this.sparkMat = new THREE.PointsMaterial({
      size: 0.42,
      color: 0xffb732,
      transparent: true,
      opacity: 0.95,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      sizeAttenuation: true,
    });
    this.sparkPoints = new THREE.Points(this.sparkGeo, this.sparkMat);
    this.sparkPoints.frustumCulled = false;
    this.group.add(this.sparkPoints);

    for (let i = 0; i < this.maxSmoke; i++) {
      this.particles.push({
        active: false,
        pos: new THREE.Vector3(),
        vel: new THREE.Vector3(),
        life: 0,
        maxLife: 1,
        size: 1,
        kind: 'smoke',
      });
    }
    for (let i = 0; i < this.maxSparks; i++) {
      this.particles.push({
        active: false,
        pos: new THREE.Vector3(),
        vel: new THREE.Vector3(),
        life: 0,
        maxLife: 0.4,
        size: 0.4,
        kind: 'spark',
      });
    }
  }

  emitSmoke(x: number, y: number, z: number, vx: number, vz: number, isDust = false): void {
    const start = 0;
    const end = this.maxSmoke;
    for (let i = start; i < end; i++) {
      const p = this.particles[i];
      if (!p.active) {
        p.active = true;
        p.kind = isDust ? 'dust' : 'smoke';
        p.pos.set(x + (Math.random() - 0.5) * 0.6, y + 0.18, z + (Math.random() - 0.5) * 0.6);
        p.vel.set(vx * 0.12 + (Math.random() - 0.5) * 1.4, 0.9 + Math.random() * 1.2, vz * 0.12 + (Math.random() - 0.5) * 1.4);
        p.life = 0;
        p.maxLife = isDust ? 0.65 + Math.random() * 0.35 : 0.75 + Math.random() * 0.45;
        return;
      }
    }
  }

  emitSparks(x: number, y: number, z: number, count = 8): void {
    let spawned = 0;
    for (let i = this.maxSmoke; i < this.particles.length && spawned < count; i++) {
      const p = this.particles[i];
      if (!p.active) {
        p.active = true;
        p.kind = 'spark';
        p.pos.set(x, y + 0.45, z);
        p.vel.set((Math.random() - 0.5) * 11, 2.5 + Math.random() * 5.5, (Math.random() - 0.5) * 11);
        p.life = 0;
        p.maxLife = 0.22 + Math.random() * 0.25;
        spawned++;
      }
    }
  }

  update(dt: number): void {
    const smokePos = this.smokeGeo.getAttribute('position') as THREE.BufferAttribute;
    const smokeCol = this.smokeGeo.getAttribute('color') as THREE.BufferAttribute;
    const sparkPos = this.sparkGeo.getAttribute('position') as THREE.BufferAttribute;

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
      p.vel.multiplyScalar(0.96);
      const fade = 1 - p.life / p.maxLife;
      smokePos.setXYZ(i, p.pos.x, p.pos.y, p.pos.z);
      if (p.kind === 'dust') {
        smokeCol.setXYZ(i, 0.72 * fade, 0.65 * fade, 0.52 * fade);
      } else {
        smokeCol.setXYZ(i, 0.9 * fade, 0.92 * fade, 0.94 * fade);
      }
    }

    for (let j = 0; j < this.maxSparks; j++) {
      const p = this.particles[this.maxSmoke + j];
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
      p.vel.y -= 14 * dt;
      p.pos.addScaledVector(p.vel, dt);
      sparkPos.setXYZ(j, p.pos.x, p.pos.y, p.pos.z);
    }

    smokePos.needsUpdate = true;
    smokeCol.needsUpdate = true;
    sparkPos.needsUpdate = true;
  }

  dispose(): void {
    this.smokeGeo.dispose();
    this.smokeMat.dispose();
    this.sparkGeo.dispose();
    this.sparkMat.dispose();
    this.smokeTex.dispose();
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
      indices.push(base, base + 2, base + 1);
      indices.push(base + 1, base + 2, base + 3);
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
  const skyGeo = new THREE.SphereGeometry(950, 32, 20);
  const skyMat = new THREE.ShaderMaterial({
    side: THREE.BackSide,
    depthWrite: false,
    uniforms: {
      topColor: { value: new THREE.Color('#2c5fa8') },
      horizonColor: { value: new THREE.Color('#d8e6f5') },
      groundColor: { value: new THREE.Color('#7a8c72') },
      sunDir: { value: new THREE.Vector3(0.55, 0.42, 0.72).normalize() },
      sunColor: { value: new THREE.Color('#fff5db') },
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
      uniform vec3 horizonColor;
      uniform vec3 groundColor;
      uniform vec3 sunDir;
      uniform vec3 sunColor;
      varying vec3 vWorldPos;
      void main() {
        float h = vWorldPos.y;
        vec3 col = h >= 0.0
          ? mix(horizonColor, topColor, pow(clamp(h, 0.0, 1.0), 0.55))
          : mix(horizonColor, groundColor, clamp(-h * 3.0, 0.0, 1.0));
        float sunAmt = max(dot(vWorldPos, sunDir), 0.0);
        col += sunColor * pow(sunAmt, 160.0) * 1.4;
        col += sunColor * pow(sunAmt, 12.0) * 0.22;
        gl_FragColor = vec4(col, 1.0);
      }
    `,
  });
  return new THREE.Mesh(skyGeo, skyMat);
}

export function buildTrackEnvironment(
  track: TrackDefinition,
  textures: TrackTextureSet
): TrackEnvironment {
  const group = new THREE.Group();
  const disposables: Array<{ dispose: () => void }> = [];
  const trackSamples = track.samples;

  // Sky dome
  const sky = createSkyDome();
  group.add(sky);

  // Soft sunlit clouds (high above circuit)
  const cloudMat = new THREE.MeshBasicMaterial({
    color: 0xffffff,
    transparent: true,
    opacity: 0.42,
    depthWrite: false,
  });
  const cloudGeo = new THREE.SphereGeometry(28, 12, 8);
  cloudGeo.scale(2.6, 0.34, 1.4);
  for (let i = 0; i < 16; i++) {
    const cloud = new THREE.Mesh(cloudGeo, cloudMat);
    const angle = (i / 16) * Math.PI * 2 + 0.3;
    const radius = 340 + (i % 3) * 140;
    cloud.position.set(140 + Math.cos(angle) * radius, 145 + (i % 4) * 24, Math.sin(angle) * radius);
    cloud.rotation.y = angle;
    group.add(cloud);
  }
  disposables.push(cloudGeo, cloudMat);

  // Rolling grass terrain plane with gentle outer hills conforming to track
  const terrainGeo = new THREE.PlaneGeometry(1400, 1400, 96, 96);
  terrainGeo.rotateX(-Math.PI / 2);
  const tPos = terrainGeo.getAttribute('position') as THREE.BufferAttribute;
  for (let i = 0; i < tPos.count; i++) {
    const x = tPos.getX(i);
    const z = tPos.getZ(i);
    // Find nearest track sample for smooth elevation blending
    let bestD2 = Infinity;
    let bestY = 0;
    for (let k = 0; k < trackSamples.length; k += 4) {
      const sp = trackSamples[k].point;
      const dx = x - sp.x;
      const dz = z - sp.z;
      const d2 = dx * dx + dz * dz;
      if (d2 < bestD2) {
        bestD2 = d2;
        bestY = sp.y;
      }
    }
    const dist = Math.sqrt(bestD2);
    const rolling = Math.sin(x * 0.012) * Math.cos(z * 0.014) * 5.5 + Math.sin((x + z) * 0.008) * 3.8;
    const mountainFactor = Math.max(0, (dist - 180) / 260);
    const mountains = mountainFactor * mountainFactor * (38 + Math.abs(Math.sin(x * 0.015 + z * 0.01)) * 45);
    const blend = Math.min(1, Math.max(0, (dist - 22) / 55));
    const y = (bestY - 0.18) * (1 - blend) + (rolling + mountains - 1.5) * blend;
    tPos.setY(i, y);
  }
  terrainGeo.computeVertexNormals();
  const terrainMat = new THREE.MeshStandardMaterial({
    map: textures.grassMap,
    roughness: 0.95,
    metalness: 0.0,
  });
  const terrain = new THREE.Mesh(terrainGeo, terrainMat);
  terrain.receiveShadow = true;
  terrain.position.x = 120;
  group.add(terrain);
  disposables.push(terrainGeo, terrainMat);

  // Asphalt road surface ribbon
  const asphaltGeo = buildRibbonGeometry(
    trackSamples,
    (s) => -s.halfWidth,
    (s) => s.halfWidth,
    0.02,
    0.055
  );
  const asphaltMat = new THREE.MeshStandardMaterial({
    map: textures.asphaltMap,
    roughnessMap: textures.asphaltRoughnessMap,
    bumpMap: textures.asphaltBumpMap,
    bumpScale: 0.04,
    roughness: 0.85,
    metalness: 0.06,
  });
  const asphalt = new THREE.Mesh(asphaltGeo, asphaltMat);
  asphalt.receiveShadow = true;
  group.add(asphalt);
  disposables.push(asphaltGeo, asphaltMat);

  // Red & white motorsport curbs (left and right)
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
    roughness: 0.68,
    metalness: 0.05,
  });
  const leftCurb = new THREE.Mesh(leftCurbGeo, curbMat);
  const rightCurb = new THREE.Mesh(rightCurbGeo, curbMat);
  leftCurb.receiveShadow = true;
  rightCurb.receiveShadow = true;
  group.add(leftCurb, rightCurb);
  disposables.push(leftCurbGeo, rightCurbGeo, curbMat);

  // Gravel runoff strips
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
    roughness: 0.96,
    metalness: 0.0,
  });
  const leftGravel = new THREE.Mesh(leftGravelGeo, gravelMat);
  const rightGravel = new THREE.Mesh(rightGravelGeo, gravelMat);
  leftGravel.receiveShadow = true;
  rightGravel.receiveShadow = true;
  group.add(leftGravel, rightGravel);
  disposables.push(leftGravelGeo, rightGravelGeo, gravelMat);

  // Outer steel guardrails & concrete barriers along both sides
  const railMat = new THREE.MeshStandardMaterial({
    color: 0xd0d5dc,
    metalness: 0.72,
    roughness: 0.36,
  });
  const concreteMat = new THREE.MeshStandardMaterial({
    map: textures.concreteMap,
    roughness: 0.88,
    metalness: 0.04,
  });

  const buildBarrierWall = (side: -1 | 1) => {
    const positions: number[] = [];
    const indices: number[] = [];
    const n = trackSamples.length;
    for (let i = 0; i <= n; i++) {
      const s = trackSamples[i % n];
      const lat = side * s.barrierOffset;
      const bx = s.point.x + s.right.x * lat;
      const by = s.point.y + s.right.y * lat;
      const bz = s.point.z + s.right.z * lat;
      positions.push(bx, by - 0.1, bz, bx, by + 1.12, bz);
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
    geo.setIndex(indices);
    geo.computeVertexNormals();
    const mesh = new THREE.Mesh(geo, side === 1 ? railMat : railMat);
    mesh.material = railMat.clone();
    (mesh.material as THREE.MeshStandardMaterial).side = THREE.DoubleSide;
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    group.add(mesh);
    disposables.push(geo, mesh.material as THREE.Material);
  };
  buildBarrierWall(-1);
  buildBarrierWall(1);

  // Start/Finish checkered strip
  const startS = trackSamples[0];
  const finishGeo = new THREE.PlaneGeometry(startS.halfWidth * 2 - 0.4, 3.6);
  const finishMat = new THREE.MeshStandardMaterial({
    map: textures.finishLineMap,
    roughness: 0.72,
    polygonOffset: true,
    polygonOffsetFactor: -1,
  });
  const finishStrip = new THREE.Mesh(finishGeo, finishMat);
  finishStrip.rotation.x = -Math.PI / 2;
  finishStrip.rotation.z = -Math.atan2(startS.tangent.x, startS.tangent.z);
  finishStrip.position.set(startS.point.x, startS.point.y + 0.045, startS.point.z);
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
    front.position.set(slot.x + Math.sin(slot.heading) * 2.1, slot.y + 0.045, slot.z + Math.cos(slot.heading) * 2.1);
    group.add(front);

    for (const s of [-1, 1]) {
      const sideLine = new THREE.Mesh(gridSideGeo, gridMarkMat);
      sideLine.rotation.x = -Math.PI / 2;
      sideLine.rotation.z = -slot.heading;
      sideLine.position.set(
        slot.x + Math.sin(slot.heading) * 1.1 + Math.cos(slot.heading) * (s * 1.25),
        slot.y + 0.045,
        slot.z + Math.cos(slot.heading) * 1.1 - Math.sin(slot.heading) * (s * 1.25)
      );
      group.add(sideLine);
    }
  }
  disposables.push(gridMarkGeo, gridSideGeo, gridMarkMat);

  // Start/Finish Gantry + interactive 5-light countdown array
  const gantry = new THREE.Group();
  const gantryHeading = Math.atan2(startS.tangent.x, startS.tangent.z);
  gantry.position.set(startS.point.x, startS.point.y, startS.point.z);
  gantry.rotation.y = gantryHeading;

  const span = startS.halfWidth * 2 + 6.5;
  const pillarMat = new THREE.MeshStandardMaterial({ color: 0x1e242c, metalness: 0.6, roughness: 0.4 });
  const pillarGeo = new THREE.BoxGeometry(1.1, 8.8, 1.1);
  for (const side of [-1, 1]) {
    const pillar = new THREE.Mesh(pillarGeo, pillarMat);
    pillar.position.set(side * (span * 0.5), 4.4, 0);
    pillar.castShadow = true;
    gantry.add(pillar);
  }
  const beam = new THREE.Mesh(new THREE.BoxGeometry(span + 1.2, 1.7, 1.6), pillarMat);
  beam.position.set(0, 8.6, 0);
  beam.castShadow = true;
  gantry.add(beam);

  const bannerAccent = new THREE.Mesh(
    new THREE.BoxGeometry(span - 1.2, 0.28, 1.7),
    new THREE.MeshStandardMaterial({ color: 0xe11d48, emissive: 0x9f1239, emissiveIntensity: 0.35 })
  );
  bannerAccent.position.set(0, 9.5, 0);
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
    // Front & back lights so both camera directions see them
    for (const face of [-1, 1]) {
      const lamp = new THREE.Mesh(lightGeo, mat);
      lamp.position.set(lx, 8.55, face * 0.86);
      if (face === -1) lamp.rotation.y = Math.PI;
      gantry.add(lamp);
    }
  }
  group.add(gantry);
  disposables.push(pillarGeo, pillarMat, lightGeo);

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

    // Tiered seating rows
    const seatColors = [0xd9262e, 0x1e63d6, 0xe8edf2, 0xf59e0b, 0x334155];
    for (let r = 0; r < 5; r++) {
      const tier = new THREE.Mesh(
        new THREE.BoxGeometry(lengthM - 1.5, 0.9, 1.8),
        new THREE.MeshStandardMaterial({ color: seatColors[r % seatColors.length], roughness: 0.78 })
      );
      tier.position.set(0, 1.4 + r * 1.05, 4.4 - r * 1.85);
      tier.receiveShadow = true;
      stand.add(tier);
    }

    // Cantilevered motorsport roof canopy
    const roof = new THREE.Mesh(
      new THREE.BoxGeometry(lengthM + 2, 0.45, 14.5),
      new THREE.MeshStandardMaterial({ color: 0xe2e8f0, metalness: 0.35, roughness: 0.38 })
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
    new THREE.MeshStandardMaterial({ color: 0x262c36, roughness: 0.52, metalness: 0.35 })
  );
  pitBuilding.position.set(31, 3.75, 10);
  pitBuilding.castShadow = true;
  pitBuilding.receiveShadow = true;
  group.add(pitBuilding);

  const pitTrim = new THREE.Mesh(
    new THREE.BoxGeometry(14.4, 0.55, 92.6),
    new THREE.MeshStandardMaterial({ color: 0xe11d48, roughness: 0.35 })
  );
  pitTrim.position.set(31, 7.55, 10);
  group.add(pitTrim);

  // Instanced Mediterranean Cypress & Broadleaf Trees outside track barriers
  const treeCount = 190;
  const trunkGeo = new THREE.CylinderGeometry(0.28, 0.44, 3.2, 7);
  const trunkMat = new THREE.MeshStandardMaterial({ color: 0x5c4033, roughness: 0.95 });
  const crownGeo = new THREE.ConeGeometry(2.6, 7.4, 8);
  const crownMat = new THREE.MeshStandardMaterial({ color: 0x2d5a27, roughness: 0.88 });

  const trunks = new THREE.InstancedMesh(trunkGeo, trunkMat, treeCount);
  const crowns = new THREE.InstancedMesh(crownGeo, crownMat, treeCount);
  trunks.castShadow = true;
  crowns.castShadow = true;
  crowns.receiveShadow = true;

  const dummy = new THREE.Object3D();
  const crownColor = new THREE.Color();
  let placed = 0;
  for (let i = 0; i < trackSamples.length && placed < treeCount; i += 2) {
    const s = trackSamples[i];
    const side = placed % 2 === 0 ? 1 : -1;
    const dist = s.barrierOffset + 12 + ((i * 19) % 44);
    const tx = s.point.x + s.right.x * (side * dist);
    const tz = s.point.z + s.right.z * (side * dist);
    // Keep clear of grandstands & pit building
    if (tx > -45 && tx < 48 && tz > -75 && tz < 85) continue;

    const scale = 0.85 + ((placed * 37) % 100) / 140;
    const baseY = s.point.y - 0.5;

    dummy.position.set(tx, baseY + 1.5 * scale, tz);
    dummy.scale.set(scale, scale, scale);
    dummy.rotation.y = placed * 1.1;
    dummy.updateMatrix();
    trunks.setMatrixAt(placed, dummy.matrix);

    dummy.position.set(tx, baseY + 5.6 * scale, tz);
    dummy.scale.set(scale, scale * (0.9 + (placed % 3) * 0.22), scale);
    dummy.updateMatrix();
    crowns.setMatrixAt(placed, dummy.matrix);

    crownColor.setHSL(0.28 + ((placed * 13) % 10) * 0.008, 0.42, 0.23 + ((placed * 7) % 10) * 0.012);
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

  // Trackside stadium floodlight poles at key corners
  const poleGeo = new THREE.CylinderGeometry(0.18, 0.26, 14, 8);
  const lampHeadGeo = new THREE.BoxGeometry(2.4, 0.7, 0.7);
  const lampHeadMat = new THREE.MeshStandardMaterial({ color: 0xf8fafc, emissive: 0xfff7ed, emissiveIntensity: 0.9 });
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

  // Dynamic particle system (tire smoke, dust, collision sparks)
  const particleSystem = new ParticleSystem();
  group.add(particleSystem.group);

  const setCountdownLights = (remainingMs: number, phase: string) => {
    if (phase === 'countdown') {
      // Light up 1..5 red lights as countdown progresses, flash green at < 400ms
      if (remainingMs < 350) {
        for (const m of countdownLights) {
          m.color.set(0x22c55e);
          m.emissive.set(0x22c55e);
          m.emissiveIntensity = 3.2;
        }
      } else {
        const litCount = Math.min(5, Math.max(0, 6 - Math.ceil(remainingMs / 650)));
        countdownLights.forEach((m, idx) => {
          if (idx < litCount) {
            m.color.set(0xef4444);
            m.emissive.set(0xff1e27);
            m.emissiveIntensity = 2.8;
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
        m.emissiveIntensity = 0.65;
      }
    } else {
      for (const m of countdownLights) {
        m.color.set(0x262930);
        m.emissive.set(0x000000);
        m.emissiveIntensity = 0;
      }
    }
  };

  const dispose = () => {
    particleSystem.dispose();
    for (const d of disposables) d.dispose();
  };

  return {
    group,
    countdownLights,
    particleSystem,
    setCountdownLights,
    dispose,
  };
}
