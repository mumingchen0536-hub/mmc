import * as THREE from "three";
import { RoundedBoxGeometry } from "three/addons/geometries/RoundedBoxGeometry.js";

export type CatDimensionRuntime = {
  root: THREE.Group;
  update: (elapsed: number) => void;
  dispose: () => void;
};

type TextureRecipe = "fur-albedo" | "fur-height" | "fur-roughness" | "cloth-height";

const Y_AXIS = new THREE.Vector3(0, 1, 0);

function hashNoise(x: number, y: number, seed: number) {
  const value = Math.sin(x * 12.9898 + y * 78.233 + seed * 37.719) * 43758.5453;
  return value - Math.floor(value);
}

function createProceduralTexture(recipe: TextureRecipe, size = 256) {
  const canvas = document.createElement("canvas");
  canvas.width = size;
  canvas.height = size;
  const context = canvas.getContext("2d");
  if (!context) throw new Error("2D canvas is unavailable");
  const image = context.createImageData(size, size);

  for (let y = 0; y < size; y += 1) {
    for (let x = 0; x < size; x += 1) {
      const index = (y * size + x) * 4;
      const fine = hashNoise(x, y, 7);
      const meso = hashNoise(Math.floor(x / 5), Math.floor(y / 5), 13);
      let red = 128;
      let green = 128;
      let blue = 128;

      if (recipe === "fur-albedo") {
        const warmth = fine * 10 + meso * 16;
        red = 166 + warmth;
        green = 101 + warmth * 0.6;
        blue = 55 + warmth * 0.32;
      } else if (recipe === "fur-height") {
        red = green = blue = 96 + fine * 72 + meso * 34;
      } else if (recipe === "fur-roughness") {
        red = green = blue = 194 + meso * 42 - fine * 18;
      } else {
        red = green = blue = 112 + fine * 26 + meso * 14;
      }

      image.data[index] = Math.min(255, Math.max(0, red));
      image.data[index + 1] = Math.min(255, Math.max(0, green));
      image.data[index + 2] = Math.min(255, Math.max(0, blue));
      image.data[index + 3] = 255;
    }
  }

  context.putImageData(image, 0, 0);
  const texture = new THREE.CanvasTexture(canvas);
  texture.wrapS = THREE.RepeatWrapping;
  texture.wrapT = THREE.RepeatWrapping;
  texture.repeat.set(recipe === "cloth-height" ? 3 : 2.4, recipe === "cloth-height" ? 3 : 2.4);
  texture.anisotropy = 8;
  texture.magFilter = THREE.LinearFilter;
  texture.minFilter = THREE.LinearMipmapLinearFilter;
  texture.colorSpace = recipe === "fur-albedo" ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  return texture;
}

function createEarGeometry(depth = 0.42) {
  const shape = new THREE.Shape();
  shape.moveTo(-0.4, -0.34);
  shape.quadraticCurveTo(-0.32, 0.15, 0, 0.48);
  shape.quadraticCurveTo(0.32, 0.15, 0.4, -0.34);
  shape.quadraticCurveTo(0, -0.25, -0.4, -0.34);
  const geometry = new THREE.ExtrudeGeometry(shape, {
    depth,
    steps: 1,
    bevelEnabled: true,
    bevelSegments: 4,
    bevelSize: 0.06,
    bevelThickness: 0.06,
    curveSegments: 16,
  });
  geometry.center();
  geometry.computeVertexNormals();
  return geometry;
}

function addMesh(
  parent: THREE.Object3D,
  name: string,
  geometry: THREE.BufferGeometry,
  material: THREE.Material,
  position: [number, number, number],
  scale: [number, number, number] = [1, 1, 1],
  rotation: [number, number, number] = [0, 0, 0],
) {
  const mesh = new THREE.Mesh(geometry, material);
  mesh.name = name;
  mesh.position.set(...position);
  mesh.scale.set(...scale);
  mesh.rotation.set(...rotation);
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  parent.add(mesh);
  return mesh;
}

