"use client";

import {
  FilesetResolver,
  PoseLandmarker,
  type NormalizedLandmark,
} from "@mediapipe/tasks-vision";
import type { LandmarkTuple } from "./types";

let poseLandmarkerPromise: Promise<PoseLandmarker> | null = null;

export function toLandmarkTuples(
  landmarks: NormalizedLandmark[],
): LandmarkTuple[] {
  return landmarks.map((point) => [
    point.x,
    point.y,
    point.z ?? 0,
    point.visibility ?? 0,
  ]);
}

export async function getPoseLandmarker() {
  if (!poseLandmarkerPromise) {
    const initialization = (async () => {
      const vision = await FilesetResolver.forVisionTasks("/mediapipe/wasm");
      const options = {
        runningMode: "VIDEO" as const,
        numPoses: 2,
        minPoseDetectionConfidence: 0.45,
        minPosePresenceConfidence: 0.45,
        minTrackingConfidence: 0.45,
      };
      try {
        return await PoseLandmarker.createFromOptions(vision, {
          ...options,
          baseOptions: {
            modelAssetPath: "/mediapipe/pose_landmarker_lite.task",
            delegate: "GPU",
          },
        });
      } catch {
        return PoseLandmarker.createFromOptions(vision, {
          ...options,
          baseOptions: {
            modelAssetPath: "/mediapipe/pose_landmarker_lite.task",
            delegate: "CPU",
          },
        });
      }
    })();
    poseLandmarkerPromise = initialization.catch((error) => {
      // A transient model or WebGL failure should not poison every later retry.
      poseLandmarkerPromise = null;
      throw error;
    });
  }
  return poseLandmarkerPromise;
}
