#!/usr/bin/env node
import { createHash } from "node:crypto";
import { cpSync, existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import path from "node:path";
import { parseArgs } from "node:util";

const MODEL_URL =
  "https://storage.googleapis.com/mediapipe-models/hand_landmarker/hand_landmarker/float16/1/hand_landmarker.task";
const MODEL_SHA256 = "fbc2a30080c3c557093b5ddfc334698132eb341044ccee322ccf8bcf3607cde1";

const USAGE = `Usage: node setup_mediapipe.mjs [--project <dir>] [--check]

Self-host MediaPipe hand tracking files under <project>/public/mediapipe:
copies wasm/ from the installed @mediapipe/tasks-vision package and downloads
hand_landmarker.task, keeping it only if its SHA-256 matches the pin.

Options:
  --project <dir>  Game project root (default: current directory)
  --check          Verify the files are present and match; change nothing
  -h, --help       Show this help

Exit codes: 0 ok, 1 check or download failed, 2 bad usage.`;

let options;
try {
  options = parseArgs({
    options: {
      project: { type: "string", default: "." },
      check: { type: "boolean", default: false },
      help: { type: "boolean", short: "h", default: false },
    },
  }).values;
} catch (error) {
  console.error(`${error.message}\n\n${USAGE}`);
  process.exit(2);
}
if (options.help) {
  console.log(USAGE);
  process.exit(0);
}

const project = path.resolve(options.project);
const wasmSource = path.join(project, "node_modules/@mediapipe/tasks-vision/wasm");
const outDir = path.join(project, "public/mediapipe");
const wasmTarget = path.join(outDir, "wasm");
const model = path.join(outDir, "hand_landmarker.task");
const sha256 = (data) => createHash("sha256").update(data).digest("hex");
const modelMatches = () => existsSync(model) && sha256(readFileSync(model)) === MODEL_SHA256;

function fail(message) {
  console.error(`FAIL  ${message}`);
  process.exit(1);
}

if (options.check) {
  if (!existsSync(wasmTarget)) fail(`missing ${wasmTarget}`);
  if (!modelMatches()) fail(`missing or wrong SHA-256: ${model}`);
  console.log(`OK    ${outDir}`);
  process.exit(0);
}

if (!existsSync(wasmSource)) fail(`${wasmSource} not found. Run: pnpm add @mediapipe/tasks-vision`);
mkdirSync(outDir, { recursive: true });
cpSync(wasmSource, wasmTarget, { recursive: true });
console.log(`OK    copied wasm to ${wasmTarget}`);

if (modelMatches()) {
  console.log(`OK    model already present: ${model}`);
  process.exit(0);
}
try {
  const response = await fetch(MODEL_URL);
  if (!response.ok) fail(`download returned HTTP ${response.status}`);
  const data = Buffer.from(await response.arrayBuffer());
  const got = sha256(data);
  if (got !== MODEL_SHA256) fail(`SHA-256 mismatch: expected ${MODEL_SHA256}, got ${got}`);
  writeFileSync(`${model}.part`, data);
  renameSync(`${model}.part`, model);
  console.log(`OK    downloaded ${model} (${data.length} bytes, SHA-256 verified)`);
} catch (error) {
  fail(`download failed: ${error.message}`);
}