function addCapsuleBetween(
  parent: THREE.Object3D,
  name: string,
  start: THREE.Vector3,
  end: THREE.Vector3,
  radius: number,
  material: THREE.Material,
) {
  const pivot = new THREE.Group();
  pivot.name = `${name}-pivot`;
  pivot.position.copy(start);
  parent.add(pivot);

  const localEnd = end.clone().sub(start);
  const distance = localEnd.length();
  const geometry = new THREE.CapsuleGeometry(
    radius,
    Math.max(0.04, distance - radius * 2),
    8,
    20,
  );
  const mesh = new THREE.Mesh(geometry, material);
  mesh.name = name;
  mesh.position.copy(localEnd).multiplyScalar(0.5);
  mesh.quaternion.setFromUnitVectors(Y_AXIS, localEnd.clone().normalize());
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  pivot.add(mesh);
  return { pivot, mesh };
}

function createWhisker(
  parent: THREE.Object3D,
  side: -1 | 1,
  y: number,
  tilt: number,
  material: THREE.Material,
) {
  const start = new THREE.Vector3(side * 0.83, y, 0.62);
  const end = new THREE.Vector3(side * 1.25, y + tilt, 0.68);
  const curve = new THREE.CubicBezierCurve3(
    start,
    new THREE.Vector3(side * 0.96, y + tilt * 0.2, 0.7),
    new THREE.Vector3(side * 1.12, y + tilt * 0.85, 0.69),
    end,
  );
  const whisker = new THREE.Mesh(
    new THREE.TubeGeometry(curve, 12, 0.014, 6, false),
    material,
  );
  whisker.name = `whisker-${side}-${y}`;
  whisker.castShadow = true;
  parent.add(whisker);
  return whisker;
}

function addPearlArc(
  parent: THREE.Object3D,
  name: string,
  count: number,
  width: number,
  centerY: number,
  depth: number,
  drop: number,
  geometry: THREE.BufferGeometry,
  material: THREE.Material,
) {
  const pearls = new THREE.InstancedMesh(geometry, material, count);
  pearls.name = name;
  pearls.castShadow = true;
  const matrix = new THREE.Matrix4();
  const position = new THREE.Vector3();
  const scale = new THREE.Vector3();
  const quaternion = new THREE.Quaternion();
  for (let index = 0; index < count; index += 1) {
    const normalized = count === 1 ? 0 : index / (count - 1);
    const x = (normalized - 0.5) * width;
    const curve = 1 - Math.pow((normalized - 0.5) * 2, 2);
    position.set(x, centerY - curve * drop, depth - Math.abs(x) * 0.08);
    const beadScale = 0.82 + hashNoise(index, count, 19) * 0.28;
    scale.setScalar(beadScale);
    matrix.compose(position, quaternion, scale);
    pearls.setMatrixAt(index, matrix);
  }
  pearls.instanceMatrix.needsUpdate = true;
  parent.add(pearls);
  return pearls;
}

