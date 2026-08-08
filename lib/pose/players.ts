import type { LandmarkTuple, PlayerSlot } from "./types";

export type PlayerPoseAssignments = Partial<
  Record<PlayerSlot, LandmarkTuple[]>
>;

const CENTER_LANDMARKS = [11, 12, 23, 24] as const;

export function poseCenterX(landmarks: LandmarkTuple[]): number {
  const visiblePoints = CENTER_LANDMARKS
    .map((index) => landmarks[index])
    .filter((point): point is LandmarkTuple => Boolean(point));

  if (!visiblePoints.length) return 0.5;
  return visiblePoints.reduce((sum, point) => sum + point[0], 0) /
    visiblePoints.length;
}

/**
 * The camera canvas is mirrored. A larger source X therefore appears in the
 * left lane on screen. Keeping identities tied to lanes prevents MediaPipe's
 * result ordering from swapping the two players between frames.
 */
export function assignPosesToPlayerSlots(
  poses: LandmarkTuple[][],
): PlayerPoseAssignments {
  if (!poses.length) return {};

  const ordered = [...poses].sort(
    (first, second) => poseCenterX(second) - poseCenterX(first),
  );

  if (ordered.length >= 2) {
    return { left: ordered[0], right: ordered[ordered.length - 1] };
  }

  return poseCenterX(ordered[0]) >= 0.5
    ? { left: ordered[0] }
    : { right: ordered[0] };
}
