---
name: multiplayer-colyseus
description: "Add server-authoritative online multiplayer to a game with Colyseus 0.18. Use when the user asks for online multiplayer, a multiplayer game, co-op, a lobby, rooms, matchmaking, real-time sync, schema state sync, reconnection, client prediction, interpolation or a WebSocket game server, or mentions Colyseus. Covers real-time and turn-based games and the security hardening needed before going beyond localhost."
license: MIT
metadata:
  plugin: open-game-studio
  version: "1.6.1"
  repos: colyseus/colyseus, Donchitos/Claude-Code-Game-Studios
---

# Online Multiplayer With Colyseus 0.18

Use Colyseus (`colyseus@^0.18.12`, `@colyseus/schema@^5.0.53`, `@colyseus/sdk@^0.18.10`, MIT) for authoritative Node.js rooms with binary delta state sync. Done means players in separate browsers share one match that survives brief drops and cannot be cheated by editing the client.

```bash
pnpm add colyseus @colyseus/core @colyseus/schema zod   # server
pnpm add @colyseus/sdk                                  # client; replaces legacy colyseus.js
```

## Always-on rules

- **Server is authoritative.** Clients send input intents (`{ seq, dx, dy, action }`), never final coordinates, health or score. Validate and rate-limit every message.
- **Listen on `127.0.0.1`** until every rule in `references/security-hardening.md` is applied.
- **Fail closed on `JWT_SECRET`:** refuse to boot unless it is at least 32 bytes. The default `onAuth` accepts any token when it is unset, and accepts tokenless clients even when it is set.
- **Monitor (`/colyseus`) and playground are never public:** monitor behind strong auth or an admin network; playground only when `NODE_ENV !== "production"`.
- **Override `uuid >=11.1.1` and `semver >=7.8.6`** in `pnpm-workspace.yaml` when auth or monitor is installed.
- **Tunnels are public** (`https://<name>.play.colyseus.dev`): stop after playtesting; never put secrets in `public/`.

## Intent decision table

| Intent or trigger | What to do | Load reference / run script |
| --- | --- | --- |
| Online multiplayer or co-op from scratch | Shared schema, authoritative 20 Hz room, SDK client | `references/colyseus-018-recipes.md` |
| Lobby, rooms, matchmaking, turn-based, state sync | Define rooms, filter and list them, replicate gameplay state only | `references/rooms-and-matchmaking.md` |
| Lag, jitter, client prediction, interpolation | 100 ms interpolation buffer; reconcile by acknowledged `seq` | `references/netcode.md` |
| Reconnection after drops | `allowReconnection(client, 15)` on the server; drop and reconnect handlers on the client | `references/netcode.md` |
| Sign-in, deploy, monitor, playground, tunnel, dependency audit | Apply all the hardening before leaving loopback | `references/security-hardening.md` |

## Done when

- Two clients join the same room and see each other move smoothly.
- A dropped client gets the same player back within the reconnection window.
- Malformed and flooding messages are rejected.
- Before any non-loopback use, boot fails without `JWT_SECRET`, admin pages refuse strangers, and `pnpm audit` results are reported.
