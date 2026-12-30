# Self-Hosted Model Files

Use when: installing MediaPipe or hosting its wasm and model files.

```bash
pnpm add @mediapipe/tasks-vision
```

## Script

```bash
node scripts/setup_mediapipe.mjs --project <game-dir>          # copy wasm, download and verify the hand model
node scripts/setup_mediapipe.mjs --project <game-dir> --check  # verify only
node scripts/setup_mediapipe.mjs --help
```

The script lives in this skill's folder.

## By hand

```bash
mkdir -p public/mediapipe
cp -r node_modules/@mediapipe/tasks-vision/wasm public/mediapipe/wasm
curl -o public/mediapipe/hand_landmarker.task https://storage.googleapis.com/mediapipe-models/hand_landmarker/hand_landmarker/float16/1/hand_landmarker.task
```

The model is 7.8 MB with SHA-256 `fbc2a30080c3c557093b5ddfc334698132eb341044ccee322ccf8bcf3607cde1`. Check it after downloading.

- Host the files yourself. A CDN link can change, and it would break the `connect-src 'self'` policy.
- The wasm folder adds 14 to 18 MB per variant, so load it only when the player turns gestures on.
- Cameras need `https://` or `localhost`. Keep the dev server on `127.0.0.1`.
