export type LandmarkTuple = [x: number, y: number, z: number, visibility: number];

export type PoseFrameStatus = "detected" | "interpolated";

export interface PoseFrame {
  t: number;
  s: PoseFrameStatus;
  q: number;
  l: LandmarkTuple[];
  n: LandmarkTuple[];
  a: Record<string, number>;
}

export interface StandardPoseData {
  version: number;
  source: string;
  generatedAt: string;
  durationMs: number;
  sampleIntervalMs: number;
  video: {
    fps: number;
    width: number;
    height: number;
    frameCount: number;
  };
  summary: {
    sampledFrames: number;
    detectedFrames: number;
    interpolatedFrames: number;
    droppedFrames: number;
    coverage: number;
  };
  frames: PoseFrame[];
}

export interface PoseScore {
  total: number;
  arms: number;
  legs: number;
  torso: number;
  confidence: number;
  mirroredMatch: boolean;
}

export interface ScoreSample extends PoseScore {
  timestampMs: number;
}

export interface StageResult {
  label: string;
  score: number;
  completion: number;
}

export interface ChallengeResult {
  finalScore: number;
  completion: number;
  points: number;
  rating: string;
  stages: StageResult[];
  bestPart: "arms" | "legs" | "torso";
}

export type PlayerSlot = "left" | "right";

export interface DuelResult {
  players: Record<PlayerSlot, ChallengeResult>;
  winner: PlayerSlot | "tie" | "incomplete";
  margin: number;
}
