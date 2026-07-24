#!/usr/bin/env python3
"""Extract reusable MediaPipe Pose reference data from a demonstration video."""

from __future__ import annotations

import argparse
import json
import math
from dataclasses import dataclass
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

import cv2
import mediapipe as mp
import numpy as np


IMPORTANT_LANDMARKS = [0, 11, 12, 13, 14, 15, 16, 23, 24, 25, 26, 27, 28, 29, 30]


def rounded(value: float, digits: int = 5) -> float:
    return round(float(value), digits)


def distance(first: list[float], second: list[float]) -> float:
    return math.sqrt(sum((first[index] - second[index]) ** 2 for index in range(3)))


def midpoint(first: list[float], second: list[float]) -> list[float]:
    return [
        (first[0] + second[0]) / 2,
        (first[1] + second[1]) / 2,
        (first[2] + second[2]) / 2,
        min(first[3], second[3]),
    ]


def normalize(landmarks: list[list[float]]) -> list[list[float]]:
    hip_center = midpoint(landmarks[23], landmarks[24])
    shoulder_center = midpoint(landmarks[11], landmarks[12])
    scale = max(distance(hip_center, shoulder_center), 0.08)
    return [
        [
            rounded((point[0] - hip_center[0]) / scale),
            rounded((point[1] - hip_center[1]) / scale),
            rounded((point[2] - hip_center[2]) / scale),
            rounded(point[3], 4),
        ]
        for point in landmarks
    ]


def joint_angle(
    landmarks: list[list[float]], first: int, vertex: int, last: int
) -> float:
    a = np.array(landmarks[first][:3], dtype=np.float64)
    b = np.array(landmarks[vertex][:3], dtype=np.float64)
    c = np.array(landmarks[last][:3], dtype=np.float64)
    first_vector = a - b
    second_vector = c - b
    magnitude = np.linalg.norm(first_vector) * np.linalg.norm(second_vector)
    if magnitude < 1e-7:
        return 0.0
    cosine = np.clip(np.dot(first_vector, second_vector) / magnitude, -1, 1)
    return rounded(np.degrees(np.arccos(cosine)), 3)


def calculate_angles(landmarks: list[list[float]]) -> dict[str, float]:
    shoulder_center = midpoint(landmarks[11], landmarks[12])
    hip_center = midpoint(landmarks[23], landmarks[24])
    torso_tilt = math.degrees(
        math.atan2(
            shoulder_center[0] - hip_center[0],
            hip_center[1] - shoulder_center[1],
        )
    )
    shoulder_line = math.degrees(
        math.atan2(
            landmarks[12][1] - landmarks[11][1],
            landmarks[12][0] - landmarks[11][0],
        )
    )
    return {
        "leftShoulder": joint_angle(landmarks, 23, 11, 13),
        "rightShoulder": joint_angle(landmarks, 24, 12, 14),
        "leftElbow": joint_angle(landmarks, 11, 13, 15),
        "rightElbow": joint_angle(landmarks, 12, 14, 16),
        "leftHip": joint_angle(landmarks, 11, 23, 25),
        "rightHip": joint_angle(landmarks, 12, 24, 26),
        "leftKnee": joint_angle(landmarks, 23, 25, 27),
        "rightKnee": joint_angle(landmarks, 24, 26, 28),
        "torsoTilt": rounded(torso_tilt, 3),
        "shoulderLine": rounded(shoulder_line, 3),
    }


def frame_quality(landmarks: list[list[float]]) -> float:
    return sum(landmarks[index][3] for index in IMPORTANT_LANDMARKS) / len(
        IMPORTANT_LANDMARKS
    )


@dataclass
class ExtractedFrame:
    timestamp_ms: int
    landmarks: list[list[float]] | None
    quality: float = 0.0
    status: str = "missing"


def interpolate_missing(
    frames: list[ExtractedFrame], maximum_gap_ms: int
) -> list[ExtractedFrame]:
    valid_indices = [
        index for index, frame in enumerate(frames) if frame.landmarks is not None
    ]
    if not valid_indices:
        return frames

    for index, frame in enumerate(frames):
        if frame.landmarks is not None:
            continue
        before = next((item for item in reversed(valid_indices) if item < index), None)
        after = next((item for item in valid_indices if item > index), None)
        if before is None or after is None:
            continue
        first = frames[before]
        second = frames[after]
        gap = second.timestamp_ms - first.timestamp_ms
        if gap > maximum_gap_ms or gap <= 0:
            continue
        ratio = (frame.timestamp_ms - first.timestamp_ms) / gap
        frame.landmarks = [
            [
                rounded(
                    first.landmarks[point][axis]
                    + (
                        second.landmarks[point][axis]
                        - first.landmarks[point][axis]
                    )
                    * ratio,
                    5 if axis < 3 else 4,
                )
                for axis in range(4)
            ]
            for point in range(33)
        ]
        frame.quality = first.quality + (second.quality - first.quality) * ratio
        frame.status = "interpolated"
    return frames


