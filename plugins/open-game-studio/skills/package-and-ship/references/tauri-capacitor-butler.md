# Tauri 2, Capacitor 9 & itch.io `butler` Production Configs

## Tauri 2 Hardened `src-tauri/tauri.conf.json` Snippet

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

Remove `'wasm-unsafe-eval'` if your game does not use WASM (e.g., pure Three.js or Phaser 4 without Rapier/Jolt), and omit `wss://...` if the game is offline single-player.

## Capacitor 9 Hardened `capacitor.config.ts`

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

## itch.io `butler` Channel Naming & Commands

Standard channel names so itch.io detects platforms automatically:
- Web playable: `user/game:html5` (directory containing `index.html` with `base: "./"`)
- Windows: `user/game:windows`
- macOS: `user/game:osx`
- Linux: `user/game:linux`

```bash
# 1. Validate directory (checks symlinks, permissions, reserved Windows names)
butler validate dist/

# 2. Dry-run preview (required before asking user approval)
butler push --dry-run --if-changed --userversion 1.0.0 dist/ user/game:html5

# 3. Live upload ONLY after explicit user approval (pre-tool hook requires ALLOW_LIVE_PUBLISH=1)
ALLOW_LIVE_PUBLISH=1 butler push --if-changed --userversion 1.0.0 dist/ user/game:html5

# 4. Check live channel status
butler status user/game
```
