"use client";

import { useEffect, useRef, useState, type MutableRefObject } from "react";
import * as THREE from "three";

export type CatMotionState = {
  rotateX: number;
  rotateY: number;
  scale: number;
  x: number;
  y: number;
  z: number;
  blur: number;
  lightX: number;
  lightY: number;
};

type CatReliefSceneProps = {
  motionRef: MutableRefObject<CatMotionState>;
  onReady?: () => void;
};

const CUTOUT_CROP = {
  offsetX: 0.36,
  offsetY: 0.13,
  repeatX: 0.28,
  repeatY: 0.7,
};

const VERTEX_SHADER = `
  uniform sampler2D uTexture;
  uniform float uTime;
  varying vec2 vUv;
  varying vec3 vWorldPosition;
  varying float vRelief;

  void main() {
    vUv = uv;
    vec4 texel = texture2D(uTexture, uv);
    float mask = smoothstep(0.04, 0.72, texel.a);
    float dome = sin(uv.x * 3.14159265) * sin(uv.y * 3.14159265);
    float face = exp(
      -pow((uv.x - 0.50) * 3.0, 2.0)
      -pow((uv.y - 0.67) * 4.2, 2.0)
    );
    float torso = exp(
      -pow((uv.x - 0.50) * 4.0, 2.0)
      -pow((uv.y - 0.37) * 4.8, 2.0)
    );
    float breathing = sin(uTime * 1.15 + uv.y * 5.0) * 0.008;
    float relief = mask * (
      0.055
      + dome * 0.15
      + face * 0.23
      + torso * 0.08
      + breathing
    );

    vec3 transformed = position;
    transformed.z += relief;
    transformed.x += (face * mask) * (uv.x - 0.5) * 0.055;
    vRelief = relief;
    vec4 world = modelMatrix * vec4(transformed, 1.0);
    vWorldPosition = world.xyz;
    gl_Position = projectionMatrix * viewMatrix * world;
  }
`;

const FRAGMENT_SHADER = `
  uniform sampler2D uTexture;
  uniform vec3 uRimColor;
  uniform vec2 uLightPosition;
  varying vec2 vUv;
  varying vec3 vWorldPosition;
  varying float vRelief;

  void main() {
    vec4 texel = texture2D(uTexture, vUv);
    if (texel.a < 0.055) discard;

    vec3 normal = normalize(cross(dFdx(vWorldPosition), dFdy(vWorldPosition)));
    if (!gl_FrontFacing) normal = -normal;
    vec3 viewDirection = normalize(cameraPosition - vWorldPosition);
    vec3 keyLight = normalize(vec3(
      (uLightPosition.x - 0.5) * 1.3,
      (0.5 - uLightPosition.y) * 1.1,
      1.35
    ));
    float diffuse = max(dot(normal, keyLight), 0.0);
    float rim = pow(1.0 - max(dot(normal, viewDirection), 0.0), 2.3);
    float specular = pow(max(dot(reflect(-keyLight, normal), viewDirection), 0.0), 28.0);
    vec3 color = texel.rgb * (0.76 + diffuse * 0.34);
    color += uRimColor * rim * (0.38 + vRelief * 1.7);
    color += vec3(1.0, 0.96, 0.82) * specular * 0.48;
    gl_FragColor = vec4(color, texel.a);
  }
`;

function createParticleField(count: number) {
  const geometry = new THREE.BufferGeometry();
  const positions = new Float32Array(count * 3);
  const sizes = new Float32Array(count);
  for (let index = 0; index < count; index += 1) {
    const radius = 2.8 + Math.random() * 4.6;
    const angle = Math.random() * Math.PI * 2;
    positions[index * 3] = Math.cos(angle) * radius;
    positions[index * 3 + 1] = (Math.random() - 0.5) * 6.5;
    positions[index * 3 + 2] = -2.5 + Math.random() * 3.7;
    sizes[index] = 0.5 + Math.random() * 1.4;
  }
  geometry.setAttribute("position", new THREE.BufferAttribute(positions, 3));
  geometry.setAttribute("aSize", new THREE.BufferAttribute(sizes, 1));
  return geometry;
}

function createGlowTexture() {
  const canvas = document.createElement("canvas");
  canvas.width = 256;
  canvas.height = 256;
  const context = canvas.getContext("2d");
  if (context) {
    const gradient = context.createRadialGradient(128, 128, 8, 128, 128, 128);
    gradient.addColorStop(0, "rgba(199,255,47,0.78)");
    gradient.addColorStop(0.2, "rgba(110,242,255,0.25)");
    gradient.addColorStop(0.58, "rgba(80,72,190,0.07)");
    gradient.addColorStop(1, "rgba(0,0,0,0)");
    context.fillStyle = gradient;
    context.fillRect(0, 0, 256, 256);
  }
  return new THREE.CanvasTexture(canvas);
}

