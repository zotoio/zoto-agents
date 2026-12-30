# Camera Consent and Blocking Usage Reports

Use when: asking for camera permission, or blocking the library's usage reporting to Google.

## What the library does

- **It reports usage metrics to Google** about once a minute (confirmed by watching its requests). The security review saw `@mediapipe/tasks-vision@1.5.0` call `odml.pa.googleapis.com/v1/log` after 60 seconds.
- Camera pictures are processed on the device.
- Google's notice makes you responsible for telling players and getting consent where the law requires it.

## Ask for the camera

- Only **after a button press**, with a sentence saying what it is for and that pictures stay on the device.
- Stop the camera when the player leaves the mode.
- Never record or upload camera pictures.

## Block the reports

Serve the game with a content security policy containing `connect-src 'self'`. In testing this stopped the request and hand tracking kept working. Add other addresses only if the game needs them.

Send the policy as a header, or put it in `index.html` as `<meta http-equiv="Content-Security-Policy" content="...">`:

```text
default-src 'self'; script-src 'self' 'wasm-unsafe-eval'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; media-src 'self' blob:; worker-src 'self' blob:; connect-src 'self'
```

`style-src 'unsafe-inline'` is only needed when code sets styles from strings. Vite's dev server needs `ws://127.0.0.1:*` in `connect-src`; leave that out of the release build.
