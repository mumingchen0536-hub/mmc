import { scoringConfig } from "./config";
import type {
  ChallengeResult,
  ScoreSample,
  StageResult,
} from "./types";

const mean = (values: number[]) =>
  values.length
    ? values.reduce((sum, value) => sum + value, 0) / values.length
    : 0;

const stageLabels = ["热身起势", "节奏爆发", "收尾定格"];

export function settleChallenge(
  samples: ScoreSample[],
  durationMs: number,
): ChallengeResult {
  const expectedSamples = Math.max(
    1,
    Math.floor(durationMs / scoringConfig.sampleIntervalMs),
  );
  const completion = Math.min(100, (samples.length / expectedSamples) * 100);
  const averageScore = mean(samples.map((sample) => sample.total));
  const finalScore = Math.round(
    averageScore * scoringConfig.points.scoreWeight +
      completion * scoringConfig.points.completionWeight,
  );
  const eligibleForPoints =
    completion >= scoringConfig.points.minimumCompletionForPoints;
  const tier = eligibleForPoints
    ? scoringConfig.points.tiers.find((item) => finalScore >= item.min) ??
      scoringConfig.points.tiers[scoringConfig.points.tiers.length - 1]
    : { points: 0, rating: "未完成 · 再试一次" };

  const stages: StageResult[] = stageLabels.map((label, index) => {
    const start = (durationMs / 3) * index;
    const end = (durationMs / 3) * (index + 1);
    const stageSamples = samples.filter((sample) => {
      const withinEnd = index === stageLabels.length - 1
        ? sample.timestampMs <= end
        : sample.timestampMs < end;
      return sample.timestampMs >= start && withinEnd;
    });
    const expected = Math.max(1, expectedSamples / 3);
    return {
      label,
      score: Math.round(mean(stageSamples.map((sample) => sample.total))),
      completion: Math.min(100, Math.round((stageSamples.length / expected) * 100)),
    };
  });

  const partScores = {
    arms: mean(samples.map((sample) => sample.arms)),
    legs: mean(samples.map((sample) => sample.legs)),
    torso: mean(samples.map((sample) => sample.torso)),
  };
  const bestPart = (
    Object.entries(partScores).sort((a, b) => b[1] - a[1])[0]?.[0] ?? "torso"
  ) as ChallengeResult["bestPart"];

  return {
    finalScore,
    completion: Math.round(completion),
    points: tier.points,
    rating: tier.rating,
    stages,
    bestPart,
  };
}
