import * as THREE from 'three';
import {
  CarId,
  getCarColor,
  getTrack,
  PlayerInfo,
  RaceSnapshot,
  TrackId,
  VehicleState,
} from '@apex-grid/shared';
import { buildSportsCarRig, CarMeshRig } from './carModel';
import { createTrackTextures, TrackTextureSet } from './textures';
import { buildTrackEnvironment, TrackEnvironment } from './trackScene';

export type CameraMode = 'broadcast' | 'pack_chase' | 'leader' | 'overview';
export type GraphicsQuality = 'low' | 'medium' | 'high';

export interface ProjectedLabel {
  playerId: string;
  name: string;
  number: number;
  colorHex: string;
  position: number;
  speedKmh: number;
  x: number;
  y: number;
  visible: boolean;
  isConnected: boolean;
}

interface CarEntry {
  playerId: string;
  carId: CarId;
  colorId: string;
  number: number;
  rig: CarMeshRig;
  target: VehicleState;
  current: VehicleState;
  lastSmokeAt: number;
}

export interface RaceRendererCallbacks {
  onLabelsUpdate?: (labels: ProjectedLabel[]) => void;
  onWebglError?: (message: string) => void;
}

export class RaceRenderer {
  private container: HTMLElement;
  private renderer!: THREE.WebGLRenderer;
  private scene: THREE.Scene;
  private camera: THREE.PerspectiveCamera;
  private textures!: TrackTextureSet;
  private trackEnv!: TrackEnvironment;
  private cars = new Map<string, CarEntry>();
  private showcaseGroup = new THREE.Group();
  private showcaseRigs: CarMeshRig[] = [];
  private sunLight!: THREE.DirectionalLight;
  private animFrameId: number | null = null;
  private lastFrameTs = 0;
  private quality: GraphicsQuality = 'high';
  private cameraMode: CameraMode = 'broadcast';
  private mode: 'showcase' | 'race' = 'showcase';
  private currentCamPos = new THREE.Vector3(0, 26, -32);
  private currentLookAt = new THREE.Vector3(0, 0, 10);
  private playerMap = new Map<string, PlayerInfo>();
  private latestSnapshot: RaceSnapshot | null = null;
  private showcaseAngle = 0;
  private callbacks: RaceRendererCallbacks;
  private disposed = false;
  private labelThrottle = 0;
  private pmremRT: THREE.WebGLRenderTarget | null = null;

  constructor(container: HTMLElement, callbacks: RaceRendererCallbacks = {}, trackId: TrackId = 'solara-gp') {
    this.container = container;
    this.callbacks = callbacks;
    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color('#b8d1ee');
    this.scene.fog = new THREE.FogExp2('#c9dcef', 0.00145);

    const w = Math.max(1, container.clientWidth);
    const h = Math.max(1, container.clientHeight);
    this.camera = new THREE.PerspectiveCamera(52, w / h, 0.5, 1600);
    this.camera.position.copy(this.currentCamPos);

    try {
      this.renderer = new THREE.WebGLRenderer({
        antialias: true,
        powerPreference: 'high-performance',
      });
    } catch {
      callbacks.onWebglError?.('WebGL is unavailable or disabled in this browser.');
      return;
    }

    this.renderer.setSize(w, h);
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.08;
    container.appendChild(this.renderer.domElement);

    // Build procedural PMREM studio/sky environment for metallic car clearcoat reflections
    this.setupEnvironmentReflections();

    // Lighting rig (Riviera golden-hour crisp sunlight + hemisphere bounce)
    const hemi = new THREE.HemisphereLight('#d6eaff', '#536847', 0.85);
    this.scene.add(hemi);

    this.sunLight = new THREE.DirectionalLight('#fff4de', 2.4);
    this.sunLight.position.set(160, 145, 190);
    this.sunLight.castShadow = true;
    this.sunLight.shadow.mapSize.set(2048, 2048);
    this.sunLight.shadow.camera.near = 20;
    this.sunLight.shadow.camera.far = 650;
    const d = 140;
    this.sunLight.shadow.camera.left = -d;
    this.sunLight.shadow.camera.right = d;
    this.sunLight.shadow.camera.top = d;
    this.sunLight.shadow.camera.bottom = -d;
    this.sunLight.shadow.bias = -0.0005;
    this.scene.add(this.sunLight);
    this.scene.add(this.sunLight.target);

    // Soft rim fill light from opposite horizon
    const fillLight = new THREE.DirectionalLight('#9bc4f2', 0.55);
    fillLight.position.set(-120, 48, -140);
    this.scene.add(fillLight);

    // Textures & complete Solara GP circuit
    this.textures = createTrackTextures();
    const track = getTrack(trackId);
    this.trackEnv = buildTrackEnvironment(track, this.textures);
    this.scene.add(this.trackEnv.group);

    // Home screen showcase trio parked on start/finish grid
    this.buildShowcaseCars();
    this.scene.add(this.showcaseGroup);

    window.addEventListener('resize', this.handleResize);
    this.lastFrameTs = performance.now();
    this.loop(this.lastFrameTs);
  }

