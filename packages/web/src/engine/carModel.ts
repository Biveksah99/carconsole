import * as THREE from 'three';
import { CarId, getCarColor, getCarSpec } from '@apex-grid/shared';
import { createNumberDecalTexture, createSoftShadowTexture } from './textures';

export interface CarMeshRig {
  root: THREE.Group;
  bodyGroup: THREE.Group;
  frontWheelPivots: [THREE.Group, THREE.Group];
  wheelSpinMeshes: THREE.Object3D[];
  brakeLightMaterial: THREE.MeshStandardMaterial;
  paintMaterial: THREE.MeshPhysicalMaterial;
  numberDecalMaterials: THREE.MeshBasicMaterial[];
  setColor: (colorId: string) => void;
  setNumber: (num: number) => void;
  setBrakeLight: (intensity: number) => void;
  dispose: () => void;
}

let sharedShadowTex: THREE.CanvasTexture | null = null;

function getShadowTex(): THREE.CanvasTexture {
  if (!sharedShadowTex) sharedShadowTex = createSoftShadowTexture();
  return sharedShadowTex;
}

/**
 * Builds a sleek, multi-part aerodynamic sports car mesh oriented with nose toward +Z.
 * Distinct silhouettes for apex-coupe, gt-thunder, and stratos-rs.
 */
