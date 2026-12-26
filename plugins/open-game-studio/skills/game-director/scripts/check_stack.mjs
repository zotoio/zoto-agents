#!/usr/bin/env node
/**
 * Checks a set of libraries from references/library-catalog.json against each other and this machine.
 *
 * Usage: node check_stack.mjs <id> [<id> ...] [--commercial] [--renderer webgl|webgpu] [--json]
 *        node check_stack.mjs --list
 * STOP means the picks cannot work here. ASK means the user must agree before anything is downloaded or run.
 * Exit codes: 0 no STOP (there may still be an ASK), 1 at least one STOP, 2 bad usage.
 */
import { readFileSync, realpathSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { probeHardware } from "./probe_hardware.mjs";

const CATALOG = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "references", "library-catalog.json");
const APPROVALS = {
  "paid-api": "can spend money. Give the user a cost estimate and wait for a yes.",
  publish: "can publish work publicly. Get the user's approval first.",
  "model-license": "downloads model weights with their own terms. Ask the user to read and accept them.",
  "runs-code": "runs code inside a program on the user's machine. Ask before connecting, and save their work first.",
};

const minor = (version) => version.split(".").slice(1).reduce((n, part, i) => n + Number(part) / 1000 ** i, 0);

export function checkStack(picks, { hardware, commercial = false, renderer = null }) {
  const problems = [];
  const warnings = [];
  const approvals = [];

  for (const lib of picks) {
    const { gpu, minVramGb, lowVramGb, lowVramHow, os = [], tools = [] } = lib.hardware;
    if (gpu === "nvidia-required") {
      const vram = Math.max(0, ...hardware.nvidia.map((g) => g.vramGb));
      if (vram === 0) problems.push(`${lib.id} needs an NVIDIA GPU with ${lowVramGb ?? minVramGb} GB or more, and none was found.`);
      else if (vram < minVramGb && lowVramGb && vram >= lowVramGb) warnings.push(`${lib.id} needs ${minVramGb} GB of GPU memory; with ${vram} GB, set ${lowVramHow} (slower).`);
      else if (vram < minVramGb) problems.push(`${lib.id} needs ${minVramGb} GB of GPU memory; this machine has ${vram} GB.`);
    } else if (gpu === "recommended" && hardware.nvidia.length === 0 && !hardware.appleSilicon) {
      warnings.push(`${lib.id} is slow without a GPU, and none was found.`);
    }
    if (os.length > 0 && !os.includes(hardware.os)) problems.push(`${lib.id} is only documented for ${os.join(" and ")}; this is ${hardware.os}.`);
    for (const t of tools) {
      if (t === "webcam") warnings.push(`${lib.id} needs a webcam and the player's permission. Keep keyboard controls.`);
      else if (!hardware.tools[t]?.found) problems.push(`${lib.id} needs ${t}, which was not found. Ask before installing it.`);
    }
    if (lib.commercial.status === "check") {
      const note = `${lib.id}: ${lib.commercial.note}`;
      if (commercial) approvals.push(`${note} Show this to the user before using it in a commercial game.`);
      else warnings.push(`${note} Fine for a personal game only if its terms allow it.`);
    }
    for (const c of lib.confirm ?? []) approvals.push(`${lib.id} ${APPROVALS[c]}`);
    if (renderer === "webgpu" && lib.renderer === "webgl") problems.push(`${lib.id} only works with WebGLRenderer.`);
  }

  const pipelines = [...new Set(picks.map((l) => l.postPipeline).filter(Boolean))];
  if (pipelines.length > 1) problems.push(`Two post-processing pipelines (${pipelines.join(" and ")}) would apply tone mapping twice. Keep one.`);

  const counted = picks.filter((l) => l.kind !== "engine" && l.kind !== "workflow" && l.skill !== "package-and-ship");
  if (counted.length > 4) warnings.push(`${counted.length} libraries is a lot. Two to four is normal; say which one the game would miss least.`);

  const ranged = picks.filter((l) => l.three);
  let three = null;
  if (ranged.length > 0) {
    const low = ranged.reduce((a, b) => (minor(b.three.min) > minor(a.three.min) ? b : a));
    const capped = ranged.filter((l) => l.three.below);
    const high = capped.length ? capped.reduce((a, b) => (minor(b.three.below) < minor(a.three.below) ? b : a)) : null;
    three = { min: low.three.min, below: high?.three.below ?? null };
    if (high && minor(low.three.min) >= minor(high.three.below)) {
      problems.push(`${low.id} needs three ${low.three.min} or later, but ${high.id} needs a version below ${high.three.below}. Drop one.`);
      three.scaffold = null;
    } else {
      three.scaffold = high ? `0.${Number(high.three.below.split(".")[1]) - 1}` : "latest";
    }
  }
  return { ok: problems.length === 0, problems, approvals, warnings, three };
}

function usageError(message) {
  console.error(`check_stack.mjs error: ${message}`);
  console.error("Usage: node check_stack.mjs <id> [<id> ...] [--commercial] [--renderer webgl|webgpu] [--json] | --list");
  process.exit(2);
}

function main(argv) {
  const { libraries } = JSON.parse(readFileSync(CATALOG, "utf8"));
  const ids = [];
  const options = { commercial: false, renderer: null };
  let json = false;
  for (let i = 0; i < argv.length; i++) {
    const k = argv[i];
    if (k === "--list") {
      for (const { id, use, license, hardware: h } of libraries) {
        const needs = [
          h.minVramGb && `NVIDIA ${h.lowVramGb ? `${h.lowVramGb}-${h.minVramGb}` : h.minVramGb} GB`,
          h.gpu === "recommended" && "GPU advised",
          h.os && `${h.os.join("/")} only`,
          ...(h.tools ?? []),
        ].filter(Boolean);
        console.log(`${id}: ${use}`);
        console.log(`    licence: ${license.code}${license.weights ? `; model: ${license.weights}` : ""}${needs.length ? ` | needs: ${needs.join(", ")}` : ""}`);
      }
      return;
    }
    if (k === "--commercial") options.commercial = true;
    else if (k === "--json") json = true;
    else if (k === "--renderer") {
      options.renderer = argv[++i];
      if (!["webgl", "webgpu"].includes(options.renderer)) usageError("--renderer must be webgl or webgpu");
    } else if (k.startsWith("-")) usageError(`unknown option ${k}`);
    else ids.push(k);
  }
  if (ids.length === 0) usageError("name at least one library id, or use --list");
  const picks = [...new Set(ids)].map((id) => libraries.find((l) => l.id === id) ?? usageError(`unknown library "${id}"; see --list`));
  const result = checkStack(picks, { hardware: probeHardware(), ...options });

  if (json) {
    console.log(JSON.stringify({ picks: picks.map((l) => l.id), ...result }, null, 2));
  } else {
    for (const p of result.problems) console.log(`STOP  ${p}`);
    for (const a of result.approvals) console.log(`ASK   ${a}`);
    for (const w of result.warnings) console.log(`WARN  ${w}`);
    if (result.three?.scaffold) {
      console.log(result.three.scaffold === "latest" ? "three  the current release works" : `three  scaffold with --three ${result.three.scaffold}`);
    }
    if (result.ok && result.warnings.length + result.approvals.length === 0) console.log("OK    these libraries fit together and fit this machine");
  }
  process.exitCode = result.ok ? 0 : 1;
}

if (process.argv[1] && realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)) main(process.argv.slice(2));