  private setupEnvironmentReflections(): void {
    const pmrem = new THREE.PMREMGenerator(this.renderer);
    const envScene = new THREE.Scene();
    envScene.background = new THREE.Color('#9cbde0');

    // Warm sun patch & bright horizon strips for convincing paint reflections
    const sunPatch = new THREE.Mesh(
      new THREE.SphereGeometry(6, 12, 12),
      new THREE.MeshBasicMaterial({ color: '#fff8e1' })
    );
    sunPatch.position.set(18, 16, 18);
    envScene.add(sunPatch);

    const skyPanel = new THREE.Mesh(
      new THREE.PlaneGeometry(60, 20),
      new THREE.MeshBasicMaterial({ color: '#e8f2ff', side: THREE.DoubleSide })
    );
    skyPanel.position.set(0, 20, -14);
    skyPanel.rotation.x = Math.PI / 2;
    envScene.add(skyPanel);

    const groundPanel = new THREE.Mesh(
      new THREE.PlaneGeometry(80, 80),
      new THREE.MeshBasicMaterial({ color: '#394638', side: THREE.DoubleSide })
    );
    groundPanel.position.y = -6;
    groundPanel.rotation.x = Math.PI / 2;
    envScene.add(groundPanel);

    this.pmremRT = pmrem.fromScene(envScene, 0.04);
    this.scene.environment = this.pmremRT.texture;
    pmrem.dispose();
  }

  private buildShowcaseCars(): void {
    const lineup: Array<{ carId: CarId; colorId: string; num: number; x: number; z: number; h: number }> = [
      { carId: 'stratos-rs', colorId: 'corsa-red', num: 1, x: 0, z: -4, h: 0.12 },
      { carId: 'apex-coupe', colorId: 'monaco-blue', num: 7, x: -4.2, z: -9.5, h: 0.24 },
      { carId: 'gt-thunder', colorId: 'solar-gold', num: 44, x: 4.2, z: -9.5, h: -0.05 },
    ];
    for (const item of lineup) {
      const rig = buildSportsCarRig(item.carId, item.colorId, item.num);
      rig.root.position.set(item.x, 0.05, item.z);
      rig.root.rotation.y = item.h;
      this.showcaseGroup.add(rig.root);
      this.showcaseRigs.push(rig);
    }
  }

  setMode(mode: 'showcase' | 'race'): void {
    this.mode = mode;
    this.showcaseGroup.visible = mode === 'showcase';
    for (const c of this.cars.values()) {
      c.rig.root.visible = mode === 'race';
    }
  }

  setCameraMode(camMode: CameraMode): void {
    this.cameraMode = camMode;
  }

  getCameraMode(): CameraMode {
    return this.cameraMode;
  }

