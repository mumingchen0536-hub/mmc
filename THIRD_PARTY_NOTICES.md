# Third-party notices and demo assets

MOVE SYNC includes third-party libraries, runtime files, models and demo media so a fresh clone can
run without downloading additional browser inference assets.

## MediaPipe

The files under `public/mediapipe/` are associated with Google MediaPipe Tasks. MediaPipe is
distributed under the Apache License 2.0. Review the upstream project and license before
redistributing modified model or runtime files:

- <https://github.com/google-ai-edge/mediapipe>
- <https://github.com/google-ai-edge/mediapipe/blob/master/LICENSE>

## JavaScript and Python dependencies

Dependencies installed through npm or pip retain their own licenses. Important upstream projects
include:

- Next.js and React
- MediaPipe Tasks Vision
- Three.js
- GSAP
- Anime.js
- Vite and vinext
- OpenCV and NumPy

See `package.json`, `package-lock.json` and `scripts/requirements-pose.txt` for exact versions.
The repository MIT License does not replace the licenses of these dependencies.

## img2threejs

The procedural character reconstruction follows the code-first workflow and quality gates from
the upstream img2threejs project:

- <https://github.com/hoainho/img2threejs>
- <https://github.com/hoainho/img2threejs/blob/main/LICENSE>

img2threejs is distributed under the Apache License 2.0. The runtime character implementation in
this repository is project source code, while the upstream workflow and tools retain their own
license and notices.

## Demo video and visual assets

The following demo assets are distributed with the repository for local demonstration:

- `dance.mp4`
- `public/dance.mp4`
- `public/cat.jpg`
- `public/cat-cutout.png`
- `public/og.png`
- reference-derived analysis images, material maps and comparison captures under
  `docs/img2threejs/cat/`

These files are not automatically licensed under the repository MIT License. Their use,
publication and redistribution depend on the rights held by their respective creator or provider.
Before using this project in a public event, commercial product, hosted service or redistributed
template, replace the demo video and character imagery with assets for which you have the required
rights.
