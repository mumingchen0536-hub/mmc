"use client";

import { useGSAP } from "@gsap/react";
import { animate, stagger } from "animejs";
import gsap from "gsap";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import GestureCatExperience from "@/components/easter-egg/GestureCatExperience";
import { demoVideoUrl, scoringConfig, standardDataUrl } from "@/lib/pose/config";
import { drawCameraPoses } from "@/lib/pose/draw";
import { averageVisibility, interpolateReferenceFrame } from "@/lib/pose/geometry";
import { assignPosesToPlayerSlots } from "@/lib/pose/players";
import { getPoseLandmarker, toLandmarkTuples } from "@/lib/pose/runtime";
import { buildFeedback, scorePose } from "@/lib/pose/scoring";
import { settleDuelChallenge } from "@/lib/pose/settlement";
import type {
  ChallengeResult, DuelResult, PlayerSlot, PoseScore, ScoreSample,
  StandardPoseData,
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
const PLAYER_SLOTS: PlayerSlot[] = ["left", "right"];
const PLAYER_META: Record<PlayerSlot, {
  name: string;
  shortName: string;
  accent: string;
  lane: string;
}> = {
  left: {
    name: "红队",
    shortName: "RED",
    accent: "#ff4057",
    lane: "左侧赛道",
  },
  right: {
    name: "蓝队",
    shortName: "BLUE",
    accent: "#2f8cff",
    lane: "右侧赛道",
  },
};
const emptyPlayerRecord = <T,>(factory: () => T): Record<PlayerSlot, T> => ({
  left: factory(),
  right: factory(),
});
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
  const scoreNumberRefs = useRef<Record<PlayerSlot, HTMLElement | null>>({
    left: null,
    right: null,
  });
  const particleLayerRefs = useRef<Record<PlayerSlot, HTMLDivElement | null>>({
    left: null,
    right: null,
  });
  const streamRef = useRef<MediaStream | null>(null);
  const landmarkerRef = useRef<Awaited<ReturnType<typeof getPoseLandmarker>> | null>(null);
  const animationFrameRef = useRef<number | null>(null);
  const phaseRef = useRef<ChallengePhase>("ready");
  const runTokenRef = useRef(0);
  const standardDataRef = useRef<StandardPoseData | null>(null);
  const samplesRef = useRef<Record<PlayerSlot, ScoreSample[]>>(
    emptyPlayerRecord(() => []),
  );
  const lastSampleAtRef = useRef<Record<PlayerSlot, number>>(
    emptyPlayerRecord(() => -Infinity),
  );
  const lastDetectedAtRef = useRef<Record<PlayerSlot, number>>(
    emptyPlayerRecord(() => 0),
  );
  const lastCameraTimeRef = useRef(-1);
  const lastCelebrationRef = useRef<Record<PlayerSlot, string>>(
    emptyPlayerRecord(() => ""),
  );
  const celebrationAnimationRef = useRef<Partial<
    Record<PlayerSlot, ReturnType<typeof animate>>
  >>({});
  const loopRef = useRef<() => void>(() => undefined);

  const [phase, setPhaseState] = useState<ChallengePhase>("ready");
  const [standardData, setStandardData] = useState<StandardPoseData | null>(null);
  const [modelMessage, setModelMessage] = useState("正在载入标准动作");
  const [countdown, setCountdown] = useState(3);
  const [scores, setScores] = useState<Record<PlayerSlot, PoseScore>>(
    emptyPlayerRecord(() => ({ ...EMPTY_SCORE })),
  );
  const [feedbacks, setFeedbacks] = useState<Record<PlayerSlot, string>>({
    left: "站到左侧赛道，准备迎战",
    right: "站到右侧赛道，准备迎战",
  });
  const [peopleState, setPeopleState] = useState("等待两位玩家");
  const [currentTime, setCurrentTime] = useState(0);
  const [combos, setCombos] = useState<Record<PlayerSlot, number>>(
    emptyPlayerRecord(() => 0),
  );
  const [result, setResult] = useState<DuelResult | null>(null);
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
  const roundedScores = useMemo<Record<PlayerSlot, number>>(() => ({
    left: Math.round(scores.left.total),
    right: Math.round(scores.right.total),
  }), [scores.left.total, scores.right.total]);
  const liveLeader: PlayerSlot | "tie" =
    Math.abs(scores.left.total - scores.right.total) < 1
      ? "tie"
      : scores.left.total > scores.right.total
        ? "left"
        : "right";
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
    gsap.to(".versus-core-ring", {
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

  useGSAP(() => {
    if (phase !== "running" || liveLeader === "tie") return;
    const reduceMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    gsap.fromTo(
      `.duel-score-card[data-player="${liveLeader}"]`,
      { scale: 1 },
      {
        scale: reduceMotion ? 1 : 1.035,
        duration: reduceMotion ? 0 : 0.28,
        ease: "power3.out",
        repeat: reduceMotion ? 0 : 1,
        yoyo: true,
        clearProps: "transform",
      },
    );
  }, {
    dependencies: [liveLeader, phase],
    scope: shellRef,
    revertOnUpdate: true,
  });

  useGSAP(() => {
    if (phase !== "results" || !result) return;
    const reduceMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    if (reduceMotion) return;
    gsap.fromTo(
      ".duel-result-card",
      { autoAlpha: 0, scale: 0.82, y: 36, rotationX: -8 },
      {
        autoAlpha: 1,
        scale: 1,
        y: 0,
        rotationX: 0,
        duration: 0.72,
        ease: "back.out(1.5)",
      },
    );
    gsap.fromTo(
      ".duel-result-player",
      { autoAlpha: 0, x: (index) => index === 0 ? -48 : 48 },
      {
        autoAlpha: 1,
        x: 0,
        duration: 0.58,
        stagger: 0.1,
        delay: 0.18,
        ease: "power4.out",
      },
    );
    gsap.fromTo(
      ".winner-crown",
      { autoAlpha: 0, scale: 0.2, rotation: -18 },
      {
        autoAlpha: 1,
        scale: 1,
        rotation: 0,
        duration: 0.7,
        delay: 0.46,
        ease: "elastic.out(1, 0.42)",
      },
    );
  }, {
    dependencies: [phase, result],
    scope: shellRef,
    revertOnUpdate: true,
  });

  useEffect(() => {
    const animations = PLAYER_SLOTS.flatMap((slot) => {
      const element = scoreNumberRefs.current[slot];
      if (!element) return [];
      const from = Number(element.dataset.score ?? 0);
      const counter = { value: from };
      element.dataset.score = String(roundedScores[slot]);
      return [animate(counter, {
        value: roundedScores[slot],
        duration: 280,
        ease: "out(3)",
        onUpdate: () => {
          element.textContent = String(Math.round(counter.value));
        },
      })];
    });
    return () => animations.forEach((animation) => animation.cancel());
  }, [roundedScores]);

  const triggerCelebration = useCallback((slot: PlayerSlot) => {
    const layer = particleLayerRefs.current[slot];
    if (!layer ||
        window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const particles = Array.from(layer.children) as HTMLElement[];
    celebrationAnimationRef.current[slot]?.cancel();
    celebrationAnimationRef.current[slot] = animate(particles, {
      translateX: (_target, index) => {
        const particleIndex = index ?? 0;
        return Math.cos((particleIndex / particles.length) * Math.PI * 2) *
          (58 + (particleIndex % 4) * 13);
      },
      translateY: (_target, index) => {
        const particleIndex = index ?? 0;
        return Math.sin((particleIndex / particles.length) * Math.PI * 2) *
          (42 + (particleIndex % 3) * 12);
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
    for (const slot of PLAYER_SLOTS) {
      const celebrationKey = combos[slot] >= 5 && combos[slot] % 5 === 0
        ? `combo-${combos[slot]}`
        : roundedScores[slot] >= 90
          ? "excellent"
          : "";
      if (celebrationKey &&
          celebrationKey !== lastCelebrationRef.current[slot]) {
        lastCelebrationRef.current[slot] = celebrationKey;
        triggerCelebration(slot);
      }
      if (!celebrationKey && roundedScores[slot] < 82) {
        lastCelebrationRef.current[slot] = "";
      }
    }
  }, [combos, phase, roundedScores, triggerCelebration]);

  useEffect(() => () => {
    PLAYER_SLOTS.forEach((slot) => {
      celebrationAnimationRef.current[slot]?.cancel();
    });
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
    const settled = settleDuelChallenge(
      samplesRef.current,
      standardDataRef.current?.durationMs ?? 1,
    );
    setResult(settled);
    setPeopleState("双人对战已完成");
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
        const detectedPoses = detection.landmarks.map(toLandmarkTuples);
        const assignments = assignPosesToPlayerSlots(detectedPoses);
        drawCameraPoses(
          canvas,
          camera,
          PLAYER_SLOTS.flatMap((slot) => {
            const landmarks = assignments[slot];
            return landmarks
              ? [{ landmarks, accent: PLAYER_META[slot].accent }]
              : [];
          }),
        );

        const detectedPeople = detectedPoses.length;
        setPeopleState(
          detectedPeople >= 2
            ? "双人锁定 · 对战同步中"
            : detectedPeople === 1
              ? "已识别 1 人 · 等待另一位玩家"
              : "未检测到玩家",
        );

        const timestampMs = demo.currentTime * 1000;
        const reference = interpolateReferenceFrame(
          referenceData.frames,
          timestampMs,
          scoringConfig.maximumReferenceGapMs,
        );
        const instantScores: Partial<Record<PlayerSlot, PoseScore>> = {};
        const nextFeedbacks: Partial<Record<PlayerSlot, string>> = {};
        const playerDetected: Record<PlayerSlot, boolean> = {
          left: false,
          right: false,
        };

        for (const slot of PLAYER_SLOTS) {
          const landmarks = assignments[slot];
          if (!landmarks) {
            const recentlyVisible = lastDetectedAtRef.current[slot] &&
              now - lastDetectedAtRef.current[slot] <= scoringConfig.lostPoseAfterMs;
            nextFeedbacks[slot] = recentlyVisible
              ? "正在重新锁定动作"
              : `请回到${PLAYER_META[slot].lane}`;
            continue;
          }

          const visibility = averageVisibility(landmarks);
          if (visibility < scoringConfig.minimumVisibility) {
            nextFeedbacks[slot] = "请后退一步，保持全身入镜";
            continue;
          }

          lastDetectedAtRef.current[slot] = now;
          playerDetected[slot] = true;
          if (!reference) continue;
          const instantScore = scorePose(landmarks, reference);
          instantScores[slot] = instantScore;
          nextFeedbacks[slot] = buildFeedback(instantScore);
          if (timestampMs - lastSampleAtRef.current[slot] >=
              scoringConfig.sampleIntervalMs) {
            samplesRef.current[slot].push({ ...instantScore, timestampMs });
            lastSampleAtRef.current[slot] = timestampMs;
          }
        }

        if (Object.keys(instantScores).length) {
          setScores((previous) => {
            const next = { ...previous };
            for (const slot of PLAYER_SLOTS) {
              const instantScore = instantScores[slot];
              if (!instantScore) continue;
              next[slot] = {
                ...instantScore,
                total: previous[slot].total === 0
                  ? instantScore.total
                  : previous[slot].total * 0.68 + instantScore.total * 0.32,
              };
            }
            return next;
          });
        }
        setFeedbacks((previous) => ({ ...previous, ...nextFeedbacks }));
        setCombos((previous) => ({
          left: playerDetected.left && instantScores.left?.total !== undefined
            ? instantScores.left.total >= 84 ? previous.left + 1 : 0
            : 0,
          right: playerDetected.right && instantScores.right?.total !== undefined
            ? instantScores.right.total >= 84 ? previous.right + 1 : 0
            : 0,
        }));
      } catch {
        drawCameraPoses(canvas, camera);
        setPeopleState("双人识别正在恢复");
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
    setFeedbacks({
      left: "正在启动红队识别",
      right: "正在启动蓝队识别",
    });
    setScores(emptyPlayerRecord(() => ({ ...EMPTY_SCORE })));
    setCombos(emptyPlayerRecord(() => 0));
    setCurrentTime(0);
    setResult(null);
    samplesRef.current = emptyPlayerRecord(() => []);
    lastSampleAtRef.current = emptyPlayerRecord(() => -Infinity);
    lastDetectedAtRef.current = emptyPlayerRecord(() => 0);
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
      if (cameraCanvasRef.current) {
        drawCameraPoses(cameraCanvasRef.current, camera);
      }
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
      setFeedbacks({
        left: "跟上节拍，抢下领先！",
        right: "跟上节拍，抢下领先！",
      });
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
      setFeedbacks({ left: "对战已暂停", right: "对战已暂停" });
    } else if (phaseRef.current === "paused") {
      transition("running");
      await demo.play();
      setFeedbacks({
        left: "继续，跟上节拍！",
        right: "继续，跟上节拍！",
      });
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
    setScores(emptyPlayerRecord(() => ({ ...EMPTY_SCORE })));
    setCombos(emptyPlayerRecord(() => 0));
    setCurrentTime(0);
    setFeedbacks({
      left: "站到左侧赛道，准备迎战",
      right: "站到右侧赛道，准备迎战",
    });
    setPeopleState("等待两位玩家");
    setErrorMessage("");
    setResult(null);
    transition("ready");
  }, [stopCamera, transition]);

  const openGestureEgg = useCallback(() => {
    resetChallenge();
    setGestureEggOpen(true);
  }, [resetChallenge]);

  const isBusy = phase === "preparing" || phase === "countdown";

  return (
    <main ref={shellRef} className={`challenge-shell phase-${phase}`}>
      <div className="ambient ambient-one" />
      <div className="ambient ambient-two" />
      <span className="sr-only" aria-live="polite">{modelMessage}</span>

      <section className="challenge-stage" aria-label="沉浸式双人动作对战区域">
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

        <div
          className={`duel-scoreboard hud-item leader-${liveLeader}`}
          aria-label="双人实时比分"
        >
          {PLAYER_SLOTS.map((slot) => (
            <div
              key={slot}
              className={`duel-score-card player-${slot} ${
                liveLeader === slot ? "is-leading" : ""
              }`}
              data-player={slot}
            >
              <div className="duel-player-tag">
                <span>{PLAYER_META[slot].shortName}</span>
                <strong>{PLAYER_META[slot].name}</strong>
              </div>
              <strong
                className="duel-score-number"
                ref={(element) => {
                  scoreNumberRefs.current[slot] = element;
                }}
                data-score={roundedScores[slot]}
              >
                {roundedScores[slot]}
              </strong>
              <div className="duel-combo">
                {combos[slot] >= 3 ? `COMBO × ${combos[slot]}` : "SCORE / 100"}
              </div>
              <div className="duel-score-meter" aria-hidden="true">
                <span style={{ width: `${Math.min(100, scores[slot].total)}%` }} />
              </div>
              <div
                ref={(element) => {
                  particleLayerRefs.current[slot] = element;
                }}
                className={`particle-layer player-${slot}`}
                aria-hidden="true"
              >
                {Array.from({ length: 12 }, (_, particleIndex) => (
                  <span
                    key={particleIndex}
                    className={`particle particle-${particleIndex % 3}`}
                  />
                ))}
              </div>
            </div>
          ))}
          <div className="versus-core" aria-hidden="true">
            <div className="versus-core-ring" />
            <span>LIVE</span>
            <strong>VS</strong>
          </div>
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
              <div className="duel-lanes" aria-hidden="true">
                <div className="player-lane player-left">
                  <span>RED</span><strong>红队</strong><small>LEFT LANE</small>
                </div>
                <i className="lane-divider"><span>VS</span></i>
                <div className="player-lane player-right">
                  <span>BLUE</span><strong>蓝队</strong><small>RIGHT LANE</small>
                </div>
              </div>
              <div className="scan-curtain" aria-hidden="true" />
              {(phase === "ready" || phase === "preparing") && (
                <div className="camera-placeholder duel-placeholder">
                  <div className="duel-body-guides">
                    <div className="body-guide player-left"><span className="guide-head" /><span className="guide-body" /></div>
                    <div className="body-guide player-right"><span className="guide-head" /><span className="guide-body" /></div>
                  </div>
                  <strong>{phase === "preparing" ? "正在连接红蓝赛场…" : "红队站左侧，蓝队站右侧"}</strong>
                  <small>保持全身入镜 · 对战中请不要交换位置</small>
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
          <div className="duel-feedback-grid hud-item">
            {PLAYER_SLOTS.map((slot) => (
              <div key={slot} className={`feedback-card player-${slot}`}>
                <div className="feedback-icon">
                  {phase === "running" ? <Zap size={22} fill="currentColor" /> : <Gauge size={22} />}
                </div>
                <div>
                  <span>{PLAYER_META[slot].name} · 动作提示</span>
                  <strong>{feedbacks[slot]}</strong>
                </div>
              </div>
            ))}
          </div>
          <div className="duel-breakdowns hud-item">
            {PLAYER_SLOTS.map((slot) => (
              <div key={slot} className={`player-breakdown player-${slot}`}>
                <div className="breakdown-heading">
                  <span>{PLAYER_META[slot].shortName}</span>
                  <strong>{PLAYER_META[slot].name}</strong>
                </div>
                <div className="part-scores">
                  <PartScore label="手臂" value={scores[slot].arms} color="purple" />
                  <PartScore label="腿部" value={scores[slot].legs} color="lime" />
                  <PartScore label="躯干" value={scores[slot].torso} color="orange" />
                </div>
              </div>
            ))}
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
                <Play size={20} fill="currentColor" />开始对战<ChevronRight size={19} />
              </button>
            ) : isBusy ? (
              <button className="primary-action is-loading" disabled>
                <LoaderCircle size={20} className="spin" />
                {phase === "countdown" ? "即将开战" : "正在准备"}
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
          className={`result-backdrop duel-result-backdrop winner-${result.winner}`}
          role="dialog"
          aria-modal="true"
          aria-labelledby="result-title"
        >
          <section className="result-card duel-result-card">
            <button className="result-close" type="button" onClick={resetChallenge}
              aria-label="关闭结算">×</button>
            <div className="result-kicker"><Trophy size={18} />DUO BATTLE COMPLETE</div>
            <div className="winner-announcement">
              <div className="winner-crown">
                {result.winner === "tie"
                  ? "="
                  : result.winner === "incomplete"
                    ? "!"
                    : <Trophy size={24} />}
              </div>
              <div>
                <span>本场胜负</span>
                <h2 id="result-title">
                  {result.winner === "tie"
                    ? "势均力敌 · 平局！"
                    : result.winner === "incomplete"
                      ? "本局未完成"
                      : `${PLAYER_META[result.winner].name} 获胜！`}
                </h2>
                <p>
                  {result.winner === "tie"
                    ? "双方最终得分相同，再来一局决出胜负"
                    : result.winner === "incomplete"
                      ? "双方完成度均不足 50%，本场不判定胜负"
                      : `以 ${result.margin} 分优势拿下本场对战`}
                </p>
              </div>
            </div>

            <div className="duel-result-players">
              {PLAYER_SLOTS.map((slot) => (
                <DuelResultPlayer
                  key={slot}
                  slot={slot}
                  result={result.players[slot]}
                  isWinner={result.winner === slot}
                  isTie={result.winner === "tie"}
                />
              ))}
            </div>

            <div className="duel-stage-results">
              <div className="duel-stage-heading">
                <span>分阶段对决</span><small>RED / BLUE</small>
              </div>
              {result.players.left.stages.map((stage, index) => {
                const opponentStage = result.players.right.stages[index];
                return (
                  <div className="duel-stage-row" key={stage.label}>
                    <strong className="player-left">{stage.score}</strong>
                    <div>
                      <span>{stage.label}</span>
                      <div className="duel-stage-bars" aria-hidden="true">
                        <i className="player-left" style={{ width: `${stage.score}%` }} />
                        <i className="player-right" style={{ width: `${opponentStage.score}%` }} />
                      </div>
                    </div>
                    <strong className="player-right">{opponentStage.score}</strong>
                  </div>
                );
              })}
            </div>
            <div className="duel-result-actions">
              <div className="result-verdict-mark" aria-hidden="true">
                <span>RED</span><b>VS</b><span>BLUE</span>
              </div>
              <button className="primary-action result-retry" type="button" onClick={resetChallenge}>
                <RefreshCw size={19} />再来一局
              </button>
            </div>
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

function DuelResultPlayer({
  slot,
  result,
  isWinner,
  isTie,
}: {
  slot: PlayerSlot;
  result: ChallengeResult;
  isWinner: boolean;
  isTie: boolean;
}) {
  return (
    <article
      className={`duel-result-player player-${slot} ${
        isWinner ? "is-winner" : ""
      }`}
    >
      <div className="result-player-head">
        <span>{PLAYER_META[slot].shortName}</span>
        <div><strong>{PLAYER_META[slot].name}</strong><small>{result.rating}</small></div>
        {(isWinner || isTie) && <b>{isTie ? "DRAW" : "WINNER"}</b>}
      </div>
      <div className="result-player-score">
        <strong>{result.finalScore}</strong><span>FINAL SCORE</span>
      </div>
      <div className="result-player-stats">
        <div><Check size={17} /><span>完成度</span><strong>{result.completion}%</strong></div>
        <div><Award size={17} /><span>积分</span><strong>+{result.points}</strong></div>
        <div><Zap size={17} /><span>最佳</span><strong>{bestPartLabel[result.bestPart]}</strong></div>
      </div>
    </article>
  );
}
