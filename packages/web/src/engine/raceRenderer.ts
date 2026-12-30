import * as THREE from 'three';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { ShaderPass } from 'three/examples/jsm/postprocessing/ShaderPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';
import { CSM } from 'three/examples/jsm/csm/CSM.js';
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
import { createHDRIEnvironment, HDRIEnvironment } from './hdri';
import { GodRaysScreenShader, HeatHazeShader, SpeedMotionBlurShader } from './shaders';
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
  lastGear: number;
}

export interface RaceRendererCallbacks {
  onLabelsUpdate?: (labels: ProjectedLabel[]) => void;
  onWebglError?: (message: string) => void;
}

/**
 * Custom cinematic filmic color grading shader:
 * - Subtle S-curve contrast
 * - Split toning (cool slate-blue shadows, warm golden-amber highlights)
 * - Natural vibrance & saturation lift
 * - Gentle edge vignette
 * - Subtle dithering to prevent sky gradient banding
 */
const ColorGradingShader = {
  uniforms: {
    tDiffuse: { value: null },
    uContrast: { value: 1.07 },
    uSaturation: { value: 1.14 },
    uExposure: { value: 1.02 },
    uVignette: { value: 0.28 },
    uShadowTint: { value: new THREE.Color('#131e30') },
    uHighlightTint: { value: new THREE.Color('#fff2dc') },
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
    uniform float uContrast;
    uniform float uSaturation;
    uniform float uExposure;
    uniform float uVignette;
    uniform vec3 uShadowTint;
    uniform vec3 uHighlightTint;
    varying vec2 vUv;

    float rand(vec2 co) {
      return fract(sin(dot(co, vec2(12.9898, 78.233))) * 43758.5453);
    }

    void main() {
      vec4 texel = texture2D(tDiffuse, vUv);
      vec3 col = texel.rgb * uExposure;

      // Luminance for split toning & saturation
      float luma = dot(col, vec3(0.2126, 0.7152, 0.0722));

      // Subtle cool-shadow / warm-highlight split toning
      vec3 shadowColor = col + (uShadowTint - vec3(0.1)) * 0.14 * (1.0 - smoothstep(0.0, 0.45, luma));
      vec3 toned = shadowColor * mix(vec3(1.0), uHighlightTint, smoothstep(0.45, 1.2, luma) * 0.18);

      // Gentle S-curve contrast in linear-ish space
      toned = max(vec3(0.0), (toned - 0.18) * uContrast + 0.18);

      // Vibrance / Saturation boost (preserves neutrals, lifts paint pops)
      float newLuma = dot(toned, vec3(0.2126, 0.7152, 0.0722));
      toned = mix(vec3(newLuma), toned, uSaturation);

      // Soft cinematic vignette
      vec2 centered = vUv - 0.5;
      float vig = 1.0 - smoothstep(0.38, 0.92, length(centered) * 1.15);
      toned *= mix(1.0 - uVignette, 1.0, vig);

      // Subtle anti-banding dither
      toned += (rand(vUv) - 0.5) * 0.004;

      gl_FragColor = vec4(max(vec3(0.0), toned), texel.a);
    }
  `,
};

export class RaceRenderer {
  private container: HTMLElement;
  private renderer!: THREE.WebGLRenderer;
  private composer: EffectComposer | null = null;
  private bloomPass: UnrealBloomPass | null = null;
  private godRaysPass: ShaderPass | null = null;
  private heatHazePass: ShaderPass | null = null;
  private motionBlurPass: ShaderPass | null = null;
  private colorPass: ShaderPass | null = null;
  private csm: CSM | null = null;
  private cubeRenderTarget: THREE.WebGLCubeRenderTarget | null = null;
  private cubeCamera: THREE.CubeCamera | null = null;
  private lastCubeUpdateAt = 0;
  private scene: THREE.Scene;
  private camera: THREE.PerspectiveCamera;
  private textures!: TrackTextureSet;
  private hdri!: HDRIEnvironment;
  private trackEnv!: TrackEnvironment;
  private cars = new Map<string, CarEntry>();
  private showcaseGroup = new THREE.Group();
  private showcaseRigs: CarMeshRig[] = [];
  private sunLight!: THREE.DirectionalLight;
  private animFrameId: number | null = null;
  private lastFrameTs = 0;
  private elapsedSec = 0;
  private quality: GraphicsQuality = 'high';
  private cameraMode: CameraMode = 'broadcast';
  private mode: 'showcase' | 'race' = 'showcase';
  private currentCamPos = new THREE.Vector3(0, 12, -26);
  private currentLookAt = new THREE.Vector3(0, 0.8, -4);
  private playerMap = new Map<string, PlayerInfo>();
  private latestSnapshot: RaceSnapshot | null = null;
  private showcaseAngle = 0;
  private callbacks: RaceRendererCallbacks;
  private disposed = false;
  private labelThrottle = 0;
  private resizeObserver: ResizeObserver | null = null;

  // GTA-style interactive mouse orbit state (smooth auto-recenter when idle)
  private orbitYawOffset = 0;
  private orbitPitchOffset = 0;
  private isDraggingCam = false;
  private lastPointerX = 0;
  private lastPointerY = 0;
  private lastOrbitInteractAt = 0;

  constructor(container: HTMLElement, callbacks: RaceRendererCallbacks = {}, trackId: TrackId = 'solara-gp') {
    this.container = container;
    this.callbacks = callbacks;
    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color('#c8d9eb');
    // Golden-hour warm atmospheric volumetric fog (tuned so track ahead stays crisp)
    this.scene.fog = new THREE.FogExp2('#dfcdb8', 0.00145);

    const w = Math.max(1, container.clientWidth);
    const h = Math.max(1, container.clientHeight);
    this.camera = new THREE.PerspectiveCamera(52, w / h, 0.4, 1800);
    this.camera.position.copy(this.currentCamPos);

    try {
      this.renderer = new THREE.WebGLRenderer({
        antialias: true,
        powerPreference: 'high-performance',
        stencil: false,
      });
    } catch {
      callbacks.onWebglError?.('WebGL is unavailable or disabled in this browser.');
      return;
    }

    this.renderer.setSize(w, h);
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    // Soft shadows (PCFSoftShadowMap + tuned radius/bias/normalBias)
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.04;
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    container.appendChild(this.renderer.domElement);

    // 1. True procedural golden-hour HDRI environment lighting
    this.hdri = createHDRIEnvironment(this.renderer);
    this.scene.environment = this.hdri.envMap;

    // 2. Lighting rig matched to HDRI sun vector
    const hemi = new THREE.HemisphereLight('#c8e1ff', '#5d5742', 0.78);
    this.scene.add(hemi);

    this.sunLight = new THREE.DirectionalLight('#ffefd4', 2.85);
    this.sunLight.position.copy(this.hdri.sunDirection).multiplyScalar(140);
    this.sunLight.castShadow = true;
    this.sunLight.shadow.mapSize.set(2048, 2048);
    this.sunLight.shadow.camera.near = 15;
    this.sunLight.shadow.camera.far = 380;
    const d = 62;
    this.sunLight.shadow.camera.left = -d;
    this.sunLight.shadow.camera.right = d;
    this.sunLight.shadow.camera.top = d;
    this.sunLight.shadow.camera.bottom = -d;
    this.sunLight.shadow.bias = -0.00035;
    this.sunLight.shadow.normalBias = 0.035;
    this.sunLight.shadow.radius = 3.5;
    this.scene.add(this.sunLight);
    this.scene.add(this.sunLight.target);

    // Cool sky rim fill light from opposite horizon for crisp car silhouette separation
    const rimFill = new THREE.DirectionalLight('#8cb8f0', 0.62);
    rimFill.position.copy(this.hdri.sunDirection).multiplyScalar(-100);
    rimFill.position.y = 55;
    this.scene.add(rimFill);

    // 2b. Cascaded Shadow Maps (CSM) for razor-sharp shadows across the 4.2 km circuit
    try {
      this.csm = new CSM({
        maxFar: 260,
        cascades: 3,
        mode: 'practical',
        parent: this.scene,
        shadowMapSize: 1024,
        lightDirection: this.hdri.sunDirection.clone().negate().normalize(),
        camera: this.camera,
      });
      this.csm.fade = true;
      for (const l of this.csm.lights) {
        l.intensity = 1.15;
        l.color.set('#ffefd4');
      }
      // Avoid double-brightening alongside CSM directional lights
      this.sunLight.intensity = 1.25;
      this.sunLight.castShadow = false;
    } catch {
      this.csm = null;
    }

    // 2c. Dynamic CubeCamera Reflection probe for live car bodywork reflections
    this.cubeRenderTarget = new THREE.WebGLCubeRenderTarget(128, {
      generateMipmaps: true,
      minFilter: THREE.LinearMipmapLinearFilter,
      type: THREE.HalfFloatType,
    });
    this.cubeCamera = new THREE.CubeCamera(0.8, 950, this.cubeRenderTarget);
    this.scene.add(this.cubeCamera);

    // 3. PBR texture sets & complete Solara GP circuit (with Planar Reflections + Volumetric Fog + Particles)
    this.textures = createTrackTextures();
    const track = getTrack(trackId);
    this.trackEnv = buildTrackEnvironment(track, this.textures);
    this.scene.add(this.trackEnv.group);

    // 4. Home screen showcase trio parked on the wet-sheen reflective start grid
    this.buildShowcaseCars();
    this.scene.add(this.showcaseGroup);

    // 5. Post-Processing Color Grading + subtle UnrealBloom pipeline
    this.setupPostProcessing(w, h);

    // Bind listeners for resize, rotation, and GTA-style camera drag
    window.addEventListener('resize', this.handleResize);
    window.addEventListener('orientationchange', this.handleResize);
    if (typeof ResizeObserver !== 'undefined') {
      this.resizeObserver = new ResizeObserver(() => this.handleResize());
      this.resizeObserver.observe(container);
    }

    const dom = this.renderer.domElement;
    dom.style.touchAction = 'none';
    dom.addEventListener('pointerdown', this.handlePointerDown);
    window.addEventListener('pointermove', this.handlePointerMove);
    window.addEventListener('pointerup', this.handlePointerUp);
    window.addEventListener('pointercancel', this.handlePointerUp);

    this.lastFrameTs = performance.now();
    this.loop(this.lastFrameTs);
  }

  private setupPostProcessing(w: number, h: number): void {
    try {
      const composer = new EffectComposer(this.renderer);
      const renderPass = new RenderPass(this.scene, this.camera);
      composer.addPass(renderPass);

      const bloomPass = new UnrealBloomPass(new THREE.Vector2(w, h), 0.24, 0.48, 0.92);
      composer.addPass(bloomPass);

      const godRaysPass = new ShaderPass(GodRaysScreenShader);
      composer.addPass(godRaysPass);

      const heatHazePass = new ShaderPass(HeatHazeShader);
      composer.addPass(heatHazePass);

      const motionBlurPass = new ShaderPass(SpeedMotionBlurShader);
      composer.addPass(motionBlurPass);

      const colorPass = new ShaderPass(ColorGradingShader);
      composer.addPass(colorPass);

      const outputPass = new OutputPass();
      composer.addPass(outputPass);

      this.composer = composer;
      this.bloomPass = bloomPass;
      this.godRaysPass = godRaysPass;
      this.heatHazePass = heatHazePass;
      this.motionBlurPass = motionBlurPass;
      this.colorPass = colorPass;
    } catch {
      // Fallback gracefully to direct renderer output if postprocessing fails
      this.composer = null;
      this.bloomPass = null;
      this.godRaysPass = null;
      this.heatHazePass = null;
      this.motionBlurPass = null;
      this.colorPass = null;
    }
  }

  private handlePointerDown = (e: PointerEvent): void => {
    if (this.mode !== 'race' || this.cameraMode !== 'leader') return;
    if (e.button !== 0) return;
    this.isDraggingCam = true;
    this.lastPointerX = e.clientX;
    this.lastPointerY = e.clientY;
    this.lastOrbitInteractAt = performance.now();
  };

  private handlePointerMove = (e: PointerEvent): void => {
    if (!this.isDraggingCam) return;
    const dx = e.clientX - this.lastPointerX;
    const dy = e.clientY - this.lastPointerY;
    this.lastPointerX = e.clientX;
    this.lastPointerY = e.clientY;
    this.orbitYawOffset -= dx * 0.0055;
    this.orbitPitchOffset = Math.max(-0.18, Math.min(0.48, this.orbitPitchOffset + dy * 0.004));
    this.lastOrbitInteractAt = performance.now();
  };

  private handlePointerUp = (): void => {
    this.isDraggingCam = false;
  };

  private buildShowcaseCars(): void {
    const lineup: Array<{ carId: CarId; colorId: string; num: number; x: number; z: number; h: number }> = [
      { carId: 'stratos-rs', colorId: 'corsa-red', num: 1, x: 0, z: -4, h: 0.12 },
      { carId: 'apex-coupe', colorId: 'monaco-blue', num: 7, x: -4.2, z: -9.5, h: 0.24 },
      { carId: 'gt-thunder', colorId: 'solar-gold', num: 44, x: 4.2, z: -9.5, h: -0.05 },
    ];
    for (const item of lineup) {
      const rig = buildSportsCarRig(item.carId, item.colorId, item.num, this.textures);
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
    this.orbitYawOffset = 0;
    this.orbitPitchOffset = 0;
  }

  setCameraMode(camMode: CameraMode): void {
    this.cameraMode = camMode;
    this.orbitYawOffset = 0;
    this.orbitPitchOffset = 0;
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
      this.trackEnv.setReflectionsEnabled(false);
    } else if (quality === 'medium') {
      this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.35));
      this.renderer.shadowMap.enabled = true;
      this.sunLight.castShadow = true;
      this.trackEnv.setReflectionsEnabled(true);
    } else {
      this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
      this.renderer.shadowMap.enabled = true;
      this.sunLight.castShadow = true;
      this.trackEnv.setReflectionsEnabled(true);
    }
    this.handleResize();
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
          this.scene.remove(existing.rig.root);
          existing.rig.dispose();
          const newRig = buildSportsCarRig(p.carId, p.colorId, p.number, this.textures);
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
        const rig = buildSportsCarRig(carId, colorId, num, this.textures);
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
          lastGear: v.gear,
        };
        this.cars.set(v.playerId, entry);
      } else {
        // Trigger subtle fiery exhaust backfire pop on upshift/downshift at speed
        if (v.gear !== entry.lastGear && v.speedKmh > 45) {
          const rx = v.x - Math.sin(v.heading) * 2.25;
          const rz = v.z - Math.cos(v.heading) * 2.25;
          this.trackEnv.particleSystem.emitExhaustPop(rx, v.y, rz, v.vx, v.vz);
        }
        entry.lastGear = v.gear;
        entry.target = { ...v };
      }

      if (v.collisionIntensity > 0.28) {
        this.trackEnv.particleSystem.emitSparks(v.x, v.y, v.z, Math.ceil(v.collisionIntensity * 12));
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
    if (this.composer) {
      this.composer.setSize(w, h);
    }
    if (this.bloomPass) {
      this.bloomPass.resolution.set(w, h);
    }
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
    this.elapsedSec += dt;

    if (this.mode === 'showcase') {
      this.updateShowcaseCamera(dt);
    } else {
      this.updateCars(dt, ts);
      this.updateSharedCamera(dt, ts);
    }

    this.trackEnv.updateAtmosphere(this.elapsedSec, this.camera.position);
    if (this.latestSnapshot?.pickups) {
      this.trackEnv.syncPickups(this.latestSnapshot.pickups, this.elapsedSec);
    }
    this.trackEnv.particleSystem.update(dt, this.elapsedSec, this.camera.position);

    // Update Cascaded Shadow Maps
    if (this.csm) {
      this.csm.update();
    }

    // Throttled real-time Dynamic Reflection (CubeCamera) around active hero car
    if (this.quality === 'high' && this.cubeCamera && this.cubeRenderTarget && ts - this.lastCubeUpdateAt > 260) {
      this.lastCubeUpdateAt = ts;
      const focusEntry = this.mode === 'race' ? Array.from(this.cars.values()).find((e) => e.current.position === 1) : null;
      if (focusEntry) {
        this.cubeCamera.position.set(focusEntry.current.x, focusEntry.current.y + 1.2, focusEntry.current.z);
        focusEntry.rig.root.visible = false;
        this.cubeCamera.update(this.renderer, this.scene);
        focusEntry.rig.root.visible = true;
        focusEntry.rig.paintMaterial.envMap = this.cubeRenderTarget.texture;
      } else if (this.mode === 'showcase' && this.showcaseRigs[0]) {
        this.cubeCamera.position.set(0, 1.4, -4);
        this.showcaseGroup.visible = false;
        this.cubeCamera.update(this.renderer, this.scene);
        this.showcaseGroup.visible = true;
        for (const rig of this.showcaseRigs) {
          rig.paintMaterial.envMap = this.cubeRenderTarget.texture;
        }
      }
    }

    // Drive dynamic screen-space God Rays, Heat Haze Distortion, and Speed Motion Blur
    if (this.composer && this.quality !== 'low') {
      const hero = this.mode === 'race' ? Array.from(this.cars.values()).find((e) => e.current.position === 1)?.current : undefined;
      const speedNorm = hero ? Math.min(1, hero.speedKmh / 240) : 0;
      const isBoost = Boolean(hero?.boostActive);

      if (this.godRaysPass) {
        const sunProj = this.hdri.sunDirection.clone().multiplyScalar(500).add(this.camera.position).project(this.camera);
        const visibleInFront = sunProj.z < 1;
        this.godRaysPass.uniforms.uSunScreen.value.set(sunProj.x * 0.5 + 0.5, sunProj.y * 0.5 + 0.5);
        this.godRaysPass.uniforms.uIntensity.value = visibleInFront ? 0.14 : 0.0;
      }
      if (this.heatHazePass) {
        this.heatHazePass.uniforms.uTime.value = this.elapsedSec;
        this.heatHazePass.uniforms.uStrength.value = isBoost ? 1.15 : speedNorm > 0.35 ? (speedNorm - 0.35) * 0.45 : 0.0;
      }
      if (this.motionBlurPass) {
        this.motionBlurPass.uniforms.uBlurAmount.value = isBoost ? 1.0 : speedNorm > 0.42 ? (speedNorm - 0.42) * 0.72 : 0.0;
      }

      this.composer.render();
    } else {
      this.renderer.render(this.scene, this.camera);
    }

    this.labelThrottle += dt;
    if (this.mode === 'race' && this.labelThrottle >= 0.033 && this.callbacks.onLabelsUpdate) {
      this.labelThrottle = 0;
      this.callbacks.onLabelsUpdate(this.computeProjectedLabels());
    }
  };

  private updateShowcaseCamera(dt: number): void {
    this.showcaseAngle += dt * 0.14;
    const r = 13.0;
    const targetPos = new THREE.Vector3(
      Math.sin(this.showcaseAngle) * r,
      3.4 + Math.sin(this.showcaseAngle * 0.7) * 0.9,
      -5.5 + Math.cos(this.showcaseAngle) * r
    );
    const look = new THREE.Vector3(0, 0.75, -6.5);
    this.currentCamPos.lerp(targetPos, Math.min(1, dt * 3));
    this.currentLookAt.lerp(look, Math.min(1, dt * 3));
    this.camera.position.copy(this.currentCamPos);
    this.camera.lookAt(this.currentLookAt);

    // Tight shadow frustum centered on showcase trio for ultra-crisp soft shadows
    this.sunLight.target.position.set(0, 0, -6);
    this.sunLight.position.copy(this.hdri.sunDirection).multiplyScalar(110);
    this.sunLight.position.z -= 6;
  }

  private updateCars(dt: number, nowMs: number): void {
    const interp = Math.min(1, dt * 16);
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
      c.boostActive = t.boostActive;
      c.boostRemainingMs = t.boostRemainingMs;
      c.boostCooldownMs = t.boostCooldownMs;
      c.activeSkill = t.activeSkill;
      c.skillRemainingMs = t.skillRemainingMs;

      entry.rig.root.position.set(c.x, c.y, c.z);
      entry.rig.root.rotation.set(0, c.heading, 0);
      entry.rig.bodyGroup.rotation.set(c.pitch, 0, c.roll);

      entry.rig.frontWheelPivots[0].rotation.y = c.steerAngle;
      entry.rig.frontWheelPivots[1].rotation.y = c.steerAngle;
      for (const spin of entry.rig.wheelSpinMeshes) {
        spin.rotation.x = c.wheelRotation;
      }

      entry.rig.setBrakeLight(c.brake > 0.08 ? Math.min(1, c.brake) : 0);
      entry.rig.setBoostActive(Boolean(c.boostActive), this.elapsedSec);
      entry.rig.setShieldActive(c.activeSkill === 'shield', this.elapsedSec);

      if (nowMs - entry.lastSmokeAt > 48) {
        const isOffTrackDust = (c.surface === 'gravel' || c.surface === 'grass') && c.speedKmh > 22;
        const isTireSmoke = c.slipRatio > 0.34 && c.speedKmh > 24;
        if (isOffTrackDust || isTireSmoke) {
          entry.lastSmokeAt = nowMs;
          const rearOffset = -1.65;
          const sx = c.x + Math.sin(c.heading) * rearOffset;
          const sz = c.z + Math.cos(c.heading) * rearOffset;
          this.trackEnv.particleSystem.emitSmoke(sx, c.y, sz, t.vx, t.vz, isOffTrackDust);
        }
      }
    }
  }

  private updateSharedCamera(dt: number, nowMs: number): void {
    const entries = Array.from(this.cars.values());
    if (entries.length === 0) return;

    entries.sort((a, b) => a.current.position - b.current.position);
    const leader = entries[0].current;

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
      // Smooth GTA-style behind-car chase camera with mouse orbit & auto-recenter
      if (!this.isDraggingCam && nowMs - this.lastOrbitInteractAt > 1600) {
        const recenter = Math.min(1, dt * 3.8);
        this.orbitYawOffset *= 1 - recenter;
        this.orbitPitchOffset *= 1 - recenter;
      }

      const speedRatio = Math.min(1, leader.speedKmh / 240);
      const dist = 8.4 + speedRatio * 2.2;
      const height = 2.95 + speedRatio * 0.55 + this.orbitPitchOffset * 4.5;
      const camYaw = leader.heading + this.orbitYawOffset;

      desiredPos.set(
        leader.x - Math.sin(camYaw) * dist,
        leader.y + height,
        leader.z - Math.cos(camYaw) * dist
      );
      // Look ahead into corners for silky GTA driving feel
      const steerLead = leader.steerAngle * 3.2;
      desiredLook.set(
        leader.x + Math.sin(leader.heading) * 11 + Math.cos(leader.heading) * steerLead,
        leader.y + 1.25,
        leader.z + Math.cos(leader.heading) * 11 - Math.sin(leader.heading) * steerLead
      );
    } else if (this.cameraMode === 'overview') {
      desiredPos.set(centerX - 18, Math.max(58, spread * 0.95 + 34), centerZ - 42);
      desiredLook.set(centerX, centerY, centerZ);
    } else if (this.cameraMode === 'pack_chase') {
      const focusX = leader.x * 0.65 + centerX * 0.35;
      const focusZ = leader.z * 0.65 + centerZ * 0.35;
      const dist = Math.min(48, 15 + spread * 0.45);
      const height = Math.min(34, 7.5 + spread * 0.3);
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
      const focusX = entries.length === 1 ? leader.x : centerX * 0.6 + leader.x * 0.4;
      const focusZ = entries.length === 1 ? leader.z : centerZ * 0.6 + leader.z * 0.4;
      const zoomFactor = Math.min(1.85, Math.max(0.85, spread / 42));
      const height = entries.length === 1 ? 10.5 : Math.min(54, 15 + zoomFactor * 20);
      const backDist = entries.length === 1 ? 19 : Math.min(68, 22 + zoomFactor * 24);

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

    // Dynamic FOV kick with speed (guarded to avoid unnecessary projection rebuilds)
    const targetFov = this.cameraMode === 'leader' ? Math.min(68, 52 + leader.speedKmh * 0.06) : 52;
    if (Math.abs(targetFov - this.camera.fov) > 0.02) {
      this.camera.fov += (targetFov - this.camera.fov) * Math.min(1, dt * 4.5);
      this.camera.updateProjectionMatrix();
    }

    const posLerp = Math.min(1, dt * (this.cameraMode === 'leader' ? 8.2 : 3.5));
    const lookLerp = Math.min(1, dt * (this.cameraMode === 'leader' ? 10.5 : 4.8));
    this.currentCamPos.lerp(desiredPos, posLerp);
    this.currentLookAt.lerp(desiredLook, lookLerp);

    this.camera.position.copy(this.currentCamPos);
    this.camera.lookAt(this.currentLookAt);

    // Keep soft shadow frustum centered around active cars
    this.sunLight.target.position.set(centerX, centerY, centerZ);
    this.sunLight.position.set(
      centerX + this.hdri.sunDirection.x * 130,
      centerY + this.hdri.sunDirection.y * 130,
      centerZ + this.hdri.sunDirection.z * 130
    );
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
    window.removeEventListener('orientationchange', this.handleResize);
    this.resizeObserver?.disconnect();

    if (this.renderer?.domElement) {
      this.renderer.domElement.removeEventListener('pointerdown', this.handlePointerDown);
    }
    window.removeEventListener('pointermove', this.handlePointerMove);
    window.removeEventListener('pointerup', this.handlePointerUp);
    window.removeEventListener('pointercancel', this.handlePointerUp);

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
    this.hdri?.dispose();
    this.cubeRenderTarget?.dispose();
    this.csm?.dispose();
    this.composer?.dispose();
    if (this.renderer) {
      this.renderer.dispose();
      this.renderer.domElement.remove();
    }
  }
}
