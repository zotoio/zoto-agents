#!/usr/bin/env node
/**
 * Generates a seeded tile level that is guaranteed to connect start and exit.
 *
 * Usage: node generate_level.mjs <tileset.json> [--width 16] [--height 12] [--seed 1] [--min-reach 0.8]
 *                                [--attempts 200] [--out level.json] [--preview]
 */
import { readFileSync, writeFileSync } from "node:fs";
import { expandTiles, generateLevel } from "../assets/tile-solver.mjs";

const NUMBERS = { "--width": "width", "--height": "height", "--seed": "seed", "--min-reach": "minReach", "--attempts": "attempts" };
const BOX = " ╵╶└╷│┌├╴┘─┴┐┤┬┼";

function fail(message) {
  console.error(`generate_level.mjs error: ${message}`);
  process.exit(2);
}

const options = { width: 16, height: 12 };
let file = null;
let out = null;
let preview = false;
const argv = process.argv.slice(2);
if (argv.includes("--help") || argv.includes("-h")) {
  console.log(`Usage: node generate_level.mjs <tileset.json> [options]

Options:
  --width N        columns, 2-256 (default 16)
  --height N       rows, 2-256 (default 12)
  --seed N         same seed gives the same level (default 1)
  --min-reach F    share of walkable cells that must be connected (default 0.8)
  --attempts N     tries before giving up (default 200)
  --out FILE       write the level as JSON
  --preview        print an ASCII map with S (start) and E (exit)
  -h, --help       show this help

Exit codes: 0 playable level, 1 no playable level or unreadable tileset, 2 bad usage.`);
  process.exit(0);
}
for (let i = 0; i < argv.length; i++) {
  const k = argv[i];
  if (k in NUMBERS) {
    const value = Number(argv[++i]);
    if (!Number.isFinite(value)) fail(`${k} needs a number`);
    options[NUMBERS[k]] = value;
  } else if (k === "--out") out = argv[++i] ?? fail("--out needs a path");
  else if (k === "--preview") preview = true;
  else if (k.startsWith("-")) fail(`unknown option ${k}`);
  else if (!file) file = k;
  else fail(`unexpected argument ${k}`);
}
if (!file) fail("missing tileset.json");

try {
  const tileset = JSON.parse(readFileSync(file, "utf8"));
  const level = generateLevel(tileset, options);
  if (preview) {
    const sockets = new Map(expandTiles(tileset).map((t) => [`${t.name}/${t.turn}`, t.sockets]));
    for (let y = 0; y < level.height; y++) {
      let line = "";
      for (let x = 0; x < level.width; x++) {
        const cell = level.cells[y * level.width + x];
        const bits = sockets.get(`${cell.name}/${cell.turn}`).reduce((sum, s, d) => sum + (tileset.open.includes(s) ? 1 << d : 0), 0);
        const here = (p) => p.x === x && p.y === y;
        line += here(level.start) ? "S" : here(level.exit) ? "E" : BOX[bits];
      }
      console.log(line);
    }
    console.log(`seed ${level.seed}, ${level.attempts} attempt(s), walk ${level.walkLength}, reach ${level.reach}`);
  }
  if (out) writeFileSync(out, JSON.stringify(level, null, 2) + "\n");
  else if (!preview) console.log(JSON.stringify(level, null, 2));
} catch (err) {
  console.error(`generate_level.mjs error: ${err.message}`);
  process.exit(1);
}
