import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import {
  calculateAngles,
  interpolateReferenceFrame,
  normalizeLandmarks,
} from "../lib/pose/geometry";
import { assignPosesToPlayerSlots } from "../lib/pose/players";
import { scorePose } from "../lib/pose/scoring";
import {
  settleChallenge,
  settleDuelChallenge,
} from "../lib/pose/settlement";
import type {
  LandmarkTuple,
  PoseFrame,
  ScoreSample,
  StandardPoseData,
} from "../lib/pose/types";

const referenceData = JSON.parse(
  readFileSync(
    new URL("../public/data/dance.pose.json", import.meta.url),
    "utf8",
  ),
) as StandardPoseData;

const leftRightPairs = [
  [1, 4], [2, 5], [3, 6], [7, 8], [9, 10], [11, 12], [13, 14],
  [15, 16], [17, 18], [19, 20], [21, 22], [23, 24], [25, 26],
  [27, 28], [29, 30], [31, 32],
] as const;

const sampleFromScore = (
  timestampMs: number,
  value: number,
): ScoreSample => ({
  timestampMs,
  total: value,
  arms: value,
  legs: value,
  torso: value,
  confidence: 1,
  mirroredMatch: false,
});

test("reference pose scores highly against itself", () => {
  const reference = referenceData.frames[Math.floor(referenceData.frames.length / 2)];
  const score = scorePose(reference.l, reference);
  assert.ok(score.total > 94, `expected >94, received ${score.total}`);
  assert.ok(score.arms > 94);
  assert.ok(score.legs > 94);
  assert.ok(score.torso > 94);
});

test("normalization removes camera translation and body scale", () => {
  const reference = referenceData.frames[35];
  const transformed = reference.l.map(
    ([x, y, z, visibility]) =>
      [
        x * 1.7 + 0.34,
        y * 1.7 - 0.19,
        z * 1.7 + 0.08,
        visibility,
      ] as LandmarkTuple,
  );
  const originalNormalized = normalizeLandmarks(reference.l);
  const transformedNormalized = normalizeLandmarks(transformed);

  for (const index of [0, 11, 12, 15, 16, 23, 24, 27, 28, 31, 32]) {
    assert.ok(
      Math.hypot(
        originalNormalized[index][0] - transformedNormalized[index][0],
        originalNormalized[index][1] - transformedNormalized[index][1],
        originalNormalized[index][2] - transformedNormalized[index][2],
      ) < 0.0001,
    );
  }
  assert.ok(scorePose(transformed, reference).total > 94);
});

test("mirrored follow-along movement is accepted", () => {
  const reference = referenceData.frames.reduce((mostAsymmetric, frame) => {
    const asymmetry = Math.abs(frame.l[15][1] - frame.l[16][1]);
    const current = Math.abs(mostAsymmetric.l[15][1] - mostAsymmetric.l[16][1]);
    return asymmetry > current ? frame : mostAsymmetric;
  }, referenceData.frames[0]);
  const mirrored = reference.l.map(
    ([x, y, z, visibility]) => [1 - x, y, z, visibility] as LandmarkTuple,
  );
  for (const [left, right] of leftRightPairs) {
    [mirrored[left], mirrored[right]] = [mirrored[right], mirrored[left]];
  }

  const score = scorePose(mirrored, reference);
  assert.ok(score.total > 90, `expected >90, received ${score.total}`);
  assert.equal(score.mirroredMatch, true);
});

test("reference interpolation is ordered, finite and recomputes angles", () => {
  const previous = referenceData.frames[20];
  const next = referenceData.frames[21];
  const timestamp = (previous.t + next.t) / 2;
  const interpolated = interpolateReferenceFrame(
    referenceData.frames,
    timestamp,
    650,
  );
  assert.ok(interpolated);
  assert.equal(interpolated.t, timestamp);
  assert.equal(interpolated.l.length, 33);
  assert.equal(interpolated.n.length, 33);
  assert.ok(Object.values(interpolated.a).every(Number.isFinite));
  assert.deepEqual(
    calculateAngles(interpolated.n),
    interpolated.a,
  );
});

