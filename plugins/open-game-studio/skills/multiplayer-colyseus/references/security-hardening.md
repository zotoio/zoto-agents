# Colyseus Security Hardening

Use when: exposing a server beyond `127.0.0.1`, adding sign-in, enabling the monitor or playground, or opening a tunnel.

From an audit of `colyseus@0.18.12`. Apply every rule. Shared credential, spend and loopback rules: [security-and-cost.md](../../game-director/references/security-and-cost.md).

## 1. Fail closed on `JWT_SECRET` (CRITICAL)

In `@colyseus/auth`, when `JWT_SECRET` / `JWT.settings.secret` is unset, the default `onAuth` logs a warning and **returns `true`**, silently accepting any client token. Always assert that `process.env.JWT_SECRET` is non-empty and at least 32 bytes at process boot, before the server starts (or implement explicit custom `onAuth` verification).

The default `onAuth` also lets in a client that sends **no token**, even when the secret is set. A room that needs sign-in must override `static onAuth` and reject a missing token.

## 2. Lock down monitor and playground

Never expose `@colyseus/monitor` or `@colyseus/playground` unauthenticated in production.

- Gate the monitor (`/colyseus`) behind strong auth middleware, or bind it to an internal admin network only.
- Mount the playground only when `process.env.NODE_ENV !== "production"`.

## Hardened server entry

```ts
import { timingSafeEqual, createHash } from "node:crypto";
import { defineServer, defineRoom, monitor, playground, JWT, Room } from "colyseus";

const secret = process.env.JWT_SECRET ?? "";
if (Buffer.byteLength(secret) < 32) throw new Error("JWT_SECRET must be set and at least 32 bytes");

class MemberRoom extends Room {
  static async onAuth(token: string) {
    if (!token) return false;
    return await JWT.verify(token);
  }
}

const digest = (value: string) => createHash("sha256").update(value).digest();

const server = defineServer({
  rooms: { member: defineRoom(MemberRoom) },
  express: (app) => {
    const password = process.env.ADMIN_PASSWORD;
    if (password) {
      const expected = digest(`Basic ${Buffer.from(`admin:${password}`).toString("base64")}`);
      app.use("/colyseus", (req, res, next) => {
        if (timingSafeEqual(digest(req.headers.authorization ?? ""), expected)) return next();
        res.set("WWW-Authenticate", "Basic").sendStatus(401);
      }, monitor());
    }
    if (process.env.NODE_ENV !== "production") app.use("/playground", playground());
  },
});
await server.listen(Number(process.env.PORT ?? 2567), "127.0.0.1");
```

Keep the `"127.0.0.1"` host until every rule here is applied. Terminate TLS in front of the server before using Basic auth over a network.

## 3. Validate and rate-limit every message

- Use `validate(z.object(...), ...)` on every message handler.
- Clamp vector magnitudes (`Math.hypot(dx, dy) <= 1`).
- Enforce per-client message rate limits (`maxMessagesPerSecond` on the room; the default is unlimited).
- Configure the WebSocket `maxPayload` limit (`new WebSocketTransport({ maxPayload: 4 * 1024 })`; the transport default is 4 KB).
- Validate join options in `onAuth()` and set `this.maxClients`.

## 4. Pin transitive security overrides

The consumer audit found 3 advisories pulled in via `@colyseus/auth` and `@colyseus/monitor`:

| Package | Severity | Advisory | Path |
| --- | --- | --- | --- |
| `uuid@8.3.2` | High | `GHSA-w5hq-g745-h8pq` | `@colyseus/auth` |
| `elliptic@6.6.1` | Moderate | `GHSA-848j-6mx2-7j84` | `@colyseus/auth`; no upstream patch |
| `semver@7.5.4` | Moderate | `GHSA-rfgr-cjwv-66j6` | `@pm2/io` |

Add the overrides to `pnpm-workspace.yaml` in the server project (the workspace root in a monorepo):

```yaml
overrides:
  uuid: ">=11.1.1"
  semver: ">=7.8.6"
```

pnpm 11 and later **ignores** `pnpm.overrides` in `package.json`. On pnpm 10, either place works. Confirm with `pnpm why uuid semver`.

## Or omit `@colyseus/auth`

With your own lightweight JWT or session verification, leave `@colyseus/auth` out. The `colyseus` bundle package depends on auth, monitor and playground, so depend on the parts instead:

```bash
pnpm add @colyseus/core @colyseus/ws-transport @colyseus/schema zod
```

Import `defineServer`, `defineRoom`, `Room` and `validate` from `@colyseus/core`, and pass `transport: new WebSocketTransport()`. Implement `static onAuth` yourself on every room that needs sign-in.

## 5. Tunnels are public

`@colyseus/tunnel` (`colyseus-tunnel`) exposes your local server at `https://<name>.play.colyseus.dev`. Stop it immediately after playtesting, and never put secrets in `public/`.

## Upstream example code

`packages/example` in `colyseus/colyseus` contains committed example OAuth and JWT secret literals. Never copy them into a real server.
