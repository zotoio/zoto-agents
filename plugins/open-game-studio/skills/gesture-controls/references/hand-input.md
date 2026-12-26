# Hand Input Module

Tested in Chromium with `@mediapipe/tasks-vision@1.5.0` and a recorded hand. `src/hands.ts`:

```ts
import { FilesetResolver, HandLandmarker, type NormalizedLandmark } from "@mediapipe/tasks-vision";

export interface HandInput {
  /** -1 (left) to 1 (right) as the player sees it; 0 when no hand is visible. */
  steer: number;
  pinch: boolean;
  visible: boolean;
}

const distance = (a: NormalizedLandmark, b: NormalizedLandmark) => Math.hypot(a.x - b.x, a.y - b.y);

/** Call from a click handler, after telling the player what the camera is for. Throws if they refuse. */
export async function startHands(video: HTMLVideoElement) {
  const stream = await navigator.mediaDevices.getUserMedia({ video: { width: 640, height: 480, facingMode: "user" } });
  const stopCamera = () => stream.getTracks().forEach((track) => track.stop());
  let landmarker: HandLandmarker;
  try {
    video.srcObject = stream;
    video.muted = true;
    video.playsInline = true;
    await video.play();
    const base = new URL("mediapipe/", document.baseURI).href;
    landmarker = await HandLandmarker.createFromOptions(await FilesetResolver.forVisionTasks(`${base}wasm`), {
      baseOptions: { modelAssetPath: `${base}hand_landmarker.task`, delegate: "GPU" },
      runningMode: "VIDEO",
      numHands: 1,
    });
  } catch (error) {
    stopCamera();
    throw error;
  }

  const input: HandInput = { steer: 0, pinch: false, visible: false };
  let lastFrame = -1;
  return {
    /** Read once per rendered frame. Detection only runs when the camera has a new picture. */
    read(nowMs: number): HandInput {
      if (video.currentTime === lastFrame) return input;
      lastFrame = video.currentTime;
      const hand = landmarker.detectForVideo(video, nowMs).landmarks[0];
      input.visible = Boolean(hand);
      if (!hand) {
        input.steer = 0;
        input.pinch = false;
        return input;
      }
      const palm = hand[9]!;
      const raw = Math.max(-1, Math.min(1, (0.5 - palm.x) * 3));
      const target = Math.abs(raw) < 0.12 ? 0 : raw;
      input.steer += (target - input.steer) * 0.4;
      // Compared with hand size, so it works at any distance from the camera. Two limits stop flicker.
      const gap = distance(hand[4]!, hand[8]!) / Math.max(0.01, distance(hand[0]!, hand[9]!));
      input.pinch = input.pinch ? gap < 0.45 : gap < 0.3;
      return input;
    },
    stop() {
      stopCamera();
      landmarker.close();
    },
  };
}
```

Use it from a button, and fall back to the keyboard:

```ts
import { startHands } from "./hands";

export async function enableHands(video: HTMLVideoElement, message: HTMLElement) {
  try {
    return await startHands(video);
  } catch (error) {
    message.textContent =
      error instanceof DOMException && error.name === "NotAllowedError"
        ? "Camera blocked. The arrow keys still work."
        : "No camera found. The arrow keys still work.";
    return null;
  }
}
```

- `read(now)` returns the same object each time. Copy the values into the game's input once per rendered frame, not per simulation step.
- For replays and bots, record `steer` and `pinch`, never the camera picture.
- Landmark numbers: 0 wrist, 4 thumb tip, 8 index tip, 9 middle of the palm.
- For faces and bodies, swap `HandLandmarker` for `FaceLandmarker` or `PoseLandmarker` and download the matching model file.

A policy that blocks usage reports. Send it as a header, or put it in `index.html` as `<meta http-equiv="Content-Security-Policy" content="...">`:

```text
default-src 'self'; script-src 'self' 'wasm-unsafe-eval'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; media-src 'self' blob:; worker-src 'self' blob:; connect-src 'self'
```

`style-src 'unsafe-inline'` is only needed when code sets styles from strings. Vite's dev server needs `ws://127.0.0.1:*` in `connect-src`; leave that out of the release build.
