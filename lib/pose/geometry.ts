import type { LandmarkTuple, PoseFrame } from "./types";

export const POSE_CONNECTIONS: ReadonlyArray<readonly [number, number]> = [
  [11, 12],
  [11, 13],
  [13, 15],
  [12, 14],
  [14, 16],
  [11, 23],
  [12, 24],
  [23, 24],
  [23, 25],
  [25, 27],
  [27, 29],
  [29, 31],
  [24, 26],
  [26, 28],
  [28, 30],
  [30, 32],
] as const;

const LEFT_RIGHT_PAIRS = [
  [1, 4],
  [2, 5],
  [3, 6],
  [7, 8],
  [9, 10],
  [11, 12],
  [13, 14],
  [15, 16],
  [17, 18],
  [19, 20],
  [21, 22],
  [23, 24],
  [25, 26],
  [27, 28],
  [29, 30],
  [31, 32],
] as const;

const round = (value: number, digits = 5) =>
  Number(value.toFixed(digits));

export const clamp = (value: number, min = 0, max = 1) =>
  Math.min(max, Math.max(min, value));

const distance = (a: LandmarkTuple, b: LandmarkTuple) =>
  Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);

const midpoint = (a: LandmarkTuple, b: LandmarkTuple): LandmarkTuple => [
  (a[0] + b[0]) / 2,
  (a[1] + b[1]) / 2,
  (a[2] + b[2]) / 2,
  Math.min(a[3], b[3]),
];

export function normalizeLandmarks(landmarks: LandmarkTuple[]): LandmarkTuple[] {
  const hipCenter = midpoint(landmarks[23], landmarks[24]);
  const shoulderCenter = midpoint(landmarks[11], landmarks[12]);
  const torsoLength = Math.max(distance(hipCenter, shoulderCenter), 0.08);

  return landmarks.map(([x, y, z, visibility]) => [
    round((x - hipCenter[0]) / torsoLength),
    round((y - hipCenter[1]) / torsoLength),
    round((z - hipCenter[2]) / torsoLength),
    round(visibility, 4),
  ]);
}

function jointAngle(
  landmarks: LandmarkTuple[],
  first: number,
  vertex: number,
  last: number,
) {
  const a = landmarks[first];
  const b = landmarks[vertex];
  const c = landmarks[last];
  const ab = [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
  const cb = [c[0] - b[0], c[1] - b[1], c[2] - b[2]];
  const dot = ab[0] * cb[0] + ab[1] * cb[1] + ab[2] * cb[2];
  const magnitude =
    Math.hypot(ab[0], ab[1], ab[2]) * Math.hypot(cb[0], cb[1], cb[2]);
  if (magnitude < 1e-7) return 0;
  return round((Math.acos(clamp(dot / magnitude, -1, 1)) * 180) / Math.PI, 3);
}

export function calculateAngles(landmarks: LandmarkTuple[]) {
  const shoulderCenter = midpoint(landmarks[11], landmarks[12]);
  const hipCenter = midpoint(landmarks[23], landmarks[24]);
  const torsoTilt =
    (Math.atan2(
      shoulderCenter[0] - hipCenter[0],
      hipCenter[1] - shoulderCenter[1],
    ) *
      180) /
    Math.PI;
  const shoulderLine =
    (Math.atan2(
      landmarks[12][1] - landmarks[11][1],
      landmarks[12][0] - landmarks[11][0],
    ) *
      180) /
    Math.PI;

  return {
    leftShoulder: jointAngle(landmarks, 23, 11, 13),
    rightShoulder: jointAngle(landmarks, 24, 12, 14),
    leftElbow: jointAngle(landmarks, 11, 13, 15),
    rightElbow: jointAngle(landmarks, 12, 14, 16),
    leftHip: jointAngle(landmarks, 11, 23, 25),
    rightHip: jointAngle(landmarks, 12, 24, 26),
    leftKnee: jointAngle(landmarks, 23, 25, 27),
    rightKnee: jointAngle(landmarks, 24, 26, 28),
    torsoTilt: round(torsoTilt, 3),
    shoulderLine: round(shoulderLine, 3),
  };
}

export function averageVisibility(landmarks: LandmarkTuple[]) {
  const important = [
    0, 11, 12, 13, 14, 15, 16, 23, 24, 25, 26, 27, 28, 29, 30,
  ];
  return (
    important.reduce((sum, index) => sum + (landmarks[index]?.[3] ?? 0), 0) /
    important.length
  );
}

export function mirrorNormalizedLandmarks(landmarks: LandmarkTuple[]) {
  const mirrored = landmarks.map(
    ([x, y, z, visibility]) =>
      [-x, y, z, visibility] as LandmarkTuple,
  );
  for (const [left, right] of LEFT_RIGHT_PAIRS) {
    [mirrored[left], mirrored[right]] = [mirrored[right], mirrored[left]];
  }
  return mirrored;
}

export function interpolateReferenceFrame(
  frames: PoseFrame[],
  timestampMs: number,
  maximumGapMs: number,
): PoseFrame | null {
  if (!frames.length) return null;
  if (timestampMs <= frames[0].t) return frames[0];
  if (timestampMs >= frames[frames.length - 1].t)
    return frames[frames.length - 1];

  let low = 0;
  let high = frames.length - 1;
  while (low <= high) {
    const middle = Math.floor((low + high) / 2);
    if (frames[middle].t < timestampMs) low = middle + 1;
    else high = middle - 1;
  }

  const next = frames[low];
  const previous = frames[Math.max(0, low - 1)];
  const gap = next.t - previous.t;
  if (gap > maximumGapMs) {
    return timestampMs - previous.t < next.t - timestampMs ? previous : next;
  }
  const ratio = gap > 0 ? (timestampMs - previous.t) / gap : 0;
  const interpolateTuple = (
    first: LandmarkTuple,
    second: LandmarkTuple,
  ): LandmarkTuple => [
    first[0] + (second[0] - first[0]) * ratio,
    first[1] + (second[1] - first[1]) * ratio,
    first[2] + (second[2] - first[2]) * ratio,
    first[3] + (second[3] - first[3]) * ratio,
  ];

  const normalized = previous.n.map((point, index) =>
    interpolateTuple(point, next.n[index]),
  );

  return {
    t: timestampMs,
    s:
      previous.s === "interpolated" || next.s === "interpolated"
        ? "interpolated"
        : "detected",
    q: previous.q + (next.q - previous.q) * ratio,
    l: previous.l.map((point, index) =>
      interpolateTuple(point, next.l[index]),
    ),
    n: normalized,
    a: calculateAngles(normalized),
  };
}

