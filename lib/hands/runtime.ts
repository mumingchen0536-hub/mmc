"use client";

import {
  FilesetResolver,
  HandLandmarker,
} from "@mediapipe/tasks-vision";

let handLandmarkerPromise: Promise<HandLandmarker> | null = null;

export async function getHandLandmarker() {
  if (!handLandmarkerPromise) {
    const initialization = (async () => {
      const vision = await FilesetResolver.forVisionTasks("/mediapipe/wasm");
      const options = {
        runningMode: "VIDEO" as const,
        numHands: 2,
        minHandDetectionConfidence: 0.45,
        minHandPresenceConfidence: 0.45,
        minTrackingConfidence: 0.45,
      };
      try {
        return await HandLandmarker.createFromOptions(vision, {
          ...options,
          baseOptions: {
            modelAssetPath: "/mediapipe/hand_landmarker.task",
            delegate: "GPU",
          },
        });
      } catch {
        return HandLandmarker.createFromOptions(vision, {
          ...options,
          baseOptions: {
            modelAssetPath: "/mediapipe/hand_landmarker.task",
            delegate: "CPU",
          },
        });
      }
    })();
    handLandmarkerPromise = initialization.catch((error) => {
      handLandmarkerPromise = null;
      throw error;
    });
  }
  return handLandmarkerPromise;
}

