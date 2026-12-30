# Control Feel and Testing

Use when: choosing gesture actions, fixing jittery control, or testing camera input.

## Choose forgiving actions

- Gestures are slower and noisier than keys. Pick steering, rough aiming, open and close, or holding a pose. Avoid precise jumps and fast combos.
- Keep keyboard or touch working. Players may have no camera, refuse access, or be unable to hold a hand up.
- An arm held up tires in about a minute. Keep rounds short.

## Make it feel steady

- **Smooth** the position, but keep the delay under 0.1 s.
- **Dead zone** in the middle, about 12% of the range, so a resting hand means straight ahead.
- **Two limits for on and off.** Pinch starts below 0.3 and ends above 0.45, so it does not flicker.
- **Measure against hand size,** not pixels, so it works near and far.
- **Mirror** left and right. Players expect a mirror.
- **Hand lost:** return to neutral at once, and pause if it stays lost for more than a second.
- **Show what the camera sees** as a small outline, so players can correct their position.

## Test

Check four cases: allowed, refused, no camera, and hand leaving the picture. Chromium can use a recorded hand instead of a camera with `--use-fake-device-for-media-stream --use-file-for-fake-video-capture=hand.y4m`. Automated tests cannot judge comfort, so ask the user to play a full round.
