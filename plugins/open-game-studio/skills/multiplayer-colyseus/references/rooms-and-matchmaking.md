# Rooms, Lobby, Matchmaking and State Sync

Use when: setting up the server entry, a lobby or co-op room, matchmaking, or deciding what to replicate.

## Server entry (`server/index.ts`)

```ts
import { defineServer, defineRoom, LobbyRoom } from "colyseus";
import { ArenaRoom } from "./ArenaRoom";

const server = defineServer({
  rooms: {
    lobby: defineRoom(LobbyRoom),
    arena: defineRoom(ArenaRoom).filterBy(["mode"]).enableRealtimeListing(),
  },
});
await server.listen(Number(process.env.PORT ?? 2567), "127.0.0.1");
```

Keep the loopback host until the security hardening reference is applied.

## Matchmaking from the client

| Want | Call |
| --- | --- |
| Quick match | `client.joinOrCreate("arena", { mode: "duel" })` |
| Private game | `client.create("arena", options)`, then share `room.roomId` |
| Join a friend | `client.joinById(roomId)` |
| Server browser | Join `lobby`, which lists rooms that call `enableRealtimeListing()` |

## Room rules

- The server is authoritative. It validates every message with `validate(z.object(...), handler)` and steps the simulation inside `this.setSimulationInterval((dt) => ..., 1000 / 20)`.
- Define compact state with `schema({ ... })` from `@colyseus/schema` v5 and `t.number()`, `t.string()`, `t.map(...)`, `t.array(...)`. Replicate only gameplay-relevant state; keep transient VFX and particles client-local.
- Set `this.maxClients`, validate join options in `onAuth()`, and call `await this.allowReconnection(client, 15)` in `onLeave()` for non-consented disconnects, so brief Wi-Fi drops do not destroy matches.
- Turn-based games use the same rooms; apply each validated move in the message handler instead of a simulation tick.
