"use client";

import { useGSAP } from "@gsap/react";
import { animate, stagger } from "animejs";
import gsap from "gsap";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import GestureCatExperience from "@/components/easter-egg/GestureCatExperience";
import { demoVideoUrl, scoringConfig, standardDataUrl } from "@/lib/pose/config";
import { drawCameraPose } from "@/lib/pose/draw";
import { averageVisibility, interpolateReferenceFrame } from "@/lib/pose/geometry";
import { getPoseLandmarker, toLandmarkTuples } from "@/lib/pose/runtime";
import { buildFeedback, scorePose } from "@/lib/pose/scoring";
import { settleChallenge } from "@/lib/pose/settlement";
import type {
  ChallengeResult, PoseScore, ScoreSample, StandardPoseData,
} from "@/lib/pose/types";

type ChallengePhase =
  | "ready" | "preparing" | "countdown" | "running"
  | "paused" | "results" | "error";

type GlyphProps = {
  size?: number;
  className?: string;
  fill?: string;
  strokeWidth?: number;
  "aria-hidden"?: boolean;
};
const Glyph = ({ symbol, size = 18, className = "" }: GlyphProps & { symbol: string }) => (
  <span className={`glyph ${className}`} style={{ fontSize: size }} aria-hidden="true">
    {symbol}
  </span>
);
const makeGlyph = (symbol: string) =>
  function IconGlyph(props: GlyphProps) {
    return <Glyph {...props} symbol={symbol} />;
  };
const Award = makeGlyph("★");
const Camera = makeGlyph("◎");
const Check = makeGlyph("✓");
const ChevronRight = makeGlyph("›");
const CircleAlert = makeGlyph("!");
const Gauge = makeGlyph("◒");
const LoaderCircle = makeGlyph("◌");
const Pause = makeGlyph("Ⅱ");
const Play = makeGlyph("▶");
const RefreshCw = makeGlyph("↻");
const RotateCcw = makeGlyph("↺");
const Square = makeGlyph("■");
const Trophy = makeGlyph("♛");
const Video = makeGlyph("▣");
const Zap = makeGlyph("ϟ");

gsap.registerPlugin(useGSAP);

const EMPTY_SCORE: PoseScore = {
  total: 0, arms: 0, legs: 0, torso: 0, confidence: 0, mirroredMatch: false,
};
const delay = (ms: number) =>
  new Promise((resolve) => window.setTimeout(resolve, ms));
const withTimeout = <T,>(promise: Promise<T>, ms: number, message: string) =>
  new Promise<T>((resolve, reject) => {
    const timeoutId = window.setTimeout(
      () => reject(new DOMException(message, "TimeoutError")),
      ms,
    );
    promise.then(
      (value) => {
        window.clearTimeout(timeoutId);
        resolve(value);
      },
      (error) => {
        window.clearTimeout(timeoutId);
        reject(error);
      },
    );
  });
const formatTime = (seconds: number) =>
  `${String(Math.floor(seconds / 60)).padStart(2, "0")}:${String(
    Math.floor(seconds % 60),
  ).padStart(2, "0")}`;
const waitForPlayableVideo = (video: HTMLVideoElement) => {
  if (video.readyState >= HTMLMediaElement.HAVE_CURRENT_DATA) {
    return Promise.resolve();
  }
  return new Promise<void>((resolve, reject) => {
    const cleanup = () => {
      video.removeEventListener("loadeddata", handleReady);
      video.removeEventListener("canplay", handleReady);
      video.removeEventListener("error", handleError);
    };
    const handleReady = () => {
      cleanup();
      resolve();
    };
    const handleError = () => {
      cleanup();
      reject(new DOMException("示范视频加载失败", "NotSupportedError"));
    };
    video.addEventListener("loadeddata", handleReady, { once: true });
    video.addEventListener("canplay", handleReady, { once: true });
    video.addEventListener("error", handleError, { once: true });
    video.load();
  });
};
const bestPartLabel: Record<ChallengeResult["bestPart"], string> = {
  arms: "上肢动作", legs: "腿部节奏", torso: "躯干控制",
};

