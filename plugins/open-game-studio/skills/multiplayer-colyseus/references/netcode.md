# Client Prediction, Interpolation and Reconnection

Use when: remote players jitter, the local player feels laggy, or brief network drops end matches.

## Rules

- Clients send input intents (`{ seq, dx, dy, action }`), never final coordinates, health, or score. The shared recipe uses `dx` and `dz` on the ground plane.
- Interpolate remote entities between server snapshots (100 ms buffer).
- Predict the local player and reconcile smoothly against acknowledged `seq` numbers. The server copies the last applied `seq` into the player state (`lastSeq` in the recipes).
- Keep transient VFX and particles client-local.

## Client module (`client/smoothing.ts`)

```ts
import type { Room } from "@colyseus/sdk";
import type { ArenaState } from "../shared/ArenaState";

const DELAY_MS = 100;
type Sample = { at: number; x: number; z: number };

export function interpolator(room: Room<any, ArenaState>) {
  const history = new Map<string, Sample[]>();
  room.onStateChange((state) => {
    const at = performance.now();
    state.players.forEach((player, id) => {
      const samples = history.get(id) ?? [];
      samples.push({ at, x: player.x, z: player.z });
      if (samples.length > 20) samples.shift();
      history.set(id, samples);
    });
    for (const id of history.keys()) if (!state.players.has(id)) history.delete(id);
  });

  return (id: string, now = performance.now()): Sample | undefined => {
    const samples = history.get(id);
    if (!samples) return undefined;
    const when = now - DELAY_MS;
    const next = samples.findIndex((sample) => sample.at >= when);
    if (next === -1) return samples[samples.length - 1];
    if (next === 0) return samples[0];
    const a = samples[next - 1]!;
    const b = samples[next]!;
    const k = (when - a.at) / (b.at - a.at);
    return { at: when, x: a.x + (b.x - a.x) * k, z: a.z + (b.z - a.z) * k };
  };
}

export function predictor(speed = 6, bound = 15) {
  const position = { x: 0, z: 0 };
  let seq = 0;
  let pending: { seq: number; x: number; z: number }[] = [];
  const clamp = (value: number) => Math.max(-bound, Math.min(bound, value));

  return {
    position,
    step(dx: number, dz: number, dt: number) {
      const scale = 1 / Math.max(1, Math.hypot(dx, dz));
      position.x = clamp(position.x + dx * scale * speed * dt);
      position.z = clamp(position.z + dz * scale * speed * dt);
      pending.push({ seq: ++seq, x: position.x, z: position.z });
      return seq;
    },
    reconcile(server: { x: number; z: number; lastSeq: number }) {
      const acked = pending.find((entry) => entry.seq === server.lastSeq);
      if (!acked) return;
      pending = pending.filter((entry) => entry.seq > server.lastSeq);
      const ex = server.x - acked.x;
      const ez = server.z - acked.z;
      const blend = Math.hypot(ex, ez) > 2 ? 1 : 0.2;
      for (const point of [position, ...pending]) {
        point.x += ex * blend;
        point.z += ez * blend;
      }
    },
  };
}
```

Use the same `speed` and bounds as the server. Call `step` at the server's tick rate (20 Hz), idle ticks included, and send its `seq` with the input:

```ts
const seq = local.step(dx, dz, 1 / 20);
room.send("input", { seq, dx, dz });
```

Call `local.reconcile(state.players.get(room.sessionId)!)` from `room.onStateChange`.

## Reconnection

- Server: `await this.allowReconnection(client, 15)` in `onLeave()` for non-consented disconnects, as in the recipes.
- Client: `@colyseus/sdk` retries on its own; show a banner from `room.onDrop(...)` and clear it in `room.onReconnect(...)`.
- Automatic retry only starts once the room has been joined for `room.reconnection.minUptime` milliseconds.
- After a page reload, call `client.reconnect(token)` with the saved `room.reconnectionToken`.
