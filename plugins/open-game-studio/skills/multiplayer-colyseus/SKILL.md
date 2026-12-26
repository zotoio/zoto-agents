---
name: multiplayer-colyseus
description: Add authoritative real-time or turn-based online multiplayer to browser and native games using Colyseus 0.18 (colyseus, @colyseus/sdk, @colyseus/schema v5). Covers functional schema() state sync, server-authoritative fixed-tick rooms, Zod message validation, client prediction and interpolation, allowReconnection, and critical Colyseus security hardening (fail-closed JWT_SECRET checks, locking down /colyseus monitor and playground, tunnel exposure rules, and transitive overrides). Use for any online multiplayer game or co-op lobby.
license: MIT
metadata:
  plugin: open-game-studio
  version: "1.1.0"
  repos: colyseus/colyseus, Donchitos/Claude-Code-Game-Studios
---

# Online Multiplayer: Colyseus 0.18

Use **Colyseus** (`colyseus@^0.18.12`, `@colyseus/schema@^5.0.53`, `@colyseus/sdk@^0.18.10`, MIT) for authoritative Node.js multiplayer rooms with binary delta state synchronization.

```bash
# Server packages
pnpm add colyseus @colyseus/schema zod

# Browser/TS client package (note: replaces legacy colyseus.js)
pnpm add @colyseus/sdk
```

## 1. Colyseus 0.18 Architecture Rules

1. **Authoritative server always:** Clients send **input intents** (`{ seq, dx, dy, action }`), never final coordinates, health, or score. The server validates every message with `validate(z.object(...), handler)` and steps simulation inside `this.setSimulationInterval((dt) => ..., 1000 / 20)`.
2. **State sync via `@colyseus/schema` v5:** Define compact state with `schema({ ... })` + `t.number()`, `t.string()`, `t.map(...)`, `t.array(...)`. Only replicate gameplay-relevant state; keep transient VFX/particles client-local.
3. **Graceful reconnects:** Set `this.maxClients`, validate join options in `onAuth()`, and call `await this.allowReconnection(client, 15)` in `onLeave()` for non-consented disconnects so brief Wi-Fi drops do not destroy matches.
4. **Client smoothing:** Interpolate remote entities between server snapshots (100 ms buffer) and reconcile the local player smoothly against acknowledged `seq` numbers.

## 2. Critical Security Hardening (From Audit of `colyseus@0.18.12`)

Apply ALL five rules before exposing a Colyseus server beyond `127.0.0.1`:

1. **Fail-closed `JWT_SECRET` check (CRITICAL):** In `@colyseus/auth`, when `JWT_SECRET` / `JWT.settings.secret` is unset, the default `onAuth` logs a warning and **returns `true`**, silently accepting any client token! Always assert `process.env.JWT_SECRET` is non-empty and >= 32 bytes at process boot before starting the server (or implement explicit custom `onAuth` verification).
2. **Never expose `@colyseus/monitor` or `@colyseus/playground` unauthenticated in production:**
   - Gate `@colyseus/monitor` behind strong auth middleware or bind it to an internal admin network only.
   - Mount `@colyseus/playground` only when `process.env.NODE_ENV !== "production"`.
3. **Validate & rate-limit every client message:** Use `validate(z.object(...), ...)` on every message handler, clamp vector magnitudes (`Math.hypot(dx, dy) <= 1`), enforce per-client message rate limits, and configure WebSocket `maxPayload` limits.
4. **Pin transitive security overrides when using `@colyseus/auth` / `@colyseus/monitor`:** Our consumer audit found 3 transitive advisories pulled in via `@colyseus/auth` (`uuid@8.3.2` High `GHSA-w5hq-g745-h8pq`, `elliptic@6.6.1` Moderate `GHSA-848j-6mx2-7j84`) and `@pm2/io` (`semver@7.5.4` Moderate `GHSA-rfgr-cjwv-66j6`). Add `pnpm.overrides` in your server `package.json` (`"uuid": ">=11.1.1"`, `"semver": ">=7.8.6"`) and omit `@colyseus/auth` if you use your own lightweight JWT/session verification.
5. **`@colyseus/tunnel` is public:** Starting a tunnel (`colyseus-tunnel`) exposes your local game server publicly at `https://<name>.play.colyseus.dev` — stop it immediately after playtesting and never put secrets in `public/`.

Read `references/colyseus-018-recipes.md` for copy-ready Colyseus 0.18 schema, authoritative room, and `@colyseus/sdk` client code.
