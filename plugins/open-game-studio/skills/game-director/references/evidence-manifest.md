# Evidence Manifest Contract

Declare the viewport and gameplay states required for a verification pass in `artifacts/evidence.json` before running `package-and-ship/scripts/inspect_canvas.mjs` and `game-director/scripts/check_evidence.py`.

## Schema

```json
{
  "runId": "20261223-pass-1",
  "seed": 42,
  "captures": [
    {
      "id": "desktop-title",
      "mobile": false,
      "state": "title",
      "screenshot": "artifacts/captures/desktop-title.png",
      "report": "artifacts/captures/desktop-title.json"
    },
    {
      "id": "desktop-active",
      "mobile": false,
      "state": "active",
      "screenshot": "artifacts/captures/desktop-active.png",
      "report": "artifacts/captures/desktop-active.json"
    },
    {
      "id": "mobile-active",
      "mobile": true,
      "state": "active",
      "screenshot": "artifacts/captures/mobile-active.png",
      "report": "artifacts/captures/mobile-active.json"
    }
  ]
}
```

## Optional Game Test Hook Contract

Expose a gated `window.__GAME_TEST_HOOKS__` (disabled or omitted in production releases unless `?qa=1` is explicitly allowed in preview builds) so headless QA can jump deterministically to states without fragile timing sleeps:

```ts
export interface GameTestHooks {
  setSeed?(seed: number): void;
  setState?(state: string): Promise<void> | void;
  step?(frames?: number): void;
  getDiagnostics?(): {
    state: string;
    score?: number;
    drawCalls?: number;
    triangles?: number;
    fps?: number;
    entities?: number;
  };
}
```

## Rules

- Use a fresh `runId` per verification pass so stale screenshots from an earlier revision cannot satisfy the current manifest.
- Never remove a failing capture slot from the manifest just to make the checker exit `0`.
- Remember: `check_evidence.py` verifies artifact existence, run-ID freshness, and non-blank/error-free reports — it does not replace actually looking at the screenshots and playing the loop.
