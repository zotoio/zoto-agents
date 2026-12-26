#!/usr/bin/env node
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";

const GAME_PACKAGES = [
  "three",
  "phaser",
  "@dgreenheck/ez-tree",
  "@dimforge/rapier3d-compat",
  "@dimforge/rapier3d",
  "@dimforge/rapier2d-compat",
  "@dimforge/rapier2d",
  "jolt-physics",
  "three.quarks",
  "@pixiv/three-vrm",
  "postprocessing",
  "weedsjs",
  "procedural-terrains",
  "@takram/three-atmosphere",
  "pixelfx",
  "@mediapipe/tasks-vision",
  "yuka",
  "tone",
  "jsfxr",
  "kokoro-js",
  "colyseus",
  "@colyseus/sdk",
  "@tauri-apps/api",
  "@tauri-apps/cli",
  "@capacitor/core",
  "@capacitor/ios",
  "@capacitor/android",
];

function readStdin() {
  return new Promise((resolve) => {
    let data = "";
    process.stdin.setEncoding("utf8");
    process.stdin.on("data", (chunk) => {
      data += chunk;
    });
    process.stdin.on("end", () => resolve(data));
    process.stdin.on("error", () => resolve(""));
  });
}

function safeReadJson(filePath) {
  try {
    return JSON.parse(readFileSync(filePath, "utf8"));
  } catch {
    return null;
  }
}

function detectWorkspace(cwd) {
  const engines = [];
  const libs = [];
  const artifacts = [];

  const pkgPath = path.join(cwd, "package.json");
  if (existsSync(pkgPath)) {
    const pkg = safeReadJson(pkgPath);
    if (pkg && typeof pkg === "object") {
      const deps = {
        ...(pkg.dependencies && typeof pkg.dependencies === "object" ? pkg.dependencies : {}),
        ...(pkg.devDependencies && typeof pkg.devDependencies === "object" ? pkg.devDependencies : {}),
      };
      for (const name of GAME_PACKAGES) {
        if (Object.prototype.hasOwnProperty.call(deps, name)) {
          libs.push(`${name}@${String(deps[name])}`);
        }
      }
      if ("three" in deps) engines.push("Three.js");
      if ("phaser" in deps) engines.push("Phaser");
      if ("colyseus" in deps || "@colyseus/sdk" in deps) engines.push("Colyseus");
    }
  }

  if (existsSync(path.join(cwd, "project.godot"))) engines.push("Godot 4");
  if (existsSync(path.join(cwd, "ProjectSettings", "ProjectVersion.txt"))) engines.push("Unity");

  const cargoPath = path.join(cwd, "Cargo.toml");
  if (existsSync(cargoPath)) {
    try {
      const cargo = readFileSync(cargoPath, "utf8");
      if (/\bbevy\b/.test(cargo)) engines.push("Bevy");
    } catch {
      // Ignore unreadable Cargo.toml
    }
  }

  if (existsSync(path.join(cwd, "src-tauri", "tauri.conf.json"))) engines.push("Tauri 2");
  if (
    existsSync(path.join(cwd, "capacitor.config.ts")) ||
    existsSync(path.join(cwd, "capacitor.config.json"))
  ) {
    engines.push("Capacitor");
  }

  for (const rel of [
    "design/game-brief.md",
    "artifacts/game-progress.md",
    "artifacts/evidence.json",
  ]) {
    if (existsSync(path.join(cwd, rel))) artifacts.push(rel);
  }

  return { engines, libs, artifacts };
}

async function main() {
  const raw = (await readStdin()).trim();
  if (!raw) return;

  let event;
  try {
    event = JSON.parse(raw);
  } catch {
    return;
  }

  if (!event || event.hook_event_name !== "SessionStart" || typeof event.cwd !== "string") {
    return;
  }

  const cwd = event.cwd;
  if (!path.isAbsolute(cwd) || !existsSync(cwd)) {
    return;
  }

  const { engines, libs, artifacts } = detectWorkspace(cwd);
  if (engines.length === 0 && libs.length === 0 && artifacts.length === 0) {
    return;
  }

  const lines = ["[Open Game Studio] Detected game workspace context (read-only):"];
  if (engines.length > 0) lines.push(`- Engines/targets: ${engines.join(", ")}`);
  if (libs.length > 0) lines.push(`- Game packages: ${libs.join(", ")}`);
  if (artifacts.length > 0) lines.push(`- Active artifacts: ${artifacts.join(", ")}`);
  lines.push(
    "- Start broad game tasks with skill `game-director`; keep dev servers on 127.0.0.1, secrets in env vars, and confirm before paid asset calls or live publishes."
  );

  process.stdout.write(JSON.stringify({ additional_context: lines.join("\n") }) + "\n");
}

main().catch(() => {
  process.exit(0);
});