test("settlement rewards a completed challenge and rejects empty attempts", () => {
  const durationMs = 16_500;
  const completed = Array.from({ length: 165 }, (_, index) =>
    sampleFromScore(index * 100, 90),
  );
  const success = settleChallenge(completed, durationMs);
  assert.equal(success.finalScore, 92);
  assert.equal(success.completion, 100);
  assert.equal(success.points, 120);
  assert.ok(success.stages.every((stage) => stage.score === 90));

  const empty = settleChallenge([], durationMs);
  assert.equal(empty.finalScore, 0);
  assert.equal(empty.completion, 0);
  assert.equal(empty.points, 0);
  assert.match(empty.rating, /未完成/);

  const tooShort = settleChallenge(completed.slice(0, 80), durationMs);
  assert.ok(tooShort.completion < 50);
  assert.equal(tooShort.points, 0);
});

test("mirrored camera poses are assigned to stable left and right lanes", () => {
  const source = referenceData.frames[40].l;
  const screenLeftPlayer = source.map(
    ([x, y, z, visibility]) => [x + 0.22, y, z, visibility] as LandmarkTuple,
  );
  const screenRightPlayer = source.map(
    ([x, y, z, visibility]) => [x - 0.22, y, z, visibility] as LandmarkTuple,
  );

  const assigned = assignPosesToPlayerSlots([
    screenRightPlayer,
    screenLeftPlayer,
  ]);
  assert.equal(assigned.left, screenLeftPlayer);
  assert.equal(assigned.right, screenRightPlayer);
  assert.deepEqual(assignPosesToPlayerSlots([screenLeftPlayer]), {
    left: screenLeftPlayer,
  });
  assert.deepEqual(assignPosesToPlayerSlots([screenRightPlayer]), {
    right: screenRightPlayer,
  });
});

test("duel settlement selects the higher scoring player and supports a draw", () => {
  const durationMs = 16_500;
  const left = Array.from({ length: 165 }, (_, index) =>
    sampleFromScore(index * 100, 90),
  );
  const right = Array.from({ length: 165 }, (_, index) =>
    sampleFromScore(index * 100, 75),
  );
  const duel = settleDuelChallenge({ left, right }, durationMs);
  assert.equal(duel.winner, "left");
  assert.equal(duel.players.left.finalScore, 92);
  assert.equal(duel.players.right.finalScore, 80);
  assert.equal(duel.margin, 12);

  const draw = settleDuelChallenge({ left, right: left }, durationMs);
  assert.equal(draw.winner, "tie");
  assert.equal(draw.margin, 0);

  const incomplete = settleDuelChallenge({
    left: left.slice(0, 1),
    right: [],
  }, durationMs);
  assert.equal(incomplete.winner, "incomplete");
  assert.equal(incomplete.margin, 0);
});

test("generated reference data is structurally and numerically sane", () => {
  assert.ok(referenceData.frames.length > 100);
  for (let index = 0; index < referenceData.frames.length; index += 1) {
    const frame = referenceData.frames[index] as PoseFrame;
    assert.equal(frame.l.length, 33);
    assert.equal(frame.n.length, 33);
    assert.ok(frame.q >= 0 && frame.q <= 1);
    assert.ok(frame.l.flat().every(Number.isFinite));
    assert.ok(frame.n.flat().every(Number.isFinite));
    if (index > 0) assert.ok(frame.t > referenceData.frames[index - 1].t);
    for (const [name, angle] of Object.entries(frame.a)) {
      assert.ok(Number.isFinite(angle));
      if (!["torsoTilt", "shoulderLine"].includes(name)) {
        assert.ok(angle >= 0 && angle <= 180);
      }
    }
  }
});