export default function CatReliefScene({ motionRef, onReady }: CatReliefSceneProps) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [webglError, setWebglError] = useState("");

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    let disposed = false;
    let frameId = 0;
    let errorTimeoutId: number | null = null;
    let resizeObserver: ResizeObserver | null = null;
    const disposables: Array<{ dispose: () => void }> = [];

    try {
      const renderer = new THREE.WebGLRenderer({
        canvas,
        alpha: true,
        antialias: true,
        powerPreference: "high-performance",
      });
      renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.7));
      renderer.setClearColor(0x000000, 0);
      renderer.outputColorSpace = THREE.SRGBColorSpace;
      renderer.toneMapping = THREE.ACESFilmicToneMapping;
      renderer.toneMappingExposure = 1.12;
      disposables.push(renderer);

      const scene = new THREE.Scene();
      const camera = new THREE.PerspectiveCamera(32, 1, 0.1, 50);
      camera.position.set(0, 0.12, 8.5);

      const character = new THREE.Group();
      character.rotation.order = "YXZ";
      scene.add(character);

      const particleGeometry = createParticleField(700);
      const particleMaterial = new THREE.PointsMaterial({
        color: 0x6ef2ff,
        size: 0.018,
        transparent: true,
        opacity: 0.56,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
      });
      const particles = new THREE.Points(particleGeometry, particleMaterial);
      scene.add(particles);
      disposables.push(particleGeometry, particleMaterial);

      const ringMaterial = new THREE.MeshBasicMaterial({
        color: 0x6ef2ff,
        wireframe: true,
        transparent: true,
        opacity: 0.075,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
      });
      const ringGeometry = new THREE.TorusGeometry(2.85, 0.012, 8, 160);
      const outerRing = new THREE.Mesh(ringGeometry, ringMaterial);
      outerRing.rotation.x = Math.PI * 0.64;
      outerRing.position.z = -1.1;
      scene.add(outerRing);
      const secondRing = outerRing.clone();
      secondRing.scale.setScalar(0.77);
      secondRing.rotation.y = Math.PI * 0.28;
      secondRing.material = ringMaterial.clone();
      (secondRing.material as THREE.MeshBasicMaterial).color.setHex(0xc7ff2f);
      scene.add(secondRing);
      disposables.push(
        ringGeometry,
        ringMaterial,
        secondRing.material as THREE.Material,
      );

      const glowTexture = createGlowTexture();
      glowTexture.colorSpace = THREE.SRGBColorSpace;
      const glowMaterial = new THREE.SpriteMaterial({
        map: glowTexture,
        transparent: true,
        opacity: 0.58,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
      });
      const glow = new THREE.Sprite(glowMaterial);
      glow.scale.set(7.2, 7.2, 1);
      glow.position.z = -1.45;
      scene.add(glow);
      disposables.push(glowTexture, glowMaterial);

      const textureLoader = new THREE.TextureLoader();
      textureLoader.load(
        "/cat-cutout.png",
        (texture) => {
          if (disposed) {
            texture.dispose();
            return;
          }
          texture.colorSpace = THREE.SRGBColorSpace;
          texture.wrapS = THREE.ClampToEdgeWrapping;
          texture.wrapT = THREE.ClampToEdgeWrapping;
          texture.magFilter = THREE.LinearFilter;
          texture.minFilter = THREE.LinearMipmapLinearFilter;

          const geometry = new THREE.PlaneGeometry(2.14, 3.46, 72, 104);
          const uv = geometry.getAttribute("uv") as THREE.BufferAttribute;
          for (let index = 0; index < uv.count; index += 1) {
            uv.setXY(
              index,
              CUTOUT_CROP.offsetX + uv.getX(index) * CUTOUT_CROP.repeatX,
              CUTOUT_CROP.offsetY + uv.getY(index) * CUTOUT_CROP.repeatY,
            );
          }
          uv.needsUpdate = true;

          const reliefMaterial = new THREE.ShaderMaterial({
            uniforms: {
              uTexture: { value: texture },
              uTime: { value: 0 },
              uRimColor: { value: new THREE.Color(0x71f3ff) },
              uLightPosition: { value: new THREE.Vector2(0.5, 0.35) },
            },
            vertexShader: VERTEX_SHADER,
            fragmentShader: FRAGMENT_SHADER,
            transparent: true,
            alphaTest: 0.04,
            side: THREE.DoubleSide,
            depthWrite: true,
          });

          const relief = new THREE.Mesh(geometry, reliefMaterial);
          relief.position.z = 0.09;
          relief.renderOrder = 10;
          character.add(relief);

          const silhouetteMaterial = new THREE.MeshBasicMaterial({
            map: texture,
            transparent: true,
            alphaTest: 0.08,
            color: 0x14252b,
            opacity: 0.8,
            side: THREE.DoubleSide,
            depthWrite: true,
          });
          for (let layer = 1; layer <= 11; layer += 1) {
            const sliceMaterial = silhouetteMaterial.clone();
            sliceMaterial.color.set(
              layer % 3 === 0 ? 0x34543d : layer % 2 === 0 ? 0x183c45 : 0x1b2234,
            );
            sliceMaterial.opacity = 0.28 + layer * 0.035;
            const slice = new THREE.Mesh(geometry, sliceMaterial);
            slice.position.z = 0.09 - layer * 0.035;
            slice.scale.setScalar(1 + layer * 0.0007);
            slice.renderOrder = 9 - layer;
            character.add(slice);
            disposables.push(sliceMaterial);
          }

          const haloMaterial = new THREE.MeshBasicMaterial({
            map: texture,
            transparent: true,
            alphaTest: 0.055,
            color: 0x6ef2ff,
            opacity: 0.19,
            depthWrite: false,
            blending: THREE.AdditiveBlending,
          });
          const halo = new THREE.Mesh(geometry, haloMaterial);
          halo.scale.setScalar(1.035);
          halo.position.z = -0.36;
          halo.renderOrder = 1;
          character.add(halo);

          character.userData.reliefMaterial = reliefMaterial;
          disposables.push(
            texture,
            geometry,
            reliefMaterial,
            silhouetteMaterial,
            haloMaterial,
          );
          onReady?.();
        },
        undefined,
        () => {
          if (!disposed) setWebglError("立体角色纹理加载失败");
        },
      );

      const current = {
        rotateX: 0,
        rotateY: 0,
        scale: 1,
        x: 0,
        y: 0,
        z: 0,
      };
      const timer = new THREE.Timer();
      timer.connect(document);
      disposables.push(timer);

      const resize = () => {
        const width = Math.max(1, canvas.clientWidth);
        const height = Math.max(1, canvas.clientHeight);
        renderer.setSize(width, height, false);
        camera.aspect = width / height;
        camera.updateProjectionMatrix();
      };
      resizeObserver = new ResizeObserver(resize);
      resizeObserver.observe(canvas);
      resize();

      const render = (timestamp?: number) => {
        if (disposed) return;
        timer.update(timestamp);
        const delta = Math.min(timer.getDelta(), 0.05);
        const elapsed = timer.getElapsed();
        const target = motionRef.current;
        const easing = 1 - Math.pow(0.001, delta);
        current.rotateX = THREE.MathUtils.lerp(
          current.rotateX,
          THREE.MathUtils.degToRad(target.rotateX),
          easing,
        );
        current.rotateY = THREE.MathUtils.lerp(
          current.rotateY,
          THREE.MathUtils.degToRad(target.rotateY),
          easing,
        );
        current.scale = THREE.MathUtils.lerp(current.scale, target.scale, easing * 0.82);
        current.x = THREE.MathUtils.lerp(current.x, target.x / 92, easing);
        current.y = THREE.MathUtils.lerp(current.y, -target.y / 92, easing);
        current.z = THREE.MathUtils.lerp(current.z, (target.z - 42) / 150, easing);

        character.rotation.x = current.rotateX + Math.sin(elapsed * 0.72) * 0.018;
        character.rotation.y = current.rotateY + Math.sin(elapsed * 0.43) * 0.025;
        character.position.set(
          current.x,
          current.y + Math.sin(elapsed * 0.9) * 0.035,
          current.z,
        );
        character.scale.setScalar(current.scale);
        const reliefMaterial = character.userData.reliefMaterial as
          | THREE.ShaderMaterial
          | undefined;
        if (reliefMaterial) {
          reliefMaterial.uniforms.uTime.value = elapsed;
          reliefMaterial.uniforms.uLightPosition.value.set(
            target.lightX / 100,
            target.lightY / 100,
          );
        }
        particles.rotation.y = elapsed * 0.022;
        particles.rotation.z = elapsed * 0.009;
        outerRing.rotation.z = elapsed * 0.08;
        secondRing.rotation.z = -elapsed * 0.11;
        glow.material.rotation = elapsed * 0.035;
        renderer.render(scene, camera);
        frameId = requestAnimationFrame(render);
      };
      frameId = requestAnimationFrame(render);
    } catch {
      errorTimeoutId = window.setTimeout(() => {
        if (!disposed) setWebglError("当前设备无法启动 WebGL 立体场景");
      }, 0);
    }

    return () => {
      disposed = true;
      cancelAnimationFrame(frameId);
      if (errorTimeoutId !== null) window.clearTimeout(errorTimeoutId);
      resizeObserver?.disconnect();
      disposables.forEach((item) => item.dispose());
    };
  }, [motionRef, onReady]);

  return (
    <div className="gesture-cat-webgl" role="img" aria-label="可通过手势旋转的立体猫咪">
      <canvas ref={canvasRef} />
      {webglError && <div className="gesture-cat-webgl-error">{webglError}</div>}
    </div>
  );
}
