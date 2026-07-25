"use client";

import { useEffect, useRef, useState, type MutableRefObject } from "react";
import * as THREE from "three";
import { RoomEnvironment } from "three/addons/environments/RoomEnvironment.js";
import { createCatDimensionModel } from "./createCatDimensionModel";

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

function createParticleField(count: number) {
  const geometry = new THREE.BufferGeometry();
  const positions = new Float32Array(count * 3);
  for (let index = 0; index < count; index += 1) {
    const radius = 2.8 + Math.random() * 4.4;
    const angle = Math.random() * Math.PI * 2;
    positions[index * 3] = Math.cos(angle) * radius;
    positions[index * 3 + 1] = (Math.random() - 0.5) * 6.4;
    positions[index * 3 + 2] = -2.8 + Math.random() * 4.2;
  }
  geometry.setAttribute("position", new THREE.BufferAttribute(positions, 3));
  return geometry;
}

function createGlowTexture() {
  const canvas = document.createElement("canvas");
  canvas.width = 256;
  canvas.height = 256;
  const context = canvas.getContext("2d");
  if (context) {
    const gradient = context.createRadialGradient(128, 128, 5, 128, 128, 128);
    gradient.addColorStop(0, "rgba(199,255,47,0.72)");
    gradient.addColorStop(0.2, "rgba(110,242,255,0.28)");
    gradient.addColorStop(0.62, "rgba(80,72,190,0.06)");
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
    let readyFrameId = 0;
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
      renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.65));
      renderer.setClearColor(0x000000, 0);
      renderer.outputColorSpace = THREE.SRGBColorSpace;
      renderer.toneMapping = THREE.ACESFilmicToneMapping;
      renderer.toneMappingExposure = 1;
      renderer.shadowMap.enabled = true;
      renderer.shadowMap.type = THREE.VSMShadowMap;
      disposables.push(renderer);

      const scene = new THREE.Scene();
      const camera = new THREE.PerspectiveCamera(31, 1, 0.1, 60);
      camera.position.set(0, 0.22, 8.9);
      camera.lookAt(0, 0.12, 0);

      const room = new RoomEnvironment();
      const pmremGenerator = new THREE.PMREMGenerator(renderer);
      const environment = pmremGenerator.fromScene(room, 0.04);
      scene.environment = environment.texture;
      scene.environmentIntensity = 0.58;
      disposables.push(pmremGenerator, environment);

      const character = new THREE.Group();
      character.name = "gesture-controlled-character";
      character.rotation.order = "YXZ";
      scene.add(character);

      const catModel = createCatDimensionModel();
      character.add(catModel.root);
      disposables.push(catModel);

      const hemisphere = new THREE.HemisphereLight(0xbfefff, 0x211326, 1.08);
      scene.add(hemisphere);

      const keyLight = new THREE.SpotLight(0xffe7c4, 108, 18, Math.PI / 5.4, 0.48, 1.25);
      keyLight.position.set(3.6, 5.2, 5.2);
      keyLight.target.position.set(0, 0.15, 0);
      keyLight.castShadow = true;
      keyLight.shadow.mapSize.set(1024, 1024);
      keyLight.shadow.radius = 5;
      keyLight.shadow.blurSamples = 12;
      keyLight.shadow.bias = -0.0002;
      keyLight.shadow.normalBias = 0.045;
      keyLight.shadow.camera.near = 1;
      keyLight.shadow.camera.far = 18;
      scene.add(keyLight, keyLight.target);

      const cyanRim = new THREE.PointLight(0x6ef2ff, 34, 13, 1.65);
      cyanRim.position.set(-3.4, 1.8, -2.2);
      scene.add(cyanRim);
      const limeRim = new THREE.PointLight(0xc7ff2f, 24, 11, 1.7);
      limeRim.position.set(3.2, -0.6, -1.5);
      scene.add(limeRim);

      const shadowMaterial = new THREE.ShadowMaterial({
        color: 0x02030a,
        opacity: 0.32,
        transparent: true,
      });
      const shadowGeometry = new THREE.CircleGeometry(2.05, 72);
      const shadow = new THREE.Mesh(shadowGeometry, shadowMaterial);
      shadow.rotation.x = -Math.PI / 2;
      shadow.position.set(0, -2.25, 0.1);
      shadow.receiveShadow = true;
      scene.add(shadow);
      disposables.push(shadowMaterial, shadowGeometry);

      const floorRingMaterial = new THREE.MeshBasicMaterial({
        color: 0x6ef2ff,
        transparent: true,
        opacity: 0.22,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
      });
      const floorRingGeometry = new THREE.TorusGeometry(1.55, 0.014, 8, 160);
      const floorRing = new THREE.Mesh(floorRingGeometry, floorRingMaterial);
      floorRing.position.y = -2.22;
      floorRing.rotation.x = Math.PI / 2;
      scene.add(floorRing);
      disposables.push(floorRingMaterial, floorRingGeometry);

      const particleGeometry = createParticleField(520);
      const particleMaterial = new THREE.PointsMaterial({
        color: 0x6ef2ff,
        size: 0.022,
        transparent: true,
        opacity: 0.54,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
      });
      const particles = new THREE.Points(particleGeometry, particleMaterial);
      scene.add(particles);
      disposables.push(particleGeometry, particleMaterial);

      const orbitMaterial = new THREE.MeshBasicMaterial({
        color: 0x6ef2ff,
        wireframe: true,
        transparent: true,
        opacity: 0.06,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
      });
      const orbitGeometry = new THREE.TorusGeometry(2.92, 0.012, 8, 160);
      const outerOrbit = new THREE.Mesh(orbitGeometry, orbitMaterial);
      outerOrbit.rotation.x = Math.PI * 0.64;
      outerOrbit.position.z = -1.15;
      scene.add(outerOrbit);
      const innerOrbit = outerOrbit.clone();
      innerOrbit.scale.setScalar(0.76);
      innerOrbit.rotation.y = Math.PI * 0.31;
      innerOrbit.material = orbitMaterial.clone();
      (innerOrbit.material as THREE.MeshBasicMaterial).color.setHex(0xc7ff2f);
      scene.add(innerOrbit);
      disposables.push(
        orbitGeometry,
        orbitMaterial,
        innerOrbit.material as THREE.Material,
      );

      const glowTexture = createGlowTexture();
      glowTexture.colorSpace = THREE.SRGBColorSpace;
      const glowMaterial = new THREE.SpriteMaterial({
        map: glowTexture,
        transparent: true,
        opacity: 0.47,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
      });
      const glow = new THREE.Sprite(glowMaterial);
      glow.scale.set(7.4, 7.4, 1);
      glow.position.z = -2.3;
      scene.add(glow);
      disposables.push(glowTexture, glowMaterial);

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
        const easing = 1 - Math.pow(0.0018, delta);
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
        current.scale = THREE.MathUtils.lerp(current.scale, target.scale, easing * 0.78);
        current.x = THREE.MathUtils.lerp(current.x, target.x / 100, easing);
        current.y = THREE.MathUtils.lerp(current.y, -target.y / 100, easing);
        current.z = THREE.MathUtils.lerp(current.z, (target.z - 42) / 135, easing);

        character.rotation.x = current.rotateX + Math.sin(elapsed * 0.72) * 0.01;
        character.rotation.y = current.rotateY;
        character.position.set(
          current.x,
          current.y + Math.sin(elapsed * 0.9) * 0.025,
          current.z,
        );
        character.scale.setScalar(current.scale);
        catModel.update(elapsed);

        keyLight.position.x = THREE.MathUtils.lerp(-4.4, 4.4, target.lightX / 100);
        keyLight.position.y = THREE.MathUtils.lerp(5.6, 2.4, target.lightY / 100);
        particles.rotation.y = elapsed * 0.024;
        particles.rotation.z = elapsed * 0.008;
        outerOrbit.rotation.z = elapsed * 0.075;
        innerOrbit.rotation.z = -elapsed * 0.105;
        floorRing.rotation.z = elapsed * 0.08;
        glow.material.rotation = elapsed * 0.03;
        renderer.render(scene, camera);
        frameId = requestAnimationFrame(render);
      };
      frameId = requestAnimationFrame(render);
      readyFrameId = requestAnimationFrame(() => {
        if (!disposed) onReady?.();
      });
    } catch {
      errorTimeoutId = window.setTimeout(() => {
        if (!disposed) setWebglError("当前设备无法启动 WebGL 立体场景");
      }, 0);
    }

    return () => {
      disposed = true;
      cancelAnimationFrame(frameId);
      cancelAnimationFrame(readyFrameId);
      if (errorTimeoutId !== null) window.clearTimeout(errorTimeoutId);
      resizeObserver?.disconnect();
      disposables.reverse().forEach((item) => item.dispose());
    };
  }, [motionRef, onReady]);

  return (
    <div
      className="gesture-cat-webgl"
      role="img"
      aria-label="可通过手势进行 360 度旋转的真实体积猫咪角色"
    >
      <canvas ref={canvasRef} />
      {webglError && <div className="gesture-cat-webgl-error">{webglError}</div>}
    </div>
  );
}
