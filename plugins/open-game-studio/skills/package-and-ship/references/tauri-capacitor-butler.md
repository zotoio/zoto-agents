# Tauri 2 and Capacitor 9 Packaging

Use when: packaging a web game for desktop (PC, Mac, Linux) with Tauri 2, or for iOS and Android with Capacitor 9.

itch.io uploads with `butler` are in `release-and-butler.md`. Before packaging, run the shipping security scan in `shipping-security.md`.

## Tauri 2 setup

```bash
pnpm add @tauri-apps/api
pnpm add -D @tauri-apps/cli
pnpm exec tauri init
```

## Tauri 2 security checklist (mandatory)

- **Require `tauri >= 2.11.1` / `@tauri-apps/cli >= 2.13.x`** (fixes `CVE-2026-42184` origin confusion allowing remote pages to call local-only IPC commands).
- **Replace `"csp": null` with an explicit strict CSP** in `src-tauri/tauri.conf.json` (Tauri's default template leaves `"csp": null`). Include `'wasm-unsafe-eval'` only if bundling Rapier/Jolt WASM.
- **Least-privilege capabilities:** grant only the Tauri v2 capability permissions the game uses in `src-tauri/capabilities/default.json` (never broad filesystem wildcards).
- **Never prefix updater private keys with `VITE_`** (`CVE-2023-46115` class leak into client bundles).

## Tauri 2 hardened `src-tauri/tauri.conf.json`

```json
{
  "$schema": "https://schema.tauri.app/config/2",
  "productName": "My Game",
  "version": "1.0.0",
  "identifier": "com.example.mygame",
  "build": {
    "beforeDevCommand": "pnpm run dev",
    "devUrl": "http://127.0.0.1:5188",
    "beforeBuildCommand": "pnpm run build",
    "frontendDist": "../dist"
  },
  "app": {
    "windows": [
      {
        "title": "My Game",
        "width": 1280,
        "height": 720,
        "resizable": true
      }
    ],
    "security": {
      "csp": "default-src 'self'; script-src 'self' 'wasm-unsafe-eval'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; media-src 'self' blob:; connect-src 'self' wss://your-game-server.example;"
    }
  },
  "bundle": {
    "active": true,
    "targets": "all"
  }
}
```

Remove `'wasm-unsafe-eval'` if the game does not use WASM (e.g. pure Three.js or Phaser 4 without Rapier/Jolt), and omit `wss://...` if the game is offline single-player.

## Capacitor 9 setup

Current line is v9.2+.

```bash
pnpm add @capacitor/core @capacitor/ios @capacitor/android
pnpm add -D @capacitor/cli
pnpm exec cap init "My Game" "com.example.mygame" --web-dir dist
pnpm run build
pnpm exec cap add ios && pnpm exec cap add android
pnpm exec cap sync
```

## Capacitor security checklist (mandatory)

- **Require `@capacitor/android` and `@capacitor/ios >= 8.5.1` (or `9.2.1+`)**, which fixes **CRITICAL `CVE-2026-103922`** (remote content loaded at the app origin via internal proxy routes).
- **Strip `server.url` in production builds.** Only use `server.url` temporarily for local LAN live-reload; shipping with it hands full native bridge origin access to that host.
- **Mobile gameplay readiness:** include `viewport-fit=cover`, CSS `env(safe-area-inset-*)` HUD padding, `touch-action: none` and multi-touch controls.

## Capacitor 9 hardened `capacitor.config.ts`

```ts
import type { CapacitorConfig } from "@capacitor/cli";

const config: CapacitorConfig = {
  appId: "com.example.mygame",
  appName: "My Game",
  webDir: "dist",
  // Do NOT set server.url in committed production config!
  android: {
    allowMixedContent: false,
  },
  ios: {
    contentInset: "automatic",
    allowsLinkPreview: false,
  },
};

export default config;
```
