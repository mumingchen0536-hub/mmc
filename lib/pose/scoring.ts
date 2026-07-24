import { scoringConfig } from "./config";
import {
  averageVisibility,
  calculateAngles,
  clamp,
  mirrorNormalizedLandmarks,
  normalizeLandmarks,
} from "./geometry";
import type { LandmarkTuple, PoseFrame, PoseScore } from "./types";

const GROUPS = {
  arms: {
    angles: ["leftShoulder", "rightShoulder", "leftElbow", "rightElbow"],
    points: [13, 14, 15, 16],
  },
  legs: {
    angles: ["leftHip", "rightHip", "leftKnee", "rightKnee"],
    points: [25, 26, 27, 28, 31, 32],
  },
  torso: {
    angles: ["torsoTilt", "shoulderLine"],
    points: [0, 11, 12, 23, 24],
  },
} as const;

const angleDifference = (first: number, second: number) => {
  const raw = Math.abs(first - second) % 360;
  return Math.min(raw, 360 - raw);
};

const similarityFromDifference = (difference: number, threshold: number) =>
  Math.pow(clamp(1 - difference / threshold), 1.35);

function facingSignature(landmarks: LandmarkTuple[]) {
  const shoulderWidth = Math.max(
    Math.abs(landmarks[11][0] - landmarks[12][0]),
    0.1,
  );
  const shoulderDepth = (landmarks[11][2] - landmarks[12][2]) / shoulderWidth;
  const hipDepth = (landmarks[23][2] - landmarks[24][2]) / shoulderWidth;
  return clamp((shoulderDepth + hipDepth) / 2, -2, 2);
}

function comparePose(
  userNormalized: LandmarkTuple[],
  referenceNormalized: LandmarkTuple[],
) {
  const userAngles = calculateAngles(userNormalized);
  const referenceAngles = calculateAngles(referenceNormalized);
  const output = { arms: 0, legs: 0, torso: 0 };

  for (const groupName of Object.keys(GROUPS) as Array<keyof typeof GROUPS>) {
    const group = GROUPS[groupName];
    const angleScore =
      group.angles.reduce((sum, angleName) => {
        const difference = angleDifference(
          userAngles[angleName],
          referenceAngles[angleName],
        );
        return (
          sum +
          similarityFromDifference(
            difference,
            scoringConfig.thresholds.angleDegrees,
          )
        );
      }, 0) / group.angles.length;

    let positionSimilarity = 0;
    let positionWeight = 0;
    for (const index of group.points) {
      const userPoint = userNormalized[index];
      const referencePoint = referenceNormalized[index];
      const visibility = Math.min(userPoint[3], referencePoint[3]);
      if (visibility < 0.25) continue;
      const difference = Math.hypot(
        userPoint[0] - referencePoint[0],
        userPoint[1] - referencePoint[1],
        (userPoint[2] - referencePoint[2]) * 0.45,
      );
      positionSimilarity +=
        similarityFromDifference(
          difference,
          scoringConfig.thresholds.normalizedDistance,
        ) * visibility;
      positionWeight += visibility;
    }
    const positionScore =
      positionWeight > 0 ? positionSimilarity / positionWeight : angleScore;

    const orientationDifference =
      groupName === "torso"
        ? angleDifference(userAngles.torsoTilt, referenceAngles.torsoTilt)
        : Math.abs(
            facingSignature(userNormalized) -
              facingSignature(referenceNormalized),
          ) * 28;
    const orientationScore = similarityFromDifference(
      orientationDifference,
      scoringConfig.thresholds.orientationDegrees,
    );

    output[groupName] =
      (angleScore * scoringConfig.components.angle +
        positionScore * scoringConfig.components.position +
        orientationScore * scoringConfig.components.orientation) *
      100;
  }

  const total =
    output.arms * scoringConfig.weights.arms +
    output.legs * scoringConfig.weights.legs +
    output.torso * scoringConfig.weights.torso;
  return { ...output, total };
}

export function scorePose(
  userLandmarks: LandmarkTuple[],
  reference: PoseFrame,
): PoseScore {
  const userNormalized = normalizeLandmarks(userLandmarks);
  const direct = comparePose(userNormalized, reference.n);
  const mirrored = comparePose(
    userNormalized,
    mirrorNormalizedLandmarks(reference.n),
  );
  const selected = mirrored.total > direct.total ? mirrored : direct;
  const confidence = averageVisibility(userLandmarks);
  const normalizedConfidence = clamp(
    (confidence - scoringConfig.minimumVisibility) /
      (1 - scoringConfig.minimumVisibility),
    0,
    1,
  );
  // Visibility below the configured threshold is filtered before scoring.
  // Above it, confidence is only a small stabilizer so pose quality—not lighting—
  // remains the main source of the score.
  const confidenceFactor = 0.96 + normalizedConfidence * 0.04;

  return {
    total: selected.total * confidenceFactor,
    arms: selected.arms * confidenceFactor,
    legs: selected.legs * confidenceFactor,
    torso: selected.torso * confidenceFactor,
    confidence,
    mirroredMatch: selected === mirrored,
  };
}

export function buildFeedback(score: PoseScore, detectedPeople = 1) {
  if (detectedPeople > 1) return "请保持镜头前仅一人";
  if (score.confidence < scoringConfig.minimumVisibility)
    return "请后退一步，保持全身入镜";
  if (score.total >= scoringConfig.feedback.excellent) return "动作很标准！";
  if (score.total >= scoringConfig.feedback.good) return "很好，继续保持节奏";

  const weakest = [
    ["arms", score.arms],
    ["legs", score.legs],
    ["torso", score.torso],
  ].sort((a, b) => Number(a[1]) - Number(b[1]))[0][0];

  if (weakest === "arms") return "手臂再抬高一点";
  if (weakest === "legs") return "膝盖再弯一点，重心放低";
  return "挺直身体，肩膀放松";
}