  setQuality(quality: GraphicsQuality): void {
    this.quality = quality;
    if (!this.renderer) return;
    if (quality === 'low') {
      this.renderer.setPixelRatio(1);
      this.renderer.shadowMap.enabled = false;
      this.sunLight.castShadow = false;
    } else if (quality === 'medium') {
      this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.35));
      this.renderer.shadowMap.enabled = true;
      this.sunLight.castShadow = true;
    } else {
      this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
      this.renderer.shadowMap.enabled = true;
      this.sunLight.castShadow = true;
    }
  }

  syncPlayers(players: PlayerInfo[]): void {
    this.playerMap.clear();
    const activeIds = new Set<string>();
    for (const p of players) {
      this.playerMap.set(p.id, p);
      activeIds.add(p.id);

      const existing = this.cars.get(p.id);
      if (existing) {
        if (existing.carId !== p.carId) {
          // Rebuild rig if player changed car model
          this.scene.remove(existing.rig.root);
          existing.rig.dispose();
          const newRig = buildSportsCarRig(p.carId, p.colorId, p.number);
          newRig.root.visible = this.mode === 'race';
          this.scene.add(newRig.root);
          existing.rig = newRig;
          existing.carId = p.carId;
          existing.colorId = p.colorId;
          existing.number = p.number;
        } else {
          if (existing.colorId !== p.colorId) {
            existing.rig.setColor(p.colorId);
            existing.colorId = p.colorId;
          }
          if (existing.number !== p.number) {
            existing.rig.setNumber(p.number);
            existing.number = p.number;
          }
        }
      }
    }

    // Remove disconnected/left players
    for (const [id, entry] of this.cars.entries()) {
      if (!activeIds.has(id)) {
        this.scene.remove(entry.rig.root);
        entry.rig.dispose();
        this.cars.delete(id);
      }
    }
  }

  applySnapshot(snapshot: RaceSnapshot): void {
    this.latestSnapshot = snapshot;
    this.trackEnv.setCountdownLights(snapshot.countdownRemainingMs, snapshot.phase);

    for (const v of snapshot.vehicles) {
      let entry = this.cars.get(v.playerId);
      if (!entry) {
        const p = this.playerMap.get(v.playerId);
        const carId: CarId = p?.carId ?? 'stratos-rs';
        const colorId = p?.colorId ?? 'corsa-red';
        const num = p?.number ?? v.position;
        const rig = buildSportsCarRig(carId, colorId, num);
        rig.root.position.set(v.x, v.y, v.z);
        rig.root.rotation.y = v.heading;
        rig.root.visible = this.mode === 'race';
        this.scene.add(rig.root);
        entry = {
          playerId: v.playerId,
          carId,
          colorId,
          number: num,
          rig,
          target: { ...v },
          current: { ...v },
          lastSmokeAt: 0,
        };
        this.cars.set(v.playerId, entry);
      } else {
        entry.target = { ...v };
      }

      // Emit collision sparks on impact
      if (v.collisionIntensity > 0.32) {
        this.trackEnv.particleSystem.emitSparks(v.x, v.y, v.z, Math.ceil(v.collisionIntensity * 9));
      }
    }
  }

  private handleResize = (): void => {
    if (!this.renderer || this.disposed) return;
    const w = Math.max(1, this.container.clientWidth);
    const h = Math.max(1, this.container.clientHeight);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(w, h);
  };

  private lerpAngle(a: number, b: number, t: number): number {
    let diff = b - a;
    while (diff > Math.PI) diff -= Math.PI * 2;
    while (diff < -Math.PI) diff += Math.PI * 2;
    return a + diff * t;
  }

  private loop = (ts: number): void => {
    if (this.disposed) return;
    this.animFrameId = requestAnimationFrame(this.loop);

    const dt = Math.min(0.05, Math.max(0.001, (ts - this.lastFrameTs) / 1000));
    this.lastFrameTs = ts;

    if (this.mode === 'showcase') {
      this.updateShowcaseCamera(dt);
    } else {
      this.updateCars(dt, ts);
      this.updateSharedCamera(dt);
    }

    this.trackEnv.particleSystem.update(dt);
    this.renderer.render(this.scene, this.camera);

    // Update floating 2D player name labels at ~30 Hz
    this.labelThrottle += dt;
    if (this.mode === 'race' && this.labelThrottle >= 0.033 && this.callbacks.onLabelsUpdate) {
      this.labelThrottle = 0;
      this.callbacks.onLabelsUpdate(this.computeProjectedLabels());
    }
  };

  private updateShowcaseCamera(dt: number): void {
    this.showcaseAngle += dt * 0.14;
    const r = 13.5;
    const targetPos = new THREE.Vector3(
      Math.sin(this.showcaseAngle) * r,
      4.2 + Math.sin(this.showcaseAngle * 0.7) * 1.1,
      -5.5 + Math.cos(this.showcaseAngle) * r
    );
    const look = new THREE.Vector3(0, 0.8, -6.5);
    this.currentCamPos.lerp(targetPos, Math.min(1, dt * 3));
    this.currentLookAt.lerp(look, Math.min(1, dt * 3));
    this.camera.position.copy(this.currentCamPos);
    this.camera.lookAt(this.currentLookAt);

    // Subtle wheel shimmer on showcase
    this.sunLight.target.position.set(0, 0, -6);
    this.sunLight.position.set(140, 130, 160);
  }

  private updateCars(dt: number, nowMs: number): void {
    const interp = Math.min(1, dt * 15);
    for (const entry of this.cars.values()) {
      const c = entry.current;
      const t = entry.target;

      c.x += (t.x - c.x) * interp;
      c.y += (t.y - c.y) * interp;
      c.z += (t.z - c.z) * interp;
      c.heading = this.lerpAngle(c.heading, t.heading, interp);
      c.pitch += (t.pitch - c.pitch) * interp;
      c.roll += (t.roll - c.roll) * interp;
      c.steerAngle += (t.steerAngle - c.steerAngle) * interp;
      c.wheelRotation += (t.wheelRotation - c.wheelRotation) * interp;
      c.brake = t.brake;
      c.slipRatio = t.slipRatio;
      c.surface = t.surface;
      c.speedKmh = t.speedKmh;
      c.position = t.position;

      entry.rig.root.position.set(c.x, c.y, c.z);
      entry.rig.root.rotation.set(0, c.heading, 0);
      entry.rig.bodyGroup.rotation.set(c.pitch, 0, c.roll);

      // Front wheel steering & all wheel spin
      entry.rig.frontWheelPivots[0].rotation.y = c.steerAngle;
      entry.rig.frontWheelPivots[1].rotation.y = c.steerAngle;
      for (const spin of entry.rig.wheelSpinMeshes) {
        spin.rotation.x = c.wheelRotation;
      }

      // Brake lights glow dynamically
      entry.rig.setBrakeLight(c.brake > 0.08 ? Math.min(1, c.brake) : 0);

      // Tire smoke or off-track dust particles
      if (nowMs - entry.lastSmokeAt > 55) {
        const isOffTrackDust = (c.surface === 'gravel' || c.surface === 'grass') && c.speedKmh > 24;
        const isTireSmoke = c.slipRatio > 0.36 && c.speedKmh > 26;
        if (isOffTrackDust || isTireSmoke) {
          entry.lastSmokeAt = nowMs;
          const rearOffset = -1.6;
          const sx = c.x + Math.sin(c.heading) * rearOffset;
          const sz = c.z + Math.cos(c.heading) * rearOffset;
          this.trackEnv.particleSystem.emitSmoke(sx, c.y, sz, t.vx, t.vz, isOffTrackDust);
        }
      }
    }
  }

  private updateSharedCamera(dt: number): void {
    const entries = Array.from(this.cars.values());
    if (entries.length === 0) return;

    // Sort by race position (leader first)
    entries.sort((a, b) => a.current.position - b.current.position);
    const leader = entries[0].current;

    // Compute bounding box & centroid of active pack
    let minX = Infinity;
    let maxX = -Infinity;
    let minZ = Infinity;
    let maxZ = -Infinity;
    let sumX = 0;
    let sumY = 0;
    let sumZ = 0;
    for (const e of entries) {
      const c = e.current;
      if (c.x < minX) minX = c.x;
      if (c.x > maxX) maxX = c.x;
      if (c.z < minZ) minZ = c.z;
      if (c.z > maxZ) maxZ = c.z;
      sumX += c.x;
      sumY += c.y;
      sumZ += c.z;
    }

    const centerX = sumX / entries.length;
    const centerY = sumY / entries.length;
    const centerZ = sumZ / entries.length;
    const spread = Math.hypot(maxX - minX, maxZ - minZ);

    const desiredPos = new THREE.Vector3();
    const desiredLook = new THREE.Vector3();

    if (this.cameraMode === 'leader') {
      // Dynamic chase camera tightly following the leader
      const dist = 10.5;
      const height = 4.6;
      desiredPos.set(
        leader.x - Math.sin(leader.heading) * dist,
        leader.y + height,
        leader.z - Math.cos(leader.heading) * dist
      );
      desiredLook.set(
        leader.x + Math.sin(leader.heading) * 14,
        leader.y + 1.1,
        leader.z + Math.cos(leader.heading) * 14
      );
    } else if (this.cameraMode === 'overview') {
      // High tactical sky view covering wide circuit action
      desiredPos.set(centerX - 18, Math.max(58, spread * 0.95 + 34), centerZ - 42);
      desiredLook.set(centerX, centerY, centerZ);
    } else if (this.cameraMode === 'pack_chase') {
      // Elevated chase behind leader biased toward pack center
      const focusX = leader.x * 0.65 + centerX * 0.35;
      const focusZ = leader.z * 0.65 + centerZ * 0.35;
      const dist = Math.min(48, 16 + spread * 0.45);
      const height = Math.min(34, 8 + spread * 0.3);
      desiredPos.set(
        focusX - Math.sin(leader.heading) * dist,
        leader.y + height,
        focusZ - Math.cos(leader.heading) * dist
      );
      desiredLook.set(
        focusX + Math.sin(leader.heading) * 10,
        leader.y + 1.0,
        focusZ + Math.cos(leader.heading) * 10
      );
    } else {
      // Default cinematic 'broadcast' camera: keeps pack visible & smooth with gentle zoom
      const focusX = entries.length === 1 ? leader.x : centerX * 0.6 + leader.x * 0.4;
      const focusZ = entries.length === 1 ? leader.z : centerZ * 0.6 + leader.z * 0.4;
      const zoomFactor = Math.min(1.85, Math.max(0.85, spread / 42));
      const height = entries.length === 1 ? 11 : Math.min(54, 15 + zoomFactor * 20);
      const backDist = entries.length === 1 ? 20 : Math.min(68, 22 + zoomFactor * 24);

      desiredPos.set(
        focusX - Math.sin(leader.heading) * backDist,
        centerY + height,
        focusZ - Math.cos(leader.heading) * backDist
      );
      desiredLook.set(
        focusX + Math.sin(leader.heading) * 8,
        centerY + 0.9,
        focusZ + Math.cos(leader.heading) * 8
      );
    }

    // Dynamic FOV kick with speed (subtle AAA rush)
    const targetFov = this.cameraMode === 'leader' ? Math.min(66, 52 + leader.speedKmh * 0.05) : 52;
    this.camera.fov += (targetFov - this.camera.fov) * Math.min(1, dt * 4);
    this.camera.updateProjectionMatrix();

    // Smooth damped camera tracking (no nausea or sudden jumps)
    const posLerp = Math.min(1, dt * (this.cameraMode === 'leader' ? 6.5 : 3.2));
    const lookLerp = Math.min(1, dt * (this.cameraMode === 'leader' ? 8.0 : 4.5));
    this.currentCamPos.lerp(desiredPos, posLerp);
    this.currentLookAt.lerp(desiredLook, lookLerp);

    this.camera.position.copy(this.currentCamPos);
    this.camera.lookAt(this.currentLookAt);

    // Keep shadow frustum centered around active cars
    this.sunLight.target.position.set(centerX, centerY, centerZ);
    this.sunLight.position.set(centerX + 120, centerY + 135, centerZ + 140);
  }

  private computeProjectedLabels(): ProjectedLabel[] {
    const w = this.container.clientWidth;
    const h = this.container.clientHeight;
    const proj = new THREE.Vector3();
    const out: ProjectedLabel[] = [];

    for (const entry of this.cars.values()) {
      const p = this.playerMap.get(entry.playerId);
      const color = getCarColor(entry.colorId);
      proj.set(entry.current.x, entry.current.y + 2.35, entry.current.z);
      proj.project(this.camera);

      const visible = proj.z >= -1 && proj.z <= 1 && Math.abs(proj.x) <= 1.05 && Math.abs(proj.y) <= 1.05;
      out.push({
        playerId: entry.playerId,
        name: p?.name ?? 'Driver',
        number: p?.number ?? entry.number,
        colorHex: color.hex,
        position: entry.current.position,
        speedKmh: Math.round(entry.current.speedKmh),
        x: (proj.x * 0.5 + 0.5) * w,
        y: (-proj.y * 0.5 + 0.5) * h,
        visible,
        isConnected: p?.isConnected ?? true,
      });
    }
    return out;
  }

  getLatestSnapshot(): RaceSnapshot | null {
    return this.latestSnapshot;
  }

  dispose(): void {
    this.disposed = true;
    if (this.animFrameId !== null) {
      cancelAnimationFrame(this.animFrameId);
    }
    window.removeEventListener('resize', this.handleResize);

    for (const entry of this.cars.values()) {
      entry.rig.dispose();
    }
    this.cars.clear();

    for (const rig of this.showcaseRigs) {
      rig.dispose();
    }
    this.showcaseRigs = [];

    this.trackEnv?.dispose();
    this.textures?.dispose();
    this.pmremRT?.dispose();
    if (this.renderer) {
      this.renderer.dispose();
      this.renderer.domElement.remove();
    }
  }
}