export function buildSportsCarRig(carId: CarId, colorId: string, playerNumber = 7): CarMeshRig {
  const spec = getCarSpec(carId);
  const colorOpt = getCarColor(colorId);

  const root = new THREE.Group();
  const bodyGroup = new THREE.Group();
  root.add(bodyGroup);

  const length = spec.lengthM;
  const width = spec.widthM;
  const halfW = width * 0.5;
  const halfL = length * 0.5;

  // Metallic clearcoat automotive paint
  const paintMaterial = new THREE.MeshPhysicalMaterial({
    color: new THREE.Color(colorOpt.hex),
    metalness: colorOpt.metallic,
    roughness: colorOpt.roughness,
    clearcoat: 1.0,
    clearcoatRoughness: 0.06,
    reflectivity: 1.0,
    envMapIntensity: 1.45,
  });

  const darkTrimMat = new THREE.MeshStandardMaterial({
    color: 0x16191f,
    metalness: 0.35,
    roughness: 0.52,
  });

  const carbonMat = new THREE.MeshStandardMaterial({
    color: 0x1b1e24,
    metalness: 0.45,
    roughness: 0.36,
  });

  const glassMat = new THREE.MeshPhysicalMaterial({
    color: 0x0b1220,
    metalness: 0.15,
    roughness: 0.05,
    transmission: 0.18,
    transparent: true,
    opacity: 0.88,
    clearcoat: 1.0,
    clearcoatRoughness: 0.03,
    envMapIntensity: 1.8,
  });

  const headlightMat = new THREE.MeshStandardMaterial({
    color: 0xf4f8ff,
    emissive: 0xdbeafe,
    emissiveIntensity: 1.6,
    roughness: 0.1,
    metalness: 0.2,
  });

  const brakeLightMaterial = new THREE.MeshStandardMaterial({
    color: 0x6b0b12,
    emissive: 0xff1e27,
    emissiveIntensity: 0.35,
    roughness: 0.15,
    metalness: 0.1,
  });

  const tireMat = new THREE.MeshStandardMaterial({
    color: 0x17181c,
    roughness: 0.88,
    metalness: 0.05,
  });

  const rimMat = new THREE.MeshStandardMaterial({
    color: 0xcbd2db,
    roughness: 0.22,
    metalness: 0.9,
    envMapIntensity: 1.4,
  });

  const caliperColor = colorOpt.id === 'corsa-red' ? 0xf59e0b : 0xdc2626;
  const caliperMat = new THREE.MeshStandardMaterial({
    color: caliperColor,
    roughness: 0.3,
    metalness: 0.5,
  });

  const exhaustMat = new THREE.MeshStandardMaterial({
    color: 0x9aa4b2,
    roughness: 0.24,
    metalness: 0.95,
  });

  // Soft contact shadow directly under car for grounded realism
  const shadowGeo = new THREE.PlaneGeometry(width * 1.18, length * 1.14);
  const shadowMat = new THREE.MeshBasicMaterial({
    map: getShadowTex(),
    transparent: true,
    depthWrite: false,
    opacity: 0.72,
  });
  const shadowMesh = new THREE.Mesh(shadowGeo, shadowMat);
  shadowMesh.rotation.x = -Math.PI / 2;
  shadowMesh.position.y = 0.03;
  root.add(shadowMesh);

  // Side-profile extruded chassis for realistic sculpted curves (nose toward +Z)
  const profile = new THREE.Shape();
  if (carId === 'stratos-rs') {
    // Low-slung wedge supercar
    profile.moveTo(-halfL, 0.24);
    profile.lineTo(halfL - 0.15, 0.22);
    profile.quadraticCurveTo(halfL + 0.06, 0.36, halfL - 0.1, 0.52);
    profile.quadraticCurveTo(halfL * 0.52, 0.68, halfL * 0.22, 0.76);
    profile.quadraticCurveTo(0.05, 1.09, -halfL * 0.26, 1.12);
    profile.quadraticCurveTo(-halfL * 0.65, 1.04, -halfL * 0.88, 0.76);
    profile.lineTo(-halfL + 0.05, 0.64);
    profile.lineTo(-halfL, 0.24);
  } else if (carId === 'gt-thunder') {
    // Long-hood muscular GT coupe
    profile.moveTo(-halfL, 0.26);
    profile.lineTo(halfL - 0.1, 0.25);
    profile.quadraticCurveTo(halfL + 0.06, 0.48, halfL - 0.08, 0.72);
    profile.lineTo(halfL * 0.22, 0.82);
    profile.quadraticCurveTo(0.04, 1.24, -halfL * 0.24, 1.26);
    profile.quadraticCurveTo(-halfL * 0.64, 1.18, -halfL * 0.86, 0.86);
    profile.lineTo(-halfL + 0.02, 0.78);
    profile.lineTo(-halfL, 0.26);
  } else {
    // Compact agile sports coupe (apex-coupe)
    profile.moveTo(-halfL, 0.24);
    profile.lineTo(halfL - 0.12, 0.23);
    profile.quadraticCurveTo(halfL + 0.05, 0.42, halfL - 0.1, 0.63);
    profile.quadraticCurveTo(halfL * 0.45, 0.74, halfL * 0.16, 0.8);
    profile.quadraticCurveTo(-0.08, 1.18, -halfL * 0.34, 1.19);
    profile.quadraticCurveTo(-halfL * 0.68, 1.1, -halfL * 0.9, 0.79);
    profile.lineTo(-halfL + 0.04, 0.7);
    profile.lineTo(-halfL, 0.24);
  }

  const chassisWidth = width - 0.18;
  const extrudeGeo = new THREE.ExtrudeGeometry(profile, {
    depth: chassisWidth,
    bevelEnabled: true,
    bevelThickness: 0.09,
    bevelSize: 0.06,
    bevelSegments: 4,
    curveSegments: 16,
  });
  // Rotate so profile X maps to +Z (forward) and extrusion depth maps across X
  extrudeGeo.center();
  extrudeGeo.rotateY(-Math.PI / 2);

  const mainBody = new THREE.Mesh(extrudeGeo, paintMaterial);
  mainBody.position.y = carId === 'stratos-rs' ? 0.63 : carId === 'gt-thunder' ? 0.71 : 0.68;
  mainBody.castShadow = true;
  mainBody.receiveShadow = true;
  bodyGroup.add(mainBody);

  // Sculpted lower floor / side skirts / splitter / diffuser
  const skirtGeo = new THREE.BoxGeometry(width + 0.04, 0.1, length * 0.96);
  const skirts = new THREE.Mesh(skirtGeo, carbonMat);
  skirts.position.y = 0.24;
  skirts.castShadow = true;
  bodyGroup.add(skirts);

  // Front aerodynamic splitter lip
  const splitterGeo = new THREE.BoxGeometry(width + 0.08, 0.05, 0.42);
  const splitter = new THREE.Mesh(splitterGeo, carbonMat);
  splitter.position.set(0, 0.21, halfL + 0.02);
  bodyGroup.add(splitter);

  // Rear diffuser with vertical fins
  const diffuser = new THREE.Mesh(new THREE.BoxGeometry(width * 0.88, 0.16, 0.28), carbonMat);
  diffuser.position.set(0, 0.28, -halfL - 0.01);
  bodyGroup.add(diffuser);
  for (let i = -2; i <= 2; i++) {
    const fin = new THREE.Mesh(new THREE.BoxGeometry(0.03, 0.15, 0.3), darkTrimMat);
    fin.position.set(i * 0.22, 0.26, -halfL - 0.04);
    bodyGroup.add(fin);
  }

  // Front intake grille
  const grille = new THREE.Mesh(new THREE.BoxGeometry(width * 0.56, 0.18, 0.14), darkTrimMat);
  grille.position.set(0, 0.36, halfL - 0.04);
  bodyGroup.add(grille);

  // Flared wheel arches (subtle fenders for premium stance)
  const archOffsets: Array<[number, number]> = [
    [-halfW + 0.09, spec.wheelbaseM * 0.52],
    [halfW - 0.09, spec.wheelbaseM * 0.52],
    [-halfW + 0.08, -spec.wheelbaseM * 0.5],
    [halfW - 0.08, -spec.wheelbaseM * 0.5],
  ];
  for (const [ax, az] of archOffsets) {
    const arch = new THREE.Mesh(new THREE.CylinderGeometry(0.41, 0.41, 0.22, 18, 1, false, 0, Math.PI), paintMaterial);
    arch.rotation.z = Math.PI / 2;
    arch.rotation.x = Math.PI / 2;
    arch.position.set(ax, 0.39, az);
    arch.castShadow = true;
    bodyGroup.add(arch);
  }

  // Tinted greenhouse cabin canopy (windshield + side windows + rear glass)
  const cabinLen = carId === 'stratos-rs' ? length * 0.44 : length * 0.41;
  const cabinH = carId === 'stratos-rs' ? 0.36 : 0.4;
  const cabinZ = carId === 'gt-thunder' ? -0.35 : -0.14;

  const windshield = new THREE.Mesh(new THREE.BoxGeometry(width * 0.72, cabinH * 0.88, 0.1), glassMat);
  windshield.position.set(0, carId === 'stratos-rs' ? 0.89 : 0.99, cabinZ + cabinLen * 0.47);
  windshield.rotation.x = carId === 'stratos-rs' ? -0.96 : -0.78;
  bodyGroup.add(windshield);

  const rearGlass = new THREE.Mesh(new THREE.BoxGeometry(width * 0.68, cabinH * 0.82, 0.08), glassMat);
  rearGlass.position.set(0, carId === 'stratos-rs' ? 0.89 : 0.98, cabinZ - cabinLen * 0.5);
  rearGlass.rotation.x = 0.88;
  bodyGroup.add(rearGlass);

  const sideGlassGeo = new THREE.BoxGeometry(width * 0.79, cabinH * 0.72, cabinLen * 0.68);
  const sideGlass = new THREE.Mesh(sideGlassGeo, glassMat);
  sideGlass.position.set(0, carId === 'stratos-rs' ? 0.87 : 0.97, cabinZ);
  bodyGroup.add(sideGlass);

  // Side mirrors
  for (const side of [-1, 1]) {
    const mirror = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.09, 0.14), paintMaterial);
    mirror.position.set(side * (halfW - 0.02), carId === 'stratos-rs' ? 0.78 : 0.88, 0.48);
    bodyGroup.add(mirror);
  }

  // Rear GT wing / spoiler (distinct per car)
  const wingWidth = carId === 'stratos-rs' ? width * 0.96 : carId === 'apex-coupe' ? width * 0.9 : width * 0.8;
  const wingHeight = carId === 'stratos-rs' ? 0.94 : carId === 'apex-coupe' ? 0.98 : 0.89;
  const wingBlade = new THREE.Mesh(new THREE.BoxGeometry(wingWidth, 0.045, 0.34), carbonMat);
  wingBlade.position.set(0, wingHeight, -halfL + 0.24);
  wingBlade.rotation.x = 0.14;
  wingBlade.castShadow = true;
  bodyGroup.add(wingBlade);

  for (const side of [-1, 1]) {
    // Wing pylons
    const pylon = new THREE.Mesh(new THREE.BoxGeometry(0.045, wingHeight - 0.66, 0.14), darkTrimMat);
    pylon.position.set(side * width * 0.24, 0.66 + (wingHeight - 0.66) * 0.5, -halfL + 0.22);
    bodyGroup.add(pylon);
    // Wing endplates
    const endplate = new THREE.Mesh(new THREE.BoxGeometry(0.035, 0.18, 0.4), paintMaterial);
    endplate.position.set(side * (wingWidth * 0.5), wingHeight, -halfL + 0.24);
    bodyGroup.add(endplate);
  }

  // Headlights (sleek angled LED bars)
  for (const side of [-1, 1]) {
    const hl = new THREE.Mesh(new THREE.BoxGeometry(0.36, 0.08, 0.16), headlightMat);
    hl.position.set(side * (halfW - 0.32), carId === 'stratos-rs' ? 0.52 : 0.6, halfL - 0.16);
    hl.rotation.y = side * 0.25;
    bodyGroup.add(hl);
  }

  // Continuous motorsport taillight bar + side lamps
  const tailBar = new THREE.Mesh(new THREE.BoxGeometry(width * 0.78, 0.075, 0.08), brakeLightMaterial);
  tailBar.position.set(0, carId === 'stratos-rs' ? 0.62 : 0.7, -halfL + 0.02);
  bodyGroup.add(tailBar);

  // Quad/Dual exhaust pipes
  const exhaustOffsets = carId === 'stratos-rs' ? [-0.24, -0.1, 0.1, 0.24] : [-0.46, 0.46];
  for (const ex of exhaustOffsets) {
    const pipe = new THREE.Mesh(new THREE.CylinderGeometry(0.048, 0.052, 0.18, 12), exhaustMat);
    pipe.rotation.x = Math.PI / 2;
    pipe.position.set(ex, 0.28, -halfL - 0.04);
    bodyGroup.add(pipe);
  }

  // Racing number decals (hood + both doors)
  const decalTex = createNumberDecalTexture(playerNumber, colorOpt.hex);
  const decalMat = new THREE.MeshBasicMaterial({ map: decalTex, transparent: true, depthWrite: false });
  const numberDecalMaterials: THREE.MeshBasicMaterial[] = [decalMat];

  const hoodDecal = new THREE.Mesh(new THREE.PlaneGeometry(0.68, 0.68), decalMat);
  hoodDecal.rotation.x = -Math.PI / 2 + 0.12;
  hoodDecal.position.set(0, carId === 'stratos-rs' ? 0.72 : 0.83, halfL * 0.46);
  bodyGroup.add(hoodDecal);

  for (const side of [-1, 1]) {
    const doorDecal = new THREE.Mesh(new THREE.PlaneGeometry(0.56, 0.56), decalMat);
    doorDecal.position.set(side * (chassisWidth * 0.5 + 0.07), 0.56, 0.05);
    doorDecal.rotation.y = side * (Math.PI / 2);
    bodyGroup.add(doorDecal);
  }

  // Wheels & suspension stance
  const wheelRadius = 0.34;
  const wheelWidth = 0.28;
  const frontZ = spec.wheelbaseM * 0.52;
  const rearZ = -spec.wheelbaseM * 0.5;
  const wheelX = halfW - 0.08;

  const frontWheelPivots: THREE.Group[] = [];
  const wheelSpinMeshes: THREE.Object3D[] = [];

  const createWheelAssembly = (isFront: boolean, side: number): { pivot: THREE.Group; spin: THREE.Group } => {
    const pivot = new THREE.Group();
    pivot.position.set(side * wheelX, wheelRadius, isFront ? frontZ : rearZ);

    // Fixed brake caliper inside rim
    const caliper = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.18, 0.12), caliperMat);
    caliper.position.set(-side * 0.03, 0.06, isFront ? -0.14 : 0.14);
    pivot.add(caliper);

    const spin = new THREE.Group();
    pivot.add(spin);

    const tireGeo = new THREE.CylinderGeometry(wheelRadius, wheelRadius, wheelWidth, 24);
    tireGeo.rotateZ(Math.PI / 2);
    const tire = new THREE.Mesh(tireGeo, tireMat);
    tire.castShadow = true;
    tire.receiveShadow = true;
    spin.add(tire);

    // Alloy rim barrel
    const rimGeo = new THREE.CylinderGeometry(wheelRadius * 0.68, wheelRadius * 0.68, wheelWidth + 0.015, 20);
    rimGeo.rotateZ(Math.PI / 2);
    const rim = new THREE.Mesh(rimGeo, rimMat);
    spin.add(rim);

    // Inner dark recess behind spokes
    const innerGeo = new THREE.CylinderGeometry(wheelRadius * 0.58, wheelRadius * 0.58, wheelWidth + 0.022, 16);
    innerGeo.rotateZ(Math.PI / 2);
    const inner = new THREE.Mesh(innerGeo, darkTrimMat);
    spin.add(inner);

    // 5 twin alloy spokes
    for (let s = 0; s < 5; s++) {
      const ang = (s / 5) * Math.PI * 2;
      const spoke = new THREE.Mesh(new THREE.BoxGeometry(0.04, wheelRadius * 1.26, 0.045), rimMat);
      spoke.position.x = side * (wheelWidth * 0.5 + 0.008);
      spoke.rotation.x = ang;
      spin.add(spoke);
    }

    // Center hub cap
    const hub = new THREE.Mesh(new THREE.CylinderGeometry(0.065, 0.065, wheelWidth + 0.04, 12), paintMaterial);
    hub.rotation.z = Math.PI / 2;
    spin.add(hub);

    return { pivot, spin };
  };

  const fl = createWheelAssembly(true, -1);
  const fr = createWheelAssembly(true, 1);
  const rl = createWheelAssembly(false, -1);
  const rr = createWheelAssembly(false, 1);

  root.add(fl.pivot, fr.pivot, rl.pivot, rr.pivot);
  frontWheelPivots.push(fl.pivot, fr.pivot);
  wheelSpinMeshes.push(fl.spin, fr.spin, rl.spin, rr.spin);

  const setColor = (newColorId: string) => {
    const next = getCarColor(newColorId);
    paintMaterial.color.set(next.hex);
    paintMaterial.metalness = next.metallic;
    paintMaterial.roughness = next.roughness;
    const oldTex = decalMat.map;
    decalMat.map = createNumberDecalTexture(currentNum, next.hex);
    decalMat.needsUpdate = true;
    oldTex?.dispose();
  };

  let currentNum = playerNumber;
  const setNumber = (num: number) => {
    if (num === currentNum) return;
    currentNum = num;
    const currentHex = '#' + paintMaterial.color.getHexString();
    const oldTex = decalMat.map;
    decalMat.map = createNumberDecalTexture(num, currentHex);
    decalMat.needsUpdate = true;
    oldTex?.dispose();
  };

  const setBrakeLight = (intensity: number) => {
    // intensity 0..1 -> subtle tail glow to bright brake LED
    brakeLightMaterial.emissiveIntensity = 0.35 + intensity * 3.6;
  };

  const dispose = () => {
    root.traverse((obj) => {
      if (obj instanceof THREE.Mesh) {
        obj.geometry.dispose();
        const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
        for (const m of mats) {
          if (m instanceof THREE.MeshBasicMaterial && m.map && m.map !== getShadowTex()) {
            m.map.dispose();
          }
          m.dispose();
        }
      }
    });
  };

  return {
    root,
    bodyGroup,
    frontWheelPivots: frontWheelPivots as [THREE.Group, THREE.Group],
    wheelSpinMeshes,
    brakeLightMaterial,
    paintMaterial,
    numberDecalMaterials,
    setColor,
    setNumber,
    setBrakeLight,
    dispose,
  };
}