def parse_args() -> argparse.Namespace:
    parser = argparse.ArgumentParser(
        description="Extract MediaPipe Pose landmarks and angles from a video."
    )
    parser.add_argument("input", nargs="?", default="dance.mp4")
    parser.add_argument(
        "--output", default="public/data/dance.pose.json", help="Output JSON path."
    )
    parser.add_argument(
        "--interval-ms",
        type=int,
        default=100,
        help="Sampling interval. 100ms = 10 samples/second.",
    )
    parser.add_argument(
        "--min-visibility",
        type=float,
        default=0.42,
        help="Reject a sample when important-landmark visibility is below this.",
    )
    parser.add_argument(
        "--max-interpolation-gap-ms",
        type=int,
        default=600,
        help="Interpolate only short detection gaps up to this duration.",
    )
    return parser.parse_args()


def main() -> None:
    args = parse_args()
    input_path = Path(args.input).resolve()
    output_path = Path(args.output).resolve()
    if not input_path.exists():
        raise SystemExit(f"Video not found: {input_path}")
    if args.interval_ms <= 0:
        raise SystemExit("--interval-ms must be greater than zero.")

    capture = cv2.VideoCapture(str(input_path))
    if not capture.isOpened():
        raise SystemExit(f"Could not open video: {input_path}")

    fps = float(capture.get(cv2.CAP_PROP_FPS) or 30)
    frame_count = int(capture.get(cv2.CAP_PROP_FRAME_COUNT))
    width = int(capture.get(cv2.CAP_PROP_FRAME_WIDTH))
    height = int(capture.get(cv2.CAP_PROP_FRAME_HEIGHT))
    duration_ms = int(round(frame_count / fps * 1000))
    sample_every_frames = max(1, int(round(args.interval_ms / 1000 * fps)))
    frames: list[ExtractedFrame] = []

    pose_module = mp.solutions.pose
    with pose_module.Pose(
        static_image_mode=False,
        model_complexity=2,
        smooth_landmarks=True,
        enable_segmentation=False,
        min_detection_confidence=0.45,
        min_tracking_confidence=0.45,
    ) as pose:
        frame_index = 0
        while True:
            ok, bgr_frame = capture.read()
            if not ok:
                break
            if frame_index % sample_every_frames != 0:
                frame_index += 1
                continue

            timestamp_ms = int(round(frame_index / fps * 1000))
            rgb_frame = cv2.cvtColor(bgr_frame, cv2.COLOR_BGR2RGB)
            result = pose.process(rgb_frame)
            if not result.pose_landmarks:
                frames.append(ExtractedFrame(timestamp_ms, None))
            else:
                landmarks = [
                    [
                        rounded(point.x),
                        rounded(point.y),
                        rounded(point.z),
                        rounded(point.visibility, 4),
                    ]
                    for point in result.pose_landmarks.landmark
                ]
                quality = frame_quality(landmarks)
                if quality < args.min_visibility:
                    frames.append(ExtractedFrame(timestamp_ms, None, quality))
                else:
                    frames.append(
                        ExtractedFrame(
                            timestamp_ms, landmarks, quality, "detected"
                        )
                    )
            frame_index += 1

    capture.release()
    raw_detected = sum(frame.landmarks is not None for frame in frames)
    interpolate_missing(frames, args.max_interpolation_gap_ms)

    serialized_frames: list[dict[str, Any]] = []
    for frame in frames:
        if frame.landmarks is None:
            continue
        normalized = normalize(frame.landmarks)
        serialized_frames.append(
            {
                "t": frame.timestamp_ms,
                "s": frame.status,
                "q": rounded(frame.quality, 4),
                "l": frame.landmarks,
                "n": normalized,
                "a": calculate_angles(normalized),
            }
        )

    interpolated = sum(frame.status == "interpolated" for frame in frames)
    dropped = len(frames) - len(serialized_frames)
    output = {
        "version": 1,
        "source": input_path.name,
        "generatedAt": datetime.now(timezone.utc).isoformat(),
        "durationMs": duration_ms,
        "sampleIntervalMs": args.interval_ms,
        "video": {
            "fps": fps,
            "width": width,
            "height": height,
            "frameCount": frame_count,
        },
        "summary": {
            "sampledFrames": len(frames),
            "detectedFrames": raw_detected,
            "interpolatedFrames": interpolated,
            "droppedFrames": dropped,
            "coverage": rounded(len(serialized_frames) / max(1, len(frames)), 4),
        },
        "frames": serialized_frames,
    }

    output_path.parent.mkdir(parents=True, exist_ok=True)
    output_path.write_text(
        json.dumps(output, ensure_ascii=False, separators=(",", ":")),
        encoding="utf-8",
    )
    print(
        f"Wrote {len(serialized_frames)} reference frames to {output_path} "
        f"(coverage {output['summary']['coverage']:.1%}, "
        f"{interpolated} interpolated, {dropped} dropped)."
    )


if __name__ == "__main__":
    main()

