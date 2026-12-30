# Head, Face and Body Control

Use when: the player steers with their head, face or body instead of a hand.

Start from the module in the hand input reference. Swap `HandLandmarker` for `FaceLandmarker` or `PoseLandmarker`, download the matching model file, and record its SHA-256 next to the file.

| Control | Class | Result field | Count option | Point to follow |
| --- | --- | --- | --- | --- |
| Head position | `FaceLandmarker` | `faceLandmarks[0]` | `numFaces: 1` | landmark 1 (nose tip) |
| Body lean or arms | `PoseLandmarker` | `landmarks[0]` | `numPoses: 1` | 0 nose, 11 and 12 shoulders, 15 and 16 wrists |

- Keep the same rules as for hands: mirror, dead zone, smoothing under 0.1 s, neutral when tracking is lost.
- Measure against body size (for example shoulder width or face width), not pixels.
- Consent, self-hosting, the content security policy and the keyboard fallback apply unchanged.
