---
name: gesture-controls
description: Add webcam hand, face or body control to a browser game with MediaPipe Tasks Vision, including steering by hand position, pinch to act, smoothing and dead zones, camera permission, keyboard fallback, self-hosted model files, and blocking the library's usage reporting to Google. Use when a game should be played with gestures, hand tracking, a webcam, head movement or body movement.
license: MIT
metadata:
  plugin: open-game-studio
  version: "1.1.0"
  repos: google-ai-edge/mediapipe
---

# Webcam Controls With MediaPipe

Use `@mediapipe/tasks-vision` (`@^1.5.0`, Apache-2.0). Hand input feeds the same `input` object as the keyboard, so the rules never know which one is in use.

## 1. Before You Start

- **Build the game with keyboard or touch first.** Gestures are slower and noisier. Pick actions that forgive this: steer, aim roughly, open and close, hold a pose. Avoid precise jumps and fast combos.
- **Keep keyboard or touch working.** Players may have no camera, refuse access, or be unable to hold a hand up.
- **Rest matters.** An arm held up tires in about a minute. Keep rounds short.

## 2. Privacy

- **The library reports usage metrics to Google** about once a minute (confirmed by watching its requests). Camera pictures are processed on the device. Google's notice makes you responsible for telling players and getting consent where the law requires it.
- **To block it,** serve the game with a content security policy containing `connect-src 'self'`. In our test this stopped the request and hand tracking kept working. Add other addresses only if the game needs them.
- Ask for the camera **after a button press**, with a sentence saying what it is for and that pictures stay on the device. Stop the camera when the player leaves the mode.
- Never record or upload camera pictures.

## 3. Set Up

```bash
pnpm add @mediapipe/tasks-vision
mkdir -p public/mediapipe
cp -r node_modules/@mediapipe/tasks-vision/wasm public/mediapipe/wasm
curl -o public/mediapipe/hand_landmarker.task https://storage.googleapis.com/mediapipe-models/hand_landmarker/hand_landmarker/float16/1/hand_landmarker.task
```

The model is 7.8 MB with SHA-256 `fbc2a30080c3c557093b5ddfc334698132eb341044ccee322ccf8bcf3607cde1`. Check it after downloading. Host the files yourself; a CDN link can change, and it would break the policy above. The wasm folder adds 14 to 18 MB per variant, so load it only when the player turns gestures on.

Cameras need `https://` or `localhost`. Keep the dev server on `127.0.0.1`.

Read `references/hand-input.md` for a tested module that gives steering and pinch.

## 4. Make It Feel Steady

- **Smooth** the position, but keep the delay under 0.1 s.
- **Dead zone** in the middle, about 12% of the range, so a resting hand means straight ahead.
- **Two limits for on and off.** Pinch starts below 0.3 and ends above 0.45, so it does not flicker.
- **Measure against hand size,** not pixels, so it works near and far.
- **Mirror** left and right. Players expect a mirror.
- **Hand lost:** return to neutral at once, and pause if it stays lost for more than a second.
- **Show what the camera sees** as a small outline, so players can correct their position.

## 5. Test

Check four cases: allowed, refused, no camera, and hand leaving the picture. Chromium can use a recorded hand instead of a camera with `--use-fake-device-for-media-stream --use-file-for-fake-video-capture=hand.y4m`. Automated tests cannot judge comfort, so ask the user to play a full round.