export default function ChallengeApp() {
  const shellRef = useRef<HTMLElement>(null);
  const demoVideoRef = useRef<HTMLVideoElement>(null);
  const cameraVideoRef = useRef<HTMLVideoElement>(null);
  const cameraCanvasRef = useRef<HTMLCanvasElement>(null);
  const scoreNumberRef = useRef<HTMLElement>(null);
  const particleLayerRef = useRef<HTMLDivElement>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const landmarkerRef = useRef<Awaited<ReturnType<typeof getPoseLandmarker>> | null>(null);
  const animationFrameRef = useRef<number | null>(null);
  const phaseRef = useRef<ChallengePhase>("ready");
  const runTokenRef = useRef(0);
  const standardDataRef = useRef<StandardPoseData | null>(null);
  const samplesRef = useRef<ScoreSample[]>([]);
  const lastSampleAtRef = useRef(-Infinity);
  const lastDetectedAtRef = useRef(0);
  const lastCameraTimeRef = useRef(-1);
  const lastCelebrationRef = useRef("");
  const celebrationAnimationRef = useRef<ReturnType<typeof animate> | null>(null);
  const loopRef = useRef<() => void>(() => undefined);

  const [phase, setPhaseState] = useState<ChallengePhase>("ready");
  const [standardData, setStandardData] = useState<StandardPoseData | null>(null);
  const [modelMessage, setModelMessage] = useState("正在载入标准动作");
  const [countdown, setCountdown] = useState(3);
  const [score, setScore] = useState<PoseScore>(EMPTY_SCORE);
  const [feedback, setFeedback] = useState("准备好后，跟着示范一起动起来");
  const [peopleState, setPeopleState] = useState("等待摄像头");
  const [currentTime, setCurrentTime] = useState(0);
  const [combo, setCombo] = useState(0);
  const [result, setResult] = useState<ChallengeResult | null>(null);
  const [errorMessage, setErrorMessage] = useState("");
  const [videoReady, setVideoReady] = useState(false);
  const [gestureEggOpen, setGestureEggOpen] = useState(false);

  const transition = useCallback((next: ChallengePhase) => {
    phaseRef.current = next;
    setPhaseState(next);
  }, []);

  useEffect(() => {
    let active = true;
    fetch(standardDataUrl)
      .then((response) => {
        if (!response.ok) throw new Error("标准动作数据加载失败");
        return response.json() as Promise<StandardPoseData>;
      })
      .then((data) => {
        if (!active || !data.frames?.length) throw new Error("标准动作数据为空");
        standardDataRef.current = data;
        setStandardData(data);
        setModelMessage(`标准动作已就绪 · ${data.frames.length} 个采样点`);
      })
      .catch((error: Error) => {
        if (!active) return;
        setModelMessage("标准动作不可用");
        setErrorMessage(`${error.message}。请重新生成 public/data/dance.pose.json。`);
        transition("error");
      });
    return () => {
      active = false;
      runTokenRef.current += 1;
      if (animationFrameRef.current) cancelAnimationFrame(animationFrameRef.current);
      streamRef.current?.getTracks().forEach((track) => track.stop());
    };
  }, [transition]);

  // A cached video can become playable before React attaches onCanPlay.
  // Read readyState on mount as well as listening for later media events.
  useEffect(() => {
    const demo = demoVideoRef.current;
    if (!demo) return;
    const syncReadiness = () => {
      setVideoReady(demo.readyState >= HTMLMediaElement.HAVE_CURRENT_DATA);
    };
    syncReadiness();
    demo.addEventListener("loadeddata", syncReadiness);
    demo.addEventListener("canplay", syncReadiness);
    demo.addEventListener("canplaythrough", syncReadiness);
    demo.addEventListener("emptied", syncReadiness);
    return () => {
      demo.removeEventListener("loadeddata", syncReadiness);
      demo.removeEventListener("canplay", syncReadiness);
      demo.removeEventListener("canplaythrough", syncReadiness);
      demo.removeEventListener("emptied", syncReadiness);
    };
  }, []);

  const durationSeconds = useMemo(
    () => (standardData?.durationMs ?? 0) / 1000,
    [standardData],
  );
  const progress = durationSeconds
    ? Math.min(100, (currentTime / durationSeconds) * 100)
    : 0;
  const roundedScore = Math.round(score.total);
  const progressStage = progress >= 66 ? 2 : progress >= 33 ? 1 : 0;

  useGSAP(() => {
    const reduceMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    if (reduceMotion) return;

    gsap.fromTo(
      ".video-card",
      {
        autoAlpha: 0,
        scale: 0.92,
        rotationX: (index) => index === 0 ? 10 : -10,
        y: (index) => index === 0 ? -44 : 44,
        transformPerspective: 1200,
      },
      {
        autoAlpha: 1,
        scale: 1,
        rotationX: 0,
        y: 0,
        duration: 1.05,
        stagger: 0.12,
        ease: "power4.out",
        clearProps: "transform,visibility",
      },
    );
    gsap.fromTo(
      ".hud-item",
      { autoAlpha: 0, scale: 0.86, y: 18 },
      {
        autoAlpha: 1,
        scale: 1,
        y: 0,
        duration: 0.72,
        stagger: 0.07,
        delay: 0.38,
        ease: "back.out(1.8)",
        clearProps: "transform,visibility",
      },
    );
  }, { scope: shellRef });

  useGSAP(() => {
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    if (phase === "running") {
      gsap.fromTo(
        ".video-card",
        { scale: 0.987 },
        {
          scale: 1,
          duration: 0.9,
          stagger: 0.06,
          ease: "elastic.out(1, 0.35)",
          clearProps: "transform",
        },
      );
    } else if (phase === "paused") {
      gsap.to(".video-card", {
        scale: 0.992,
        duration: 0.32,
        ease: "power2.out",
      });
    }
  }, {
    dependencies: [phase],
    scope: shellRef,
    revertOnUpdate: true,
  });

  useGSAP(() => {
    if (phase !== "running" ||
        window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    gsap.fromTo(
      ".stage-flare",
      { autoAlpha: 0.2, scaleX: 0.12 },
      {
        autoAlpha: 0.92,
        scaleX: 1,
        duration: 0.85,
        ease: "elastic.out(1, 0.38)",
        repeat: 1,
        yoyo: true,
      },
    );
  }, {
    dependencies: [progressStage, phase],
    scope: shellRef,
    revertOnUpdate: true,
  });

  useGSAP(() => {
    const reduceMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    if (reduceMotion || phase !== "running") return;
    gsap.fromTo(
      ".energy-tick",
      { scaleY: 0.28, autoAlpha: 0.28 },
      {
        scaleY: 1,
        autoAlpha: 1,
        duration: 0.42,
        stagger: { each: 0.055, from: "center", repeat: -1, yoyo: true },
        ease: "power2.inOut",
      },
    );
    gsap.fromTo(
      ".scan-curtain",
      { yPercent: -105, autoAlpha: 0 },
      {
        yPercent: 105,
        autoAlpha: 0.72,
        duration: 2.8,
        repeat: -1,
        ease: "none",
      },
    );
    gsap.to(".orb-rotor", {
      rotation: 360,
      duration: 9,
      repeat: -1,
      ease: "none",
    });
  }, {
    dependencies: [phase],
    scope: shellRef,
    revertOnUpdate: true,
  });

  useEffect(() => {
    const element = scoreNumberRef.current;
    if (!element) return;
    const from = Number(element.dataset.score ?? 0);
    const counter = { value: from };
    element.dataset.score = String(roundedScore);
    const scoreAnimation = animate(counter, {
      value: roundedScore,
      duration: 260,
      ease: "out(3)",
      onUpdate: () => {
        element.textContent = String(Math.round(counter.value));
      },
    });
    return () => {
      scoreAnimation.cancel();
    };
  }, [roundedScore]);

  const triggerCelebration = useCallback(() => {
    const layer = particleLayerRef.current;
    if (!layer ||
        window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const particles = Array.from(layer.children) as HTMLElement[];
    celebrationAnimationRef.current?.cancel();
    celebrationAnimationRef.current = animate(particles, {
      translateX: (_target, index) => {
        const particleIndex = index ?? 0;
        return Math.cos((particleIndex / particles.length) * Math.PI * 2) *
          (82 + (particleIndex % 4) * 16);
      },
      translateY: (_target, index) => {
        const particleIndex = index ?? 0;
        return Math.sin((particleIndex / particles.length) * Math.PI * 2) *
          (58 + (particleIndex % 3) * 15);
      },
      rotate: (_target, index) => {
        const particleIndex = index ?? 0;
        return `${particleIndex % 2 ? "-" : ""}${110 + particleIndex * 17}deg`;
      },
      scale: [0.25, 1.25, 0],
      opacity: [0, 1, 0],
      duration: 820,
      delay: stagger(14, { from: "center" }),
      ease: "out(4)",
    });
  }, []);

  useEffect(() => {
    if (phase !== "running") return;
    const celebrationKey = combo >= 5 && combo % 5 === 0
      ? `combo-${combo}`
      : roundedScore >= 90
        ? "excellent"
        : "";
    if (celebrationKey && celebrationKey !== lastCelebrationRef.current) {
      lastCelebrationRef.current = celebrationKey;
      triggerCelebration();
    }
    if (!celebrationKey && roundedScore < 82) lastCelebrationRef.current = "";
  }, [combo, phase, roundedScore, triggerCelebration]);

  useEffect(() => () => {
    celebrationAnimationRef.current?.cancel();
  }, []);

  const stopCamera = useCallback(() => {
    streamRef.current?.getTracks().forEach((track) => track.stop());
    streamRef.current = null;
    if (cameraVideoRef.current) cameraVideoRef.current.srcObject = null;
  }, []);

  const finishChallenge = useCallback(() => {
    if (["results", "ready", "error"].includes(phaseRef.current)) return;
    transition("results");
    runTokenRef.current += 1;
    if (animationFrameRef.current) cancelAnimationFrame(animationFrameRef.current);
    demoVideoRef.current?.pause();
    stopCamera();
    const settled = settleChallenge(
      samplesRef.current,
      standardDataRef.current?.durationMs ?? 1,
    );
    setResult(settled);
    setPeopleState("挑战已完成");
  }, [stopCamera, transition]);

  const processCameraFrame = useCallback(() => {
    const camera = cameraVideoRef.current;
    const canvas = cameraCanvasRef.current;
    const demo = demoVideoRef.current;
    const landmarker = landmarkerRef.current;
    const referenceData = standardDataRef.current;
    if (!camera || !canvas || !demo || !landmarker || !referenceData ||
        phaseRef.current !== "running") return;

    const now = performance.now();
    if (camera.readyState >= HTMLMediaElement.HAVE_CURRENT_DATA &&
        camera.currentTime !== lastCameraTimeRef.current) {
      lastCameraTimeRef.current = camera.currentTime;
      try {
        const detection = landmarker.detectForVideo(camera, now);
        const people = detection.landmarks.length;
        if (people > 1) {
          drawCameraPose(canvas, camera, toLandmarkTuples(detection.landmarks[0]), "#ffb82e");
          setPeopleState("检测到多人");
          setFeedback("请保持镜头前仅一人");
        } else if (people === 1) {
          const landmarks = toLandmarkTuples(detection.landmarks[0]);
          const visibility = averageVisibility(landmarks);
          lastDetectedAtRef.current = now;
          drawCameraPose(
            canvas, camera, landmarks,
            visibility >= scoringConfig.minimumVisibility ? "#c7ff2f" : "#ffb82e",
          );
          if (visibility < scoringConfig.minimumVisibility) {
            setPeopleState("关键点置信度偏低");
            setFeedback("请后退一步，保持全身入镜");
          } else {
            setPeopleState("全身识别稳定");
            const timestampMs = demo.currentTime * 1000;
            const reference = interpolateReferenceFrame(
              referenceData.frames, timestampMs, scoringConfig.maximumReferenceGapMs,
            );
            if (reference) {
              const instantScore = scorePose(landmarks, reference);
              setScore((previous) => ({
                ...instantScore,
                total: previous.total === 0
                  ? instantScore.total
                  : previous.total * 0.68 + instantScore.total * 0.32,
              }));
              setFeedback(buildFeedback(instantScore));
              setCombo((previous) => instantScore.total >= 84 ? previous + 1 : 0);
              if (timestampMs - lastSampleAtRef.current >= scoringConfig.sampleIntervalMs) {
                samplesRef.current.push({ ...instantScore, timestampMs });
                lastSampleAtRef.current = timestampMs;
              }
            }
          }
        } else {
          drawCameraPose(canvas, camera);
          if (!lastDetectedAtRef.current ||
              now - lastDetectedAtRef.current > scoringConfig.lostPoseAfterMs) {
            setPeopleState("未检测到人体");
            setFeedback("请站到画面中央，确保全身入镜");
          }
        }
      } catch {
        drawCameraPose(canvas, camera);
        setPeopleState("识别正在恢复");
      }
    }
    setCurrentTime(demo.currentTime);
  }, []);

  const startLoop = useCallback(() => {
    loopRef.current = () => {
      if (phaseRef.current !== "running") return;
      processCameraFrame();
      animationFrameRef.current = requestAnimationFrame(loopRef.current);
    };
    animationFrameRef.current = requestAnimationFrame(loopRef.current);
  }, [processCameraFrame]);

  const startChallenge = useCallback(async () => {
    const referenceData = standardDataRef.current;
    const demo = demoVideoRef.current;
    const camera = cameraVideoRef.current;
    if (!referenceData || !demo || !camera) {
      setErrorMessage("标准动作仍在加载，请稍后再试。");
      transition("error");
      return;
    }
    const token = ++runTokenRef.current;
    transition("preparing");
    setErrorMessage("");
    setPeopleState("正在连接摄像头");
    setFeedback("正在启动姿态识别");
    setScore(EMPTY_SCORE);
    setCombo(0);
    setCurrentTime(0);
    setResult(null);
    samplesRef.current = [];
    lastSampleAtRef.current = -Infinity;
    lastDetectedAtRef.current = 0;
    lastCameraTimeRef.current = -1;

    try {
      await withTimeout(
        waitForPlayableVideo(demo),
        15_000,
        "示范视频加载超时，请刷新页面后重试。",
      );
      if (token !== runTokenRef.current) return;
      setVideoReady(true);
      if (!navigator.mediaDevices?.getUserMedia) {
        throw new DOMException(
          "Camera API unavailable",
          "NotSupportedError",
        );
      }
      const streamPromise = withTimeout(
        navigator.mediaDevices.getUserMedia({
          audio: false,
          video: { facingMode: "user", width: { ideal: 1280 }, height: { ideal: 720 } },
        }).then((stream) => {
          // Store immediately so a later model-loading failure is guaranteed
          // to release the already-open camera in the catch block.
          if (token !== runTokenRef.current) {
            stream.getTracks().forEach((track) => track.stop());
          } else {
            streamRef.current = stream;
          }
          return stream;
        }),
        20_000,
        "等待摄像头授权超时，请允许权限后重试。",
      );
      const landmarkerPromise = withTimeout(
        getPoseLandmarker(),
        90_000,
        "姿态模型加载超时，请检查网络或刷新后重试。",
      );
      const [stream, landmarker] = await Promise.all([streamPromise, landmarkerPromise]);
      if (token !== runTokenRef.current) {
        stream.getTracks().forEach((track) => track.stop());
        streamRef.current = null;
        return;
      }
      landmarkerRef.current = landmarker;
      camera.srcObject = stream;
      await withTimeout(
        camera.play(),
        10_000,
        "摄像头画面启动超时，请检查设备是否被其他应用占用。",
      );
      if (cameraCanvasRef.current) drawCameraPose(cameraCanvasRef.current, camera);
      setPeopleState("摄像头已连接");
      transition("countdown");
      for (let count = 3; count >= 1; count -= 1) {
        if (token !== runTokenRef.current) return;
        setCountdown(count);
        await delay(800);
      }
      if (token !== runTokenRef.current) return;
      setCountdown(0);
      demo.currentTime = 0;
      transition("running");
      setFeedback("跟上节拍，开始！");
      await demo.play();
      startLoop();
    } catch (error) {
      // Invalidates late camera/model completions so they cannot resurrect a
      // failed run or leave the camera active behind the error screen.
      runTokenRef.current += 1;
      stopCamera();
      const cameraDenied = error instanceof DOMException &&
        (error.name === "NotAllowedError" || error.name === "PermissionDeniedError");
      const cameraUnavailable =
        error instanceof DOMException && error.name === "NotSupportedError";
      const startupTimedOut =
        error instanceof DOMException && error.name === "TimeoutError";
      setErrorMessage(
        cameraDenied
          ? "摄像头权限被拒绝。请在浏览器地址栏允许摄像头后重试。"
          : cameraUnavailable
            ? "当前页面无法调用摄像头，请使用 HTTPS 或 localhost 打开。"
            : startupTimedOut
              ? error.message
            : "摄像头或姿态模型启动失败。请确认设备可用并刷新页面重试。",
      );
      setPeopleState("启动失败");
      transition("error");
    }
  }, [startLoop, stopCamera, transition]);

  const togglePause = useCallback(async () => {
    const demo = demoVideoRef.current;
    if (!demo) return;
    if (phaseRef.current === "running") {
      transition("paused");
      demo.pause();
      if (animationFrameRef.current) cancelAnimationFrame(animationFrameRef.current);
      setFeedback("挑战已暂停");
    } else if (phaseRef.current === "paused") {
      transition("running");
      await demo.play();
      setFeedback("继续，跟上节拍！");
      startLoop();
    }
  }, [startLoop, transition]);

  const resetChallenge = useCallback(() => {
    runTokenRef.current += 1;
    if (animationFrameRef.current) cancelAnimationFrame(animationFrameRef.current);
    stopCamera();
    const demo = demoVideoRef.current;
    if (demo) {
      demo.pause();
      demo.currentTime = 0;
    }
    setScore(EMPTY_SCORE);
    setCombo(0);
    setCurrentTime(0);
    setFeedback("准备好后，跟着示范一起动起来");
    setPeopleState("等待摄像头");
    setErrorMessage("");
    setResult(null);
    transition("ready");
  }, [stopCamera, transition]);

  const openGestureEgg = useCallback(() => {
    resetChallenge();
    setGestureEggOpen(true);
  }, [resetChallenge]);

  const scoreTone = score.total >= 88 ? "great" : score.total >= 68 ? "good" : "warm";
  const isBusy = phase === "preparing" || phase === "countdown";

  return (
    <main ref={shellRef} className={`challenge-shell phase-${phase}`}>
      <div className="ambient ambient-one" />
      <div className="ambient ambient-two" />
      <span className="sr-only" aria-live="polite">{modelMessage}</span>

      <section className="challenge-stage" aria-label="沉浸式动作挑战区域">
        <div className="arena-atmosphere" aria-hidden="true">
          <span className="arena-grid" />
          <span className="arena-horizon" />
          <span className="arena-bloom arena-bloom-left" />
          <span className="arena-bloom arena-bloom-right" />
        </div>
        <div className="system-rail system-rail-left" aria-hidden="true">
          <span>01</span><i /><i /><i /><b>MOTION</b>
        </div>
        <div className="system-rail system-rail-right" aria-hidden="true">
          <b>LIVE</b><i /><i /><i /><span>AI</span>
        </div>

        <button
          className="coach-mark hud-item"
          type="button"
          onClick={openGestureEgg}
          aria-label="打开裸眼 3D 手势彩蛋"
        >
          <span><Zap size={17} /></span>
          <strong>MOVE SYNC</strong>
          <small>AI MOTION COACH</small>
          <div className="beat-meter">
            {Array.from({ length: 5 }, (_, index) => <i key={index} />)}
          </div>
        </button>

        <div className={`score-orb hud-item ${scoreTone}`} aria-live="polite">
          <div className="orb-rotor" aria-hidden="true">
            {Array.from({ length: 12 }, (_, index) => <i key={index} />)}
          </div>
          <div className="orb-core" aria-hidden="true" />
          <div className="score-orb-label">实时得分</div>
          <strong ref={scoreNumberRef} data-score={roundedScore}>{roundedScore}</strong>
          <div className="score-orb-combo">{combo >= 3 ? `COMBO × ${combo}` : "满分 100"}</div>
        </div>

        <div ref={particleLayerRef} className="particle-layer" aria-hidden="true">
          {Array.from({ length: 18 }, (_, index) => (
            <span key={index} className={`particle particle-${index % 3}`} />
          ))}
        </div>
        <div className="stage-flare" aria-hidden="true" />
        <div className="energy-bridge" aria-hidden="true">
          {Array.from({ length: 17 }, (_, index) => (
            <i key={index} className="energy-tick" />
          ))}
        </div>

        <div className="video-grid">
          <article className="video-card demo-card">
            <div className="video-label">
              <span className="label-icon"><Video size={17} /></span>
              <div><strong>教练示范</strong><small>跟随节拍 · 保持同步</small></div>
              <span className="live-chip">COACH</span>
            </div>
            <div className="video-surface">
              <video
                ref={demoVideoRef} src={demoVideoUrl} muted playsInline preload="auto"
                onLoadedData={() => setVideoReady(true)}
                onCanPlay={() => setVideoReady(true)}
                onEnded={finishChallenge}
                onError={() => {
                  setVideoReady(false);
                  setErrorMessage("示范视频加载失败，请确认 public/dance.mp4 可访问。");
                  transition("error");
                }}
              />
              {phase === "ready" && (
                <div className="video-ready-badge"><Play size={16} fill="currentColor" />示范预览</div>
              )}
              <div className="surface-vignette" />
            </div>
          </article>

          <article className="video-card camera-card">
            <div className="video-label">
              <span className="label-icon lime"><Camera size={17} /></span>
              <div><strong>我的画面</strong><small>{peopleState}</small></div>
              <span className={`tracking-chip ${phase === "running" ? "is-tracking" : ""}`}>
                <span />{phase === "running" ? "TRACKING" : "STANDBY"}
              </span>
            </div>
            <div className="video-surface camera-surface">
              <video ref={cameraVideoRef} muted playsInline />
              <canvas ref={cameraCanvasRef} />
              <div className="scan-curtain" aria-hidden="true" />
              {(phase === "ready" || phase === "preparing") && (
                <div className="camera-placeholder">
                  <div className="body-guide"><span className="guide-head" /><span className="guide-body" /></div>
                  <strong>{phase === "preparing" ? "正在连接…" : "站到画面中央"}</strong>
                  <small>保持全身入镜</small>
                </div>
              )}
              {phase === "countdown" && (
                <div className="countdown-overlay"><span>准备</span><strong key={countdown}>{countdown}</strong></div>
              )}
              {phase === "paused" && (
                <div className="pause-overlay"><Pause size={34} /><strong>挑战已暂停</strong></div>
              )}
              <div className="corner corner-tl" /><div className="corner corner-tr" />
              <div className="corner corner-bl" /><div className="corner corner-br" />
            </div>
          </article>
        </div>

        <aside className="score-panel" aria-label="挑战控制与实时反馈">
          <div className="feedback-card hud-item">
            <div className="feedback-icon">
              {phase === "running" ? <Zap size={22} fill="currentColor" /> : <Gauge size={22} />}
            </div>
            <div><span>动作提示</span><strong>{feedback}</strong></div>
          </div>
          <div className="part-scores hud-item">
            <PartScore label="手臂" value={score.arms} color="purple" />
            <PartScore label="腿部" value={score.legs} color="lime" />
            <PartScore label="躯干" value={score.torso} color="orange" />
          </div>
          <div className="challenge-progress hud-item">
            <div className="progress-meta">
              <span>挑战进度</span>
              <strong>{formatTime(currentTime)} / {formatTime(durationSeconds)}</strong>
            </div>
            <div className="progress-track" role="progressbar" aria-valuemin={0}
              aria-valuemax={100} aria-valuenow={Math.round(progress)}>
              <span style={{ width: `${progress}%` }} />
            </div>
            <div className="stage-dots">
              <span className={progress > 3 ? "active" : ""}>起势</span>
              <span className={progress >= 33 ? "active" : ""}>爆发</span>
              <span className={progress >= 66 ? "active" : ""}>定格</span>
            </div>
          </div>
          <div className="control-row hud-item">
            {phase === "ready" || phase === "error" ? (
              <button className="primary-action" type="button" onClick={startChallenge}
                disabled={!standardData}
                aria-describedby={!videoReady ? "video-warmup-status" : undefined}>
                <Play size={20} fill="currentColor" />开始挑战<ChevronRight size={19} />
              </button>
            ) : isBusy ? (
              <button className="primary-action is-loading" disabled>
                <LoaderCircle size={20} className="spin" />
                {phase === "countdown" ? "马上开始" : "正在准备"}
              </button>
            ) : phase === "results" ? (
              <button className="primary-action" type="button" onClick={resetChallenge}>
                <RotateCcw size={19} />再来一次
              </button>
            ) : (
              <>
                <button className="secondary-action" type="button" onClick={togglePause}>
                  {phase === "paused" ? <Play size={19} fill="currentColor" /> : <Pause size={19} />}
                  {phase === "paused" ? "继续" : "暂停"}
                </button>
                <button className="end-action" type="button" onClick={finishChallenge}>
                  <Square size={16} fill="currentColor" />结束
                </button>
              </>
            )}
            {!videoReady && standardData && (
              <span id="video-warmup-status" className="sr-only">
                点击后将自动完成示范视频加载
              </span>
            )}
          </div>
          {errorMessage && (
            <div className="inline-alert" role="alert">
              <CircleAlert size={17} /><span>{errorMessage}</span>
            </div>
          )}
        </aside>
      </section>

      {phase === "results" && result && (
        <div
          className="result-backdrop"
          role="dialog"
          aria-modal="true"
          aria-labelledby="result-title"
        >
          <section className="result-card">
            <button className="result-close" type="button" onClick={resetChallenge}
              aria-label="关闭结算">×</button>
            <div className="result-kicker"><Trophy size={18} />CHALLENGE COMPLETE</div>
            <h2 id="result-title">挑战完成！</h2>
            <p>{result.rating}</p>
            <div className="result-score-ring"><strong>{result.finalScore}</strong><span>最终得分</span></div>
            <div className="result-highlights">
              <div><Check size={19} /><span>动作完成度</span><strong>{result.completion}%</strong></div>
              <div className="points-highlight"><Award size={19} /><span>获得积分</span><strong>+{result.points}</strong></div>
              <div><Zap size={19} /><span>最佳表现</span><strong>{bestPartLabel[result.bestPart]}</strong></div>
            </div>
            <div className="stage-results">
              {result.stages.map((stage, index) => (
                <div key={stage.label}>
                  <span>0{index + 1}</span>
                  <div><strong>{stage.label}</strong><small>完成度 {stage.completion}%</small></div>
                  <b>{stage.score}</b>
                </div>
              ))}
            </div>
            <button className="primary-action result-retry" type="button" onClick={resetChallenge}>
              <RefreshCw size={19} />再挑战一次
            </button>
          </section>
        </div>
      )}
      {gestureEggOpen && (
        <GestureCatExperience onClose={() => setGestureEggOpen(false)} />
      )}
    </main>
  );
}

function PartScore({ label, value, color }: {
  label: string; value: number; color: "purple" | "lime" | "orange";
}) {
  return (
    <div className="part-score">
      <div><span>{label}</span><strong>{Math.round(value)}</strong></div>
      <div className={`mini-track ${color}`}><span style={{ width: `${Math.min(100, value)}%` }} /></div>
    </div>
  );
}
