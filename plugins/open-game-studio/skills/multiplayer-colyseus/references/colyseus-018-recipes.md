# Colyseus 0.18 Server & Client Copy-Ready Recipes

Use when: writing the shared schema, the authoritative room, or the client connection.

Verified against `colyseus@0.18.12`, `@colyseus/core@0.18.30`, `@colyseus/schema@5.0.53`, and `@colyseus/sdk@0.18.10`.

```bash
# Server packages (the room code imports @colyseus/core directly)
pnpm add colyseus @colyseus/core @colyseus/schema zod

# Browser/TS client package (note: replaces legacy colyseus.js)
pnpm add @colyseus/sdk
```

## Shared Schema (`shared/ArenaState.ts`)

```ts
import { schema, t, type SchemaType } from "@colyseus/schema";

export const PlayerState = schema({
  x: t.number(),
  z: t.number(),
  hp: t.number(),
  score: t.number(),
  lastSeq: t.number(),
});
export type PlayerState = SchemaType<typeof PlayerState>;

export const ArenaState = schema({
  tick: t.number(),
  players: t.map(PlayerState),
});
export type ArenaState = SchemaType<typeof ArenaState>;
```

## Authoritative Room with Input Validation (`server/ArenaRoom.ts`)

```ts
import { Room, type Client, validate, type Messages } from "@colyseus/core";
import { z } from "zod";
import { ArenaState, PlayerState } from "../shared/ArenaState";

const MoveInput = z.object({
  seq: z.number().int().nonnegative(),
  dx: z.number().finite().min(-1).max(1),
  dz: z.number().finite().min(-1).max(1),
});

export class ArenaRoom extends Room<{ state: ArenaState }> {
  maxClients = 8;
  maxMessagesPerSecond = 60;
  private inputs = new Map<string, { seq: number; dx: number; dz: number }>();

  messages: Messages<ArenaRoom> = {
    input: validate(MoveInput, (client: Client, data) => {
      const len = Math.hypot(data.dx, data.dz);
      const scale = len > 1 ? 1 / len : 1;
      this.inputs.set(client.sessionId, { seq: data.seq, dx: data.dx * scale, dz: data.dz * scale });
    }),
  };

  onCreate() {
    this.state = new ArenaState();
    this.setSimulationInterval((deltaMs) => {
      const dt = Math.min(deltaMs / 1000, 0.1);
      const speed = 6;
      this.state.tick += 1;
      for (const [id, player] of this.state.players.entries()) {
        const inp = this.inputs.get(id);
        if (!inp) continue;
        player.x = Math.max(-15, Math.min(15, player.x + inp.dx * speed * dt));
        player.z = Math.max(-15, Math.min(15, player.z + inp.dz * speed * dt));
        player.lastSeq = inp.seq;
      }
    }, 1000 / 20);
  }

  onJoin(client: Client) {
    const p = new PlayerState();
    p.x = 0;
    p.z = 0;
    p.hp = 100;
    p.score = 0;
    p.lastSeq = 0;
    this.state.players.set(client.sessionId, p);
  }

  async onLeave(client: Client, code?: number) {
    this.inputs.delete(client.sessionId);
    try {
      // Allow brief reconnection on unexpected drops
      if (code !== 4000) {
        await this.allowReconnection(client, 15);
        return;
      }
    } catch {
      // Reconnection window expired
    }
    this.state.players.delete(client.sessionId);
  }
}
```

## Client Connection (`client/net.ts`)

```ts
import { Client } from "@colyseus/sdk";
import type { ArenaState } from "../shared/ArenaState";

export async function connectArena(endpoint = "ws://127.0.0.1:2567") {
  const client = new Client(endpoint);
  const room = await client.joinOrCreate<ArenaState>("arena");
  return room;
}
```

## Security Overrides (When Using `@colyseus/auth` or `@colyseus/monitor`)

Set the `uuid` and `semver` overrides, and apply the rest of the hardening, as described in [security-hardening.md](security-hardening.md).