export function createCatDimensionModel(): CatDimensionRuntime {
  const root = new THREE.Group();
  root.name = "cat-dimension-root";
  root.rotation.order = "YXZ";

  const model = new THREE.Group();
  model.name = "cat-character";
  root.add(model);

  const furAlbedo = createProceduralTexture("fur-albedo");
  const furHeight = createProceduralTexture("fur-height");
  const furRoughness = createProceduralTexture("fur-roughness");
  const clothHeight = createProceduralTexture("cloth-height");
  const textures = [furAlbedo, furHeight, furRoughness, clothHeight];

  const furMaterial = new THREE.MeshPhysicalMaterial({
    color: 0xf0c48c,
    map: furAlbedo,
    bumpMap: furHeight,
    bumpScale: 0.014,
    roughnessMap: furRoughness,
    roughness: 0.72,
    metalness: 0,
    sheen: 0.72,
    sheenColor: new THREE.Color(0xffc889),
    sheenRoughness: 0.84,
    envMapIntensity: 0.58,
  });
  const innerEarMaterial = new THREE.MeshPhysicalMaterial({
    color: 0x8d4d3c,
    roughness: 0.82,
    sheen: 0.45,
    sheenColor: new THREE.Color(0xffa987),
  });
  const clothMaterial = new THREE.MeshPhysicalMaterial({
    color: 0x08090d,
    bumpMap: clothHeight,
    bumpScale: 0.006,
    roughnessMap: clothHeight,
    roughness: 0.76,
    sheen: 0.36,
    sheenColor: new THREE.Color(0x3d4663),
    side: THREE.DoubleSide,
  });
  const lacquerMaterial = new THREE.MeshPhysicalMaterial({
    color: 0x09070d,
    roughness: 0.14,
    metalness: 0.06,
    clearcoat: 1,
    clearcoatRoughness: 0.1,
    envMapIntensity: 1.12,
  });
  const bootMaterial = new THREE.MeshPhysicalMaterial({
    color: 0x140711,
    roughness: 0.16,
    metalness: 0.12,
    clearcoat: 1,
    clearcoatRoughness: 0.08,
    envMapIntensity: 1.28,
  });
  const eyeMaterial = new THREE.MeshPhysicalMaterial({
    color: 0x090609,
    roughness: 0.06,
    clearcoat: 1,
    clearcoatRoughness: 0.03,
    envMapIntensity: 1.45,
  });
  const noseMaterial = new THREE.MeshPhysicalMaterial({
    color: 0xe9a51f,
    roughness: 0.24,
    clearcoat: 0.72,
    clearcoatRoughness: 0.12,
  });
  const pearlMaterial = new THREE.MeshPhysicalMaterial({
    color: 0xf6e8df,
    roughness: 0.2,
    metalness: 0.02,
    clearcoat: 0.78,
    iridescence: 0.35,
    iridescenceIOR: 1.3,
  });
  const lineMaterial = new THREE.MeshStandardMaterial({
    color: 0x29100c,
    roughness: 0.64,
  });
  const highlightMaterial = new THREE.MeshBasicMaterial({
    color: 0xfffbec,
    toneMapped: false,
  });
  const materials = [
    furMaterial,
    innerEarMaterial,
    clothMaterial,
    lacquerMaterial,
    bootMaterial,
    eyeMaterial,
    noseMaterial,
    pearlMaterial,
    lineMaterial,
    highlightMaterial,
  ];

  const sphere = new THREE.SphereGeometry(1, 48, 36);
  const smallSphere = new THREE.SphereGeometry(1, 24, 18);
  const earGeometry = createEarGeometry();
  const innerEarGeometry = createEarGeometry(0.16);
  const geometries: THREE.BufferGeometry[] = [
    sphere,
    smallSphere,
    earGeometry,
    innerEarGeometry,
  ];

  const torsoPivot = new THREE.Group();
  torsoPivot.name = "torso-pivot";
  model.add(torsoPivot);
  addMesh(torsoPivot, "plush-torso", sphere, furMaterial, [0, 0.02, 0], [0.67, 0.82, 0.5]);

  const garmentGeometry = new RoundedBoxGeometry(1.17, 1.12, 1.12, 8, 0.18);
  const shortsGeometry = new RoundedBoxGeometry(1.14, 0.44, 1.06, 8, 0.16);
  geometries.push(garmentGeometry, shortsGeometry);
  addMesh(torsoPivot, "black-garment", garmentGeometry, clothMaterial, [0, 0.01, 0.02]);
  addMesh(torsoPivot, "black-shorts", shortsGeometry, clothMaterial, [0, -0.47, 0.02]);

  const headPivot = new THREE.Group();
  headPivot.name = "head-pivot";
  model.add(headPivot);
  addMesh(headPivot, "cat-head", sphere, furMaterial, [0, 1.22, 0], [1.15, 0.91, 0.72]);
  addMesh(headPivot, "left-cheek", sphere, furMaterial, [-0.55, 1.08, 0.3], [0.62, 0.5, 0.45]);
  addMesh(headPivot, "right-cheek", sphere, furMaterial, [0.55, 1.08, 0.3], [0.62, 0.5, 0.45]);

  for (const side of [-1, 1] as const) {
    addMesh(
      headPivot,
      side === -1 ? "left-ear" : "right-ear",
      earGeometry,
      furMaterial,
      [side * 0.65, 2.03, -0.02],
      [1, 1, 1],
      [0, side * 0.08, side * -0.08],
    );
    addMesh(
      headPivot,
      side === -1 ? "left-inner-ear" : "right-inner-ear",
      innerEarGeometry,
      innerEarMaterial,
      [side * 0.65, 2.02, 0.24],
      [0.66, 0.66, 0.66],
      [0, side * 0.08, side * -0.08],
    );
  }

  const catchlightMeshes: THREE.Mesh[] = [];
  for (const side of [-1, 1] as const) {
    const eye = addMesh(
      headPivot,
      side === -1 ? "left-eye" : "right-eye",
      sphere,
      eyeMaterial,
      [side * 0.43, 1.31, 0.7],
      [0.12, 0.21, 0.105],
    );
    const catchlight = addMesh(
      headPivot,
      side === -1 ? "left-eye-catchlight" : "right-eye-catchlight",
      smallSphere,
      highlightMaterial,
      [side * 0.43 - 0.028, 1.385, 0.797],
      [0.027, 0.043, 0.018],
    );
    eye.userData.feature = "glossy-eye";
    catchlightMeshes.push(catchlight);
  }
  addMesh(headPivot, "cat-nose", sphere, noseMaterial, [0, 1.08, 0.78], [0.14, 0.095, 0.11]);

  createWhisker(headPivot, -1, 1.2, 0.055, lineMaterial);
  createWhisker(headPivot, -1, 1.08, 0, lineMaterial);
  createWhisker(headPivot, -1, 0.96, -0.07, lineMaterial);
  createWhisker(headPivot, 1, 1.2, 0.055, lineMaterial);
  createWhisker(headPivot, 1, 1.08, 0, lineMaterial);
  createWhisker(headPivot, 1, 0.96, -0.07, lineMaterial);

  const bowPivot = new THREE.Group();
  bowPivot.name = "bow-pivot";
  bowPivot.position.set(0.69, 1.97, 0.58);
  headPivot.add(bowPivot);
  addMesh(bowPivot, "bow-left-loop", sphere, lacquerMaterial, [-0.26, 0.13, 0], [0.34, 0.43, 0.2], [0, 0.1, -0.56]);
  addMesh(bowPivot, "bow-right-loop", sphere, lacquerMaterial, [0.27, -0.03, 0], [0.36, 0.43, 0.2], [0, -0.08, 0.55]);
  addMesh(bowPivot, "bow-knot", sphere, lacquerMaterial, [0, 0.04, 0.12], [0.19, 0.2, 0.17]);

  const leftArm = addCapsuleBetween(
    model,
    "left-arm",
    new THREE.Vector3(-0.5, 0.38, 0),
    new THREE.Vector3(-1.18, -0.12, 0.1),
    0.22,
    furMaterial,
  );
  const rightArm = addCapsuleBetween(
    model,
    "right-arm",
    new THREE.Vector3(0.5, 0.38, 0),
    new THREE.Vector3(1.18, -0.12, 0.1),
    0.22,
    furMaterial,
  );
  addMesh(model, "left-paw", sphere, furMaterial, [-1.25, -0.17, 0.12], [0.31, 0.23, 0.25], [0, 0, -0.22]);
  addMesh(model, "right-paw", sphere, furMaterial, [1.25, -0.17, 0.12], [0.31, 0.23, 0.25], [0, 0, 0.22]);

  const leftLeg = addCapsuleBetween(
    model,
    "left-leg",
    new THREE.Vector3(-0.28, -0.42, 0),
    new THREE.Vector3(-0.29, -1.08, 0.02),
    0.22,
    furMaterial,
  );
  const rightLeg = addCapsuleBetween(
    model,
    "right-leg",
    new THREE.Vector3(0.28, -0.42, 0),
    new THREE.Vector3(0.29, -1.08, 0.02),
    0.22,
    furMaterial,
  );

  const bootGeometry = new RoundedBoxGeometry(0.48, 1.02, 0.64, 8, 0.2);
  geometries.push(bootGeometry);
  for (const side of [-1, 1] as const) {
    addMesh(
      model,
      side === -1 ? "left-boot" : "right-boot",
      bootGeometry,
      bootMaterial,
      [side * 0.29, -1.58, 0.08],
    );
    addMesh(
      model,
      side === -1 ? "left-boot-toe" : "right-boot-toe",
      sphere,
      bootMaterial,
      [side * 0.29, -2.02, 0.25],
      [0.26, 0.22, 0.41],
    );
  }

  const pearlGeometry = new THREE.SphereGeometry(0.058, 12, 9);
  geometries.push(pearlGeometry);
  addPearlArc(model, "necklace-pearls", 17, 0.88, 0.56, 0.66, 0.2, pearlGeometry, pearlMaterial);
  addPearlArc(model, "waist-pearls", 23, 1.02, -0.26, 0.64, 0.025, pearlGeometry, pearlMaterial);

  const badgePivot = new THREE.Group();
  badgePivot.name = "chest-badge";
  badgePivot.position.set(0.34, 0.14, 0.64);
  model.add(badgePivot);
  const badgeRingGeometry = new THREE.TorusGeometry(0.11, 0.018, 6, 20);
  const badgeEarGeometry = new THREE.ConeGeometry(0.035, 0.075, 3);
  geometries.push(badgeRingGeometry, badgeEarGeometry);
  addMesh(badgePivot, "badge-head", badgeRingGeometry, pearlMaterial, [0, 0, 0]);
  addMesh(badgePivot, "badge-ear-left", badgeEarGeometry, pearlMaterial, [-0.055, 0.105, 0], [1, 1, 0.7], [0, 0, -0.18]);
  addMesh(badgePivot, "badge-ear-right", badgeEarGeometry, pearlMaterial, [0.055, 0.105, 0], [1, 1, 0.7], [0, 0, 0.18]);

  const sockets = {
    head: new THREE.Vector3(0, 0.66, 0),
    leftShoulder: new THREE.Vector3(-0.5, 0.38, 0),
    rightShoulder: new THREE.Vector3(0.5, 0.38, 0),
    leftHip: new THREE.Vector3(-0.28, -0.42, 0),
    rightHip: new THREE.Vector3(0.28, -0.42, 0),
  };
  root.userData.sculptRuntime = {
    method: "img2threejs",
    modelVersion: "2.0.0",
    sourceEvidence: "single-front-reference",
    inferredSurfaces: ["head-side-depth", "body-side-depth", "rear-head", "rear-garment"],
    nodes: {
      root,
      model,
      head: headPivot,
      torso: torsoPivot,
      bow: bowPivot,
      leftArm: leftArm.pivot,
      rightArm: rightArm.pivot,
      leftLeg: leftLeg.pivot,
      rightLeg: rightLeg.pivot,
      badge: badgePivot,
    },
    sockets,
    colliders: [
      { id: "head", type: "ellipsoid", scale: [1.15, 0.91, 0.72] },
      { id: "torso", type: "capsule", scale: [0.67, 0.82, 0.5] },
      { id: "boots", type: "compound-box" },
    ],
  };

  const update = (elapsed: number) => {
    const breath = Math.sin(elapsed * 1.7) * 0.008;
    torsoPivot.scale.set(1 - breath * 0.24, 1 + breath, 1 + breath * 0.55);
    headPivot.rotation.z = Math.sin(elapsed * 0.68) * 0.008;
    headPivot.position.y = Math.sin(elapsed * 1.1) * 0.012;
    bowPivot.rotation.y = Math.sin(elapsed * 0.82) * 0.026;
    leftArm.pivot.rotation.y = Math.sin(elapsed * 0.74) * 0.014;
    rightArm.pivot.rotation.y = -Math.sin(elapsed * 0.74) * 0.014;
    catchlightMeshes.forEach((mesh) => {
      const pulse = 0.96 + Math.sin(elapsed * 1.2) * 0.04;
      mesh.scale.set(0.027 * pulse, 0.043 * pulse, 0.018 * pulse);
    });
  };

  const dispose = () => {
    const geometrySet = new Set<THREE.BufferGeometry>(geometries);
    const materialSet = new Set<THREE.Material>(materials);
    root.traverse((object) => {
      if (object instanceof THREE.Mesh) {
        geometrySet.add(object.geometry);
        const objectMaterials = Array.isArray(object.material)
          ? object.material
          : [object.material];
        objectMaterials.forEach((material) => materialSet.add(material));
      }
    });
    geometrySet.forEach((geometry) => geometry.dispose());
    materialSet.forEach((material) => material.dispose());
    textures.forEach((texture) => texture.dispose());
  };

  return { root, update, dispose };
}
