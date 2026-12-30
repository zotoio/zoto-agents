---
name: gesture-controls
description: "Add webcam control to a browser game with MediaPipe Tasks Vision. Use when the user wants to play with their hand or body, asks for hand tracking, gesture controls, pinch to act, steering by hand position, head or face tracking, body pose, or a webcam game, or mentions MediaPipe or camera permission. Covers consent, keyboard fallback, smoothing and self-hosted model files."
license: MIT
metadata:
  plugin: open-game-studio
  version: "1.6.1"
  repos: google-ai-edge/mediapipe
---

# Webcam Controls With MediaPipe

Use `@mediapipe/tasks-vision` (`@^1.5.0`, Apache-2.0). Camera input feeds the same `input` object as the keyboard, so the rules never know which one is in use. Done means the game is comfortable with a camera and fully playable without one.

## Always-on rules

- Build the game with keyboard or touch first, and keep it working.
- Ask for the camera only **after a button press**, with a sentence saying what it is for and that pictures stay on the device. Stop the camera when the player leaves the mode.
- Never record or upload camera pictures.
- **The library reports usage metrics to Google** about once a minute. Serve the game with a content security policy containing `connect-src 'self'`, and tell players and get consent where the law requires it.
- Self-host the wasm and model files and check the model's SHA-256.
- Cameras need `https://` or `localhost`. Keep the dev server on `127.0.0.1`.

## Intent decision table

| Intent or trigger | What to do | Load reference / run script |
| --- | --- | --- |
| Camera permission and consent; block usage reporting to Google | Button first, plain explanation, strict CSP, stop tracks on exit | `references/privacy-and-consent.md` |
| Set up MediaPipe, self-hosted model files | Install, copy wasm, download and verify the model; load only when gestures are turned on | `references/model-setup.md`; run `node scripts/setup_mediapipe.mjs --help` |
| Steer by hand position, pinch to act | Use the tested module; mirror, measure against hand size | `references/hand-input.md` |
| Jittery, drifting or flickering control | Smooth, add a dead zone, use two pinch limits, handle a lost hand | `references/feel-and-testing.md` |
| No camera, access refused, or hand unavailable | Fall back to keyboard or touch with a short message | `references/hand-input.md` |
| Head, face or body pose control | Swap the landmarker and model; same consent and feel rules | `references/face-and-body.md` |
| Which actions suit gestures; test without a camera | Pick forgiving actions; test four cases and have the user play a round | `references/feel-and-testing.md` |

## Done when

- Allowed, refused, no camera and hand-leaving-the-picture cases all behave.
- The network log shows no request to Google with the release policy in place.
- The game is fully playable with keyboard or touch.
- The user has played a full round with the camera and finds it comfortable.
