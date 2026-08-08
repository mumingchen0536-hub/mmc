"use client";

import { POSE_CONNECTIONS } from "./geometry";
import type { LandmarkTuple } from "./types";

export interface CameraPoseOverlay {
  landmarks: LandmarkTuple[];
  accent: string;
}

export function drawCameraPoses(
  canvas: HTMLCanvasElement,
  video: HTMLVideoElement,
  poses: CameraPoseOverlay[] = [],
) {
  const width = video.videoWidth || 640;
  const height = video.videoHeight || 480;
  if (canvas.width !== width || canvas.height !== height) {
    canvas.width = width;
    canvas.height = height;
  }

  const context = canvas.getContext("2d");
  if (!context) return;
  context.save();
  context.clearRect(0, 0, width, height);
  context.translate(width, 0);
  context.scale(-1, 1);
  context.drawImage(video, 0, 0, width, height);

  for (const { landmarks, accent } of poses) {
    context.lineCap = "round";
    context.lineJoin = "round";
    context.shadowColor = "rgba(0, 0, 0, 0.7)";
    context.shadowBlur = 9;
    context.lineWidth = Math.max(4, width / 165);
    context.strokeStyle = accent;

    for (const [start, end] of POSE_CONNECTIONS) {
      const first = landmarks[start];
      const second = landmarks[end];
      if (!first || !second || first[3] < 0.35 || second[3] < 0.35) continue;
      context.beginPath();
      context.moveTo(first[0] * width, first[1] * height);
      context.lineTo(second[0] * width, second[1] * height);
      context.stroke();
    }

    context.shadowBlur = 5;
    for (const index of [
      0, 11, 12, 13, 14, 15, 16, 23, 24, 25, 26, 27, 28, 31, 32,
    ]) {
      const point = landmarks[index];
      if (!point || point[3] < 0.35) continue;
      context.beginPath();
      context.arc(
        point[0] * width,
        point[1] * height,
        Math.max(5, width / 120),
        0,
        Math.PI * 2,
      );
      context.fillStyle = index === 0 ? "#ffffff" : accent;
      context.fill();
    }
  }
  context.restore();
}
