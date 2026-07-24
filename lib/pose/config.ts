export const scoringConfig = {
  sampleIntervalMs: 100,
  minimumVisibility: 0.48,
  lostPoseAfterMs: 850,
  maximumReferenceGapMs: 650,
  weights: {
    arms: 0.38,
    legs: 0.38,
    torso: 0.24,
  },
  components: {
    angle: 0.58,
    position: 0.32,
    orientation: 0.1,
  },
  thresholds: {
    angleDegrees: 68,
    normalizedDistance: 1.05,
    orientationDegrees: 55,
  },
  feedback: {
    excellent: 90,
    good: 78,
    close: 62,
  },
  points: {
    completionWeight: 0.2,
    scoreWeight: 0.8,
    minimumCompletionForPoints: 50,
    tiers: [
      { min: 92, points: 120, rating: "S · 节拍王者" },
      { min: 84, points: 95, rating: "A · 动作达人" },
      { min: 72, points: 70, rating: "B · 活力新星" },
      { min: 55, points: 45, rating: "C · 潜力选手" },
      { min: 0, points: 20, rating: "D · 完成挑战" },
    ],
  },
} as const;

export const standardDataUrl = "/data/dance.pose.json";
export const demoVideoUrl = "/dance.mp4";
