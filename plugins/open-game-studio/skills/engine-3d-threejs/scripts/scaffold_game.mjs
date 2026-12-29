#!/usr/bin/env node
/**
 * Scaffolds a clean, security-hardened Vite 8.4+ / TypeScript / Three.js 0.188+
 * browser game starter from assets/threejs-vite-starter.
 *
 * --greybox        Overlay a structural reference harness (seeded rules with no three import, bots, one settings file).
 *                  Replace src/game/sim.ts with the user's own quick-win core loop — never ship the fixture rules as a game concept.
 * --three <x.y>    Pin three and @types/three to one release line when a chosen library needs an older three
 *                  (for example 0.187 for postprocessing, 0.185 for procedural-terrains).
 */

import { cpSync, existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const SKILL_DIR = path.resolve(__dirname, "..");
const TEMPLATE_DIR = path.join(SKILL_DIR, "assets", "threejs-vite-starter");
const GREYBOX_DIR = path.join(SKILL_DIR, "assets", "greybox-overlay");

function usage() {
  console.error("Usage: node scaffold_game.mjs <target-dir> [--greybox] [--three <0.minor>] [--force]");
  process.exit(2);
}

const args = process.argv.slice(2);
let targetArg = null;
let force = false;
let greybox = false;
let threeLine = null;
for (let i = 0; i < args.length; i++) {
  const arg = args[i];
  if (arg === "--force") force = true;
  else if (arg === "--greybox") greybox = true;
  else if (arg === "--three") {
    threeLine = /^0\.(\d{3})(?:\.\d+)?$/.exec(args[++i] ?? "")?.[1] ?? null;
    if (!threeLine) usage();
  }
  else if (arg === "-h" || arg === "--help") usage();
  else if (!targetArg) targetArg = arg;
  else usage();
}

if (!targetArg) usage();

const target = path.resolve(targetArg);
if (!existsSync(TEMPLATE_DIR)) {
  console.error(`Template missing: ${TEMPLATE_DIR}`);
  process.exit(1);
}

if (existsSync(target) && readdirSync(target).length > 0 && !force) {
  console.error(`Target directory is not empty: ${target} (pass --force to overwrite matching files)`);
  process.exit(1);
}

mkdirSync(target, { recursive: true });
cpSync(TEMPLATE_DIR, target, { recursive: true, force: true });
if (greybox) cpSync(GREYBOX_DIR, target, { recursive: true, force: true });

const safePkgName =
  path
    .basename(target)
    .toLowerCase()
    .replace(/[^a-z0-9._-]+/g, "-")
    .replace(/^-+|-+$/g, "") || "threejs-game";

const pkgPath = path.join(target, "package.json");
const pkg = JSON.parse(readFileSync(pkgPath, "utf8"));
pkg.name = safePkgName;
if (threeLine) {
  pkg.dependencies.three = `~0.${threeLine}.0`;
  pkg.devDependencies["@types/three"] = `~0.${threeLine}.0`;
}
writeFileSync(pkgPath, JSON.stringify(pkg, null, 2) + "\n", "utf8");

console.log(`Scaffolded Three.js starter in ${target}`);
if (greybox) {
  const bots = path.resolve(SKILL_DIR, "..", "greybox-and-feel", "scripts", "run_bots.mjs");
  console.log(`Balance check: node ${bots} ${path.join(target, "src", "game", "sim.ts")}`);
}
console.log(`Next:\n  cd ${target}\n  pnpm install\n  pnpm run dev`);
