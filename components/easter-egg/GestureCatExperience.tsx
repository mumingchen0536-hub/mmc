"use client";

import type { NormalizedLandmark } from "@mediapipe/tasks-vision";
import Image from "next/image";
import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type CSSProperties,
  type PointerEvent as ReactPointerEvent,
  type WheelEvent as ReactWheelEvent,
} from "react";
import { getHandLandmarker } from "@/lib/hands/runtime";

type ControlSource = "gesture" | "pointer";

type MotionState = {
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

const INITIAL_MOTION: MotionState = {
  rotateX: 0,
  rotateY: 0,
  scale: 1,
  x: 0,
  y: 0,
  z: 42,
  blur: 0,
  lightX: 50,
  lightY: 35,
};

const HAND_CONNECTIONS = [
  [0, 1], [1, 2], [2, 3], [3, 4],
  [0, 5], [5, 6], [6, 7], [7, 8],
  [5, 9], [9, 10], [10, 11], [11, 12],
  [9, 13], [13, 14], [14, 15], [15, 16],
  [13, 17], [17, 18], [18, 19], [19, 20], [0, 17],
] as const;
const PALM_POINTS = [0, 5, 9, 13, 17] as const;

const clamp = (value: number, minimum: number, maximum: number) =>
  Math.min(maximum, Math.max(minimum, value));
const lerp = (from: number, to: number, amount: number) =>
  from + (to - from) * amount;
const pointDistance = (
  first: Pick<NormalizedLandmark, "x" | "y">,
  second: Pick<NormalizedLandmark, "x" | "y">,
) => Math.hypot(first.x - second.x, first.y - second.y);

function palmCenter(hand: NormalizedLandmark[]) {
  return PALM_POINTS.reduce(
    (center, index) => ({
      x: center.x + hand[index].x / PALM_POINTS.length,
      y: center.y + hand[index].y / PALM_POINTS.length,
    }),
    { x: 0, y: 0 },
  );
}

function motionFromHands(hands: NormalizedLandmark[][]): MotionState {
  const centers = hands.map(palmCenter);
  const center = centers.reduce(
    (average, point) => ({
      x: average.x + point.x / centers.length,
      y: average.y + point.y / centers.length,
    }),
    { x: 0, y: 0 },
  );
  const mirroredX = 1 - center.x;
  const handSize = hands.reduce(
    (total, hand) => total + pointDistance(hand[0], hand[12]) / hands.length,
    0,
  );
  const depth = clamp((handSize - 0.2) / 0.34, 0, 1);
  const scale = hands.length >= 2
    ? clamp(0.76 + ((pointDistance(centers[0], centers[1]) - 0.14) / 0.48) * 0.82, 0.72, 1.58)
    : clamp(0.82 + ((pointDistance(hands[0][4], hands[0][8]) - 0.025) / 0.19) * 0.52, 0.78, 1.38);

  return {
    rotateX: clamp((center.y - 0.5) * -54, -27, 27),
    rotateY: clamp((mirroredX - 0.5) * 68, -34, 34),
    scale,
    x: clamp((mirroredX - 0.5) * 100, -50, 50),
    y: clamp((center.y - 0.5) * 64, -32, 32),
    z: 22 + depth * 92,
    blur: (1 - depth) * 1.15,
    lightX: clamp(mirroredX * 100, 10, 90),
    lightY: clamp(center.y * 100, 10, 90),
  };
}

function drawHands(
  canvas: HTMLCanvasElement,
  video: HTMLVideoElement,
  hands: NormalizedLandmark[][],
) {
  const width = video.videoWidth || 640;
  const height = video.videoHeight || 480;
  if (canvas.width !== width || canvas.height !== height) {
    canvas.width = width;
    canvas.height = height;
  }
  const context = canvas.getContext("2d");
  if (!context) return;
  context.clearRect(0, 0, width, height);
  context.save();
  context.translate(width, 0);
  context.scale(-1, 1);
  hands.forEach((hand, handIndex) => {
    context.strokeStyle = handIndex === 0 ? "#c7ff2f" : "#6ef2ff";
    context.fillStyle = handIndex === 0 ? "#edffba" : "#d4fbff";
    context.lineWidth = Math.max(2, width / 320);
    context.shadowBlur = 12;
    context.shadowColor = context.strokeStyle;
    HAND_CONNECTIONS.forEach(([start, end]) => {
      context.beginPath();
      context.moveTo(hand[start].x * width, hand[start].y * height);
      context.lineTo(hand[end].x * width, hand[end].y * height);
      context.stroke();
    });
    hand.forEach((point, index) => {
      context.beginPath();
      context.arc(
        point.x * width,
        point.y * height,
        index === 4 || index === 8 ? 5 : 3,
        0,
        Math.PI * 2,
      );
      context.fill();
    });
  });
  context.restore();
}

function clearCanvas(canvas: HTMLCanvasElement | null) {
  if (!canvas) return;
  canvas.getContext("2d")?.clearRect(0, 0, canvas.width, canvas.height);
}

export default function GestureCatExperience({ onClose }: { onClose: () => void }) {
  const stageRef = useRef<HTMLDivElement>(null);
  const cardRef = useRef<HTMLDivElement>(null);
  const videoRef = useRef<HTMLVideoElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const landmarkerRef = useRef<Awaited<ReturnType<typeof getHandLandmarker>> | null>(null);
  const animationFrameRef = useRef<number | null>(null);
  const gestureActiveRef = useRef(false);
  const sessionTokenRef = useRef(0);
  const lastVideoTimeRef = useRef(-1);
  const lastDetectionAtRef = useRef(0);
  const targetMotionRef = useRef<MotionState>({ ...INITIAL_MOTION });
  const currentMotionRef = useRef<MotionState>({ ...INITIAL_MOTION });
  const pointersRef = useRef(new Map<number, { x: number; y: number }>());
  const pointerScaleRef = useRef(1);
  const previousPinchDistanceRef = useRef<number | null>(null);

  const [controlSource, setControlSource] = useState<ControlSource>("gesture");
  const [status, setStatus] = useState("正在唤醒手势引擎");
  const [handsCount, setHandsCount] = useState(0);
  const [cameraError, setCameraError] = useState("");
  const [cameraReady, setCameraReady] = useState(false);

  const stopCamera = useCallback(() => {
    gestureActiveRef.current = false;
    streamRef.current?.getTracks().forEach((track) => track.stop());
    streamRef.current = null;
    if (videoRef.current) videoRef.current.srcObject = null;
    clearCanvas(canvasRef.current);
    setCameraReady(false);
    setHandsCount(0);
  }, []);

  const startGestureControl = useCallback(async () => {
    const token = ++sessionTokenRef.current;
    stopCamera();
    setControlSource("gesture");
    setCameraError("");
    setStatus("正在连接摄像头与手势模型");
    try {
      if (!navigator.mediaDevices?.getUserMedia) {
        throw new DOMException("Camera API unavailable", "NotSupportedError");
      }
      const [stream, landmarker] = await Promise.all([
        navigator.mediaDevices.getUserMedia({
          audio: false,
          video: {
            facingMode: "user",
            width: { ideal: 960 },
            height: { ideal: 720 },
          },
        }),
        getHandLandmarker(),
      ]);
      if (token !== sessionTokenRef.current) {
        stream.getTracks().forEach((track) => track.stop());
        return;
      }
      const video = videoRef.current;
      if (!video) {
        stream.getTracks().forEach((track) => track.stop());
        return;
      }
      streamRef.current = stream;
      landmarkerRef.current = landmarker;
      video.srcObject = stream;
      await video.play();
      if (token !== sessionTokenRef.current) {
        stream.getTracks().forEach((track) => track.stop());
        return;
      }
      lastVideoTimeRef.current = -1;
      lastDetectionAtRef.current = performance.now();
      gestureActiveRef.current = true;
      setCameraReady(true);
      setStatus("举起一只手开始操控");
    } catch (error) {
      if (token !== sessionTokenRef.current) return;
      stopCamera();
      const denied = error instanceof DOMException &&
        (error.name === "NotAllowedError" || error.name === "PermissionDeniedError");
      setCameraError(
        denied
          ? "摄像头权限被拒绝，已切换到鼠标 / 触摸模式。"
          : "手势引擎启动失败，已切换到鼠标 / 触摸模式。",
      );
      setControlSource("pointer");
      setStatus("指针控制已启用");
    }
  }, [stopCamera]);

  const activatePointerControl = useCallback(() => {
    sessionTokenRef.current += 1;
    stopCamera();
    setControlSource("pointer");
    setCameraError("");
    setStatus("移动指针转动，滚轮或双指缩放");
  }, [stopCamera]);

  const closeExperience = useCallback(() => {
    sessionTokenRef.current += 1;
    stopCamera();
    onClose();
  }, [onClose, stopCamera]);

  useEffect(() => {
    const startupFrame = requestAnimationFrame(() => {
      void startGestureControl();
    });
    return () => {
      cancelAnimationFrame(startupFrame);
      sessionTokenRef.current += 1;
      stopCamera();
    };
  }, [startGestureControl, stopCamera]);

  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") closeExperience();
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [closeExperience]);

  useEffect(() => {
    let mounted = true;
    const frame = (timestamp: number) => {
      if (!mounted) return;
      const video = videoRef.current;
      const canvas = canvasRef.current;
      const landmarker = landmarkerRef.current;
      if (
        gestureActiveRef.current &&
        video &&
        canvas &&
        landmarker &&
        video.readyState >= HTMLMediaElement.HAVE_CURRENT_DATA &&
        video.currentTime !== lastVideoTimeRef.current &&
        timestamp - lastDetectionAtRef.current >= 30
      ) {
        lastVideoTimeRef.current = video.currentTime;
        lastDetectionAtRef.current = timestamp;
        try {
          const result = landmarker.detectForVideo(video, timestamp);
          const hands = result.landmarks;
          drawHands(canvas, video, hands);
          setHandsCount((previous) => previous === hands.length ? previous : hands.length);
          if (hands.length) {
            targetMotionRef.current = motionFromHands(hands);
            setStatus(hands.length >= 2 ? "双手空间控制中" : "单手精细控制中");
          } else {
            setStatus("未检测到手，请将手掌放入画面");
            const target = targetMotionRef.current;
            target.rotateX *= 0.94;
            target.rotateY *= 0.94;
            target.x *= 0.94;
            target.y *= 0.94;
          }
        } catch {
          setStatus("手势识别正在恢复");
        }
      }

      const card = cardRef.current;
      if (card) {
        const current = currentMotionRef.current;
        const target = targetMotionRef.current;
        (Object.keys(current) as Array<keyof MotionState>).forEach((key) => {
          current[key] = lerp(current[key], target[key], key === "blur" ? 0.09 : 0.12);
        });
        card.style.setProperty("--cat-rx", `${current.rotateX.toFixed(2)}deg`);
        card.style.setProperty("--cat-ry", `${current.rotateY.toFixed(2)}deg`);
        card.style.setProperty("--cat-scale", current.scale.toFixed(3));
        card.style.setProperty("--cat-x", `${current.x.toFixed(2)}px`);
        card.style.setProperty("--cat-y", `${current.y.toFixed(2)}px`);
        card.style.setProperty("--cat-z", `${current.z.toFixed(2)}px`);
        card.style.setProperty("--cat-blur", `${current.blur.toFixed(2)}px`);
        card.style.setProperty("--cat-light-x", `${current.lightX.toFixed(1)}%`);
        card.style.setProperty("--cat-light-y", `${current.lightY.toFixed(1)}%`);
      }
      animationFrameRef.current = requestAnimationFrame(frame);
    };
    animationFrameRef.current = requestAnimationFrame(frame);
    return () => {
      mounted = false;
      if (animationFrameRef.current) cancelAnimationFrame(animationFrameRef.current);
    };
  }, []);

  const updatePointerMotion = useCallback((clientX: number, clientY: number) => {
    const stage = stageRef.current;
    if (!stage || controlSource !== "pointer") return;
    const bounds = stage.getBoundingClientRect();
    const normalizedX = clamp((clientX - bounds.left) / bounds.width, 0, 1);
    const normalizedY = clamp((clientY - bounds.top) / bounds.height, 0, 1);
    targetMotionRef.current = {
      ...targetMotionRef.current,
      rotateX: (normalizedY - 0.5) * -42,
      rotateY: (normalizedX - 0.5) * 58,
      x: (normalizedX - 0.5) * 74,
      y: (normalizedY - 0.5) * 46,
      lightX: normalizedX * 100,
      lightY: normalizedY * 100,
    };
  }, [controlSource]);

  const handlePointerDown = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (controlSource !== "pointer") return;
    event.currentTarget.setPointerCapture(event.pointerId);
    pointersRef.current.set(event.pointerId, { x: event.clientX, y: event.clientY });
    updatePointerMotion(event.clientX, event.clientY);
  };

  const handlePointerMove = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (controlSource !== "pointer") return;
    if (pointersRef.current.has(event.pointerId) || event.pointerType === "mouse") {
      pointersRef.current.set(event.pointerId, { x: event.clientX, y: event.clientY });
    }
    const pointers = Array.from(pointersRef.current.values());
    if (pointers.length >= 2) {
      const distance = Math.hypot(
        pointers[0].x - pointers[1].x,
        pointers[0].y - pointers[1].y,
      );
      if (previousPinchDistanceRef.current) {
        pointerScaleRef.current = clamp(
          pointerScaleRef.current + (distance - previousPinchDistanceRef.current) / 360,
          0.72,
          1.58,
        );
        targetMotionRef.current.scale = pointerScaleRef.current;
        targetMotionRef.current.z = 28 + (pointerScaleRef.current - 0.72) * 85;
        targetMotionRef.current.blur = Math.max(0, 1.2 - pointerScaleRef.current * 0.8);
      }
      previousPinchDistanceRef.current = distance;
    } else {
      previousPinchDistanceRef.current = null;
      updatePointerMotion(event.clientX, event.clientY);
    }
  };

  const handlePointerUp = (event: ReactPointerEvent<HTMLDivElement>) => {
    pointersRef.current.delete(event.pointerId);
    previousPinchDistanceRef.current = null;
  };

  const handleWheel = (event: ReactWheelEvent<HTMLDivElement>) => {
    if (controlSource !== "pointer") return;
    event.preventDefault();
    pointerScaleRef.current = clamp(
      pointerScaleRef.current - event.deltaY * 0.0012,
      0.72,
      1.58,
    );
    targetMotionRef.current.scale = pointerScaleRef.current;
    targetMotionRef.current.z = 28 + (pointerScaleRef.current - 0.72) * 85;
    targetMotionRef.current.blur = Math.max(0, 1.2 - pointerScaleRef.current * 0.8);
  };

  return (
    <section className="gesture-cat-experience" aria-label="裸眼 3D 手势互动彩蛋">
      <div className="gesture-cat-grid" aria-hidden="true" />
      <div className="gesture-cat-aura gesture-cat-aura-one" aria-hidden="true" />
      <div className="gesture-cat-aura gesture-cat-aura-two" aria-hidden="true" />

      <header className="gesture-cat-header">
        <div className="gesture-cat-brand">
          <span>SECRET MODE</span>
          <strong>CAT DIMENSION</strong>
          <small>SPATIAL GESTURE LAB</small>
        </div>
        <button type="button" className="gesture-cat-close" onClick={closeExperience}>
          <span>ESC</span>返回挑战
        </button>
      </header>

      <div
        ref={stageRef}
        className={`gesture-cat-stage source-${controlSource}`}
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerUp}
        onPointerCancel={handlePointerUp}
        onWheel={handleWheel}
      >
        <div className="gesture-cat-orbit orbit-one" aria-hidden="true" />
        <div className="gesture-cat-orbit orbit-two" aria-hidden="true" />
        <div ref={cardRef} className="gesture-cat-card">
          {Array.from({ length: 7 }, (_, index) => (
            <span
              key={index}
              className="gesture-cat-depth"
              style={{ "--depth-index": index + 1 } as CSSProperties}
            />
          ))}
          <div className="gesture-cat-face">
            <Image
              src="/cat.jpg"
              alt="可通过手势操控的猫咪 3D 卡片"
              fill
              sizes="(max-width: 720px) 88vw, 49vw"
              priority
              unoptimized
              draggable={false}
            />
            <span className="gesture-cat-reflection" aria-hidden="true" />
            <span className="gesture-cat-scan" aria-hidden="true" />
            <div className="gesture-cat-face-meta" aria-hidden="true">
              <span>OBJECT / CAT-01</span>
              <b>LIVE DEPTH</b>
            </div>
          </div>
        </div>
        <div className="gesture-cat-shadow" aria-hidden="true" />
      </div>

      <aside className="gesture-cat-guide">
        <span className="gesture-cat-kicker">CONTROL MAP</span>
        <h2>用双手触碰<br />另一个维度</h2>
        <div className="gesture-cat-guide-list">
          <div><b>01</b><span>左右移动</span><strong>Y 轴旋转</strong></div>
          <div><b>02</b><span>上下移动</span><strong>X 轴旋转</strong></div>
          <div><b>03</b><span>双手拉伸</span><strong>缩放卡片</strong></div>
          <div><b>04</b><span>靠近镜头</span><strong>景深推进</strong></div>
        </div>
      </aside>

      <aside className="gesture-cat-camera-panel">
        <div className="gesture-cat-camera-head">
          <span className={cameraReady ? "is-live" : ""} />
          <strong>{controlSource === "gesture" ? "HAND TRACKING" : "POINTER MODE"}</strong>
          <small>{handsCount}/2 HANDS</small>
        </div>
        <div className="gesture-cat-camera-view">
          <video ref={videoRef} muted playsInline />
          <canvas ref={canvasRef} />
          {!cameraReady && <div className="gesture-cat-camera-empty">NO CAMERA FEED</div>}
        </div>
        <p>{status}</p>
        {cameraError && <div className="gesture-cat-error">{cameraError}</div>}
      </aside>

      <footer className="gesture-cat-controls">
        <div>
          <button
            type="button"
            className={controlSource === "gesture" ? "active" : ""}
            onClick={() => void startGestureControl()}
          >
            手势控制
          </button>
          <button
            type="button"
            className={controlSource === "pointer" ? "active" : ""}
            onClick={activatePointerControl}
          >
            鼠标 / 触摸
          </button>
        </div>
        <span>鼠标移动旋转 · 滚轮缩放 · 触屏双指拉伸</span>
      </footer>
    </section>
  );
}
