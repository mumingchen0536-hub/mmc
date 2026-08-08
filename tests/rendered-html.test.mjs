import assert from "node:assert/strict";
import { access, readFile, stat } from "node:fs/promises";
import test from "node:test";

async function render() {
  const workerUrl = new URL("../dist/server/index.js", import.meta.url);
  workerUrl.searchParams.set("test", `${process.pid}-${Date.now()}`);
  const { default: worker } = await import(workerUrl.href);
  return worker.fetch(
    new Request("http://localhost/", {
      headers: { accept: "text/html" },
    }),
    { ASSETS: { fetch: async () => new Response("Not found", { status: 404 }) } },
    { waitUntil() {}, passThroughOnException() {} },
  );
}

test("server-renders the motion challenge shell", async () => {
  const response = await render();
  assert.equal(response.status, 200);
  assert.match(response.headers.get("content-type") ?? "", /^text\/html\b/i);

  const html = await response.text();
  assert.match(html, /<title>MOVE SYNC｜双人跟练对战<\/title>/i);
  assert.match(html, /MOVE/);
  assert.match(html, /SYNC/);
  assert.match(html, /开始对战/);
  assert.match(html, /教练示范/);
  assert.match(html, /我的画面/);
  assert.match(html, /particle-layer/);
  assert.match(html, /双人实时比分/);
  assert.match(html, /红队/);
  assert.match(html, /蓝队/);
  assert.doesNotMatch(html, /玩家 [12]/);
  assert.match(html, /LEFT LANE/);
  assert.match(html, /RIGHT LANE/);
  assert.match(html, /arena-atmosphere/);
  assert.match(html, /energy-bridge/);
  assert.match(html, /versus-core-ring/);
  assert.match(html, /沉浸式双人动作对战区域/);
  assert.match(html, /打开裸眼 3D 手势彩蛋/);
  assert.doesNotMatch(html, /class="topbar"|class="readiness-strip"/);
  assert.doesNotMatch(html, /codex-preview|react-loading-skeleton/i);
});

test("recovers cached demo video readiness without locking the start button", async () => {
  const [source, styles] = await Promise.all([
    readFile(
      new URL("../components/challenge/ChallengeApp.tsx", import.meta.url),
      "utf8",
    ),
    readFile(new URL("../app/globals.css", import.meta.url), "utf8"),
  ]);
  assert.match(source, /readyState >= HTMLMediaElement\.HAVE_CURRENT_DATA/);
  assert.match(source, /waitForPlayableVideo\(demo\)/);
  assert.match(source, /disabled=\{!standardData\}/);
  assert.doesNotMatch(source, /disabled=\{!standardData \|\| !videoReady\}/);
  assert.match(
    styles,
    /\.camera-surface canvas\s*\{[^}]*object-fit:\s*contain;/s,
  );
  assert.match(
    styles,
    /\.camera-surface video\s*\{[^}]*object-fit:\s*cover;/s,
  );
  assert.match(styles, /--team-red:\s*#ff4057;/);
  assert.match(styles, /--team-blue:\s*#2f8cff;/);
  assert.deepEqual(
    [...styles.matchAll(/--split:\s*([^;]+);/g)].map((match) => match[1].trim()),
    ["45%", "45%", "45%", "45%"],
  );
});

test("ships valid reusable reference pose data", async () => {
  const raw = await readFile(
    new URL("../public/data/dance.pose.json", import.meta.url),
    "utf8",
  );
  const data = JSON.parse(raw);
  assert.equal(data.version, 1);
  assert.equal(data.source, "dance.mp4");
  assert.ok(data.durationMs > 15_000);
  assert.ok(data.frames.length > 100);
  assert.ok(data.summary.coverage > 0.9);
  assert.equal(data.frames[0].l.length, 33);
  assert.equal(data.frames[0].n.length, 33);
  assert.ok("leftShoulder" in data.frames[0].a);
  assert.ok(
    data.frames.every(
      (frame, index) => index === 0 || frame.t > data.frames[index - 1].t,
    ),
  );
});

test("includes local video, MediaPipe runtime and regeneration tooling", async () => {
  const [video, poseModel, handModel, catCutout] = await Promise.all([
    stat(new URL("../public/dance.mp4", import.meta.url)),
    stat(
      new URL(
        "../public/mediapipe/pose_landmarker_lite.task",
        import.meta.url,
      ),
    ),
    stat(new URL("../public/mediapipe/hand_landmarker.task", import.meta.url)),
    stat(new URL("../public/cat-cutout.png", import.meta.url)),
  ]);
  assert.ok(video.size > 1_000_000);
  assert.ok(poseModel.size > 1_000_000);
  assert.ok(handModel.size > 1_000_000);
  assert.ok(catCutout.size > 100_000);
  await Promise.all([
    access(new URL("../scripts/extract_pose.py", import.meta.url)),
    access(new URL("../lib/pose/scoring.ts", import.meta.url)),
    access(new URL("../lib/pose/settlement.ts", import.meta.url)),
    access(new URL("../lib/pose/config.ts", import.meta.url)),
    access(new URL("../lib/hands/runtime.ts", import.meta.url)),
    access(
      new URL(
        "../components/easter-egg/GestureCatExperience.tsx",
        import.meta.url,
      ),
    ),
    access(
      new URL("../components/easter-egg/CatReliefScene.tsx", import.meta.url),
    ),
    access(
      new URL(
        "../components/easter-egg/createCatDimensionModel.ts",
        import.meta.url,
      ),
    ),
    access(new URL("../scripts/build_cat_dimension_spec.mjs", import.meta.url)),
    access(
      new URL(
        "../docs/img2threejs/cat/object-sculpt-spec.json",
        import.meta.url,
      ),
    ),
  ]);
});

test("renders the cat easter egg as a procedural volumetric img2threejs character", async () => {
  const [sceneSource, modelSource, experienceSource, specSource] = await Promise.all([
    readFile(
      new URL("../components/easter-egg/CatReliefScene.tsx", import.meta.url),
      "utf8",
    ),
    readFile(
      new URL(
        "../components/easter-egg/createCatDimensionModel.ts",
        import.meta.url,
      ),
      "utf8",
    ),
    readFile(
      new URL(
        "../components/easter-egg/GestureCatExperience.tsx",
        import.meta.url,
      ),
      "utf8",
    ),
    readFile(
      new URL(
        "../docs/img2threejs/cat/object-sculpt-spec.json",
        import.meta.url,
      ),
      "utf8",
    ),
  ]);

  assert.match(sceneSource, /THREE\.WebGLRenderer/);
  assert.match(sceneSource, /createCatDimensionModel/);
  assert.match(sceneSource, /RoomEnvironment/);
  assert.match(sceneSource, /shadowMap\.enabled = true/);
  assert.match(modelSource, /CapsuleGeometry/);
  assert.match(modelSource, /RoundedBoxGeometry/);
  assert.match(modelSource, /InstancedMesh/);
  assert.match(modelSource, /sculptRuntime/);
  assert.match(modelSource, /method: "img2threejs"/);
  assert.match(experienceSource, /<CatReliefScene/);
  assert.match(experienceSource, /\* 270/);
  assert.match(experienceSource, /\* 330/);
  assert.doesNotMatch(experienceSource, /\/cat\.jpg/);
  assert.doesNotMatch(sceneSource, /cat-cutout\.png/);
  assert.equal(JSON.parse(specSource).schemaVersion, "2.1");
  assert.equal(JSON.parse(specSource).componentTree.length, 28);
});
