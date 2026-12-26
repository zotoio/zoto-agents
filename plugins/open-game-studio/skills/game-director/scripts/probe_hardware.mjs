#!/usr/bin/env node
/**
 * Read-only report of what this machine can run, so libraries are chosen to fit it.
 * It starts only version commands and nvidia-smi, sends nothing, and writes nothing.
 *
 * Usage: node probe_hardware.mjs [--json]
 */
import { spawnSync } from "node:child_process";
import { existsSync, readdirSync, realpathSync, statSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const WINDOWS = process.platform === "win32";

function findOnPath(name) {
  const suffixes = WINDOWS ? [".exe", ".cmd", ".bat"] : [""];
  for (const dir of (process.env.PATH ?? "").split(path.delimiter).filter(Boolean)) {
    for (const suffix of suffixes) {
      const file = path.join(dir, name + suffix);
      if (existsSync(file) && statSync(file).isFile()) return file;
    }
  }
  return null;
}

function findBlender() {
  const found = findOnPath("blender");
  if (found) return found;
  if (process.platform === "darwin") {
    const app = "/Applications/Blender.app/Contents/MacOS/Blender";
    return existsSync(app) ? app : null;
  }
  if (WINDOWS) {
    const base = path.join(process.env.ProgramFiles ?? "C:\\Program Files", "Blender Foundation");
    if (!existsSync(base)) return null;
    return readdirSync(base).map((d) => path.join(base, d, "blender.exe")).filter(existsSync).sort().at(-1) ?? null;
  }
  return null;
}

function run(file, args) {
  // Batch files need a shell on Windows, and this script never starts one.
  if (/\.(cmd|bat)$/i.test(file)) return "";
  const res = spawnSync(file, args, { encoding: "utf8", timeout: 10000, windowsHide: true });
  return res.status === 0 ? `${res.stdout}${res.stderr}`.trim() : "";
}

function tool(file, args = ["--version"]) {
  if (!file) return { found: false };
  const version = /\d+\.\d+(?:\.\d+)?/.exec(run(file, args))?.[0];
  return version ? { found: true, version } : { found: true };
}

function nvidiaGpus() {
  const smi = findOnPath("nvidia-smi");
  if (!smi) return [];
  return run(smi, ["--query-gpu=name,memory.total", "--format=csv,noheader,nounits"])
    .split("\n")
    .map((line) => /^(.*),\s*(\d+)$/.exec(line.trim()))
    .filter(Boolean)
    .map(([, name, mib]) => ({ name: name.trim(), vramGb: Math.round(Number(mib) / 1024) }));
}

export function probeHardware() {
  return {
    os: process.platform,
    arch: process.arch,
    ramGb: Math.round(os.totalmem() / 1024 ** 3),
    appleSilicon: process.platform === "darwin" && process.arch === "arm64",
    nvidia: nvidiaGpus(),
    tools: {
      node: { found: true, version: process.versions.node },
      pnpm: tool(findOnPath("pnpm")),
      python: tool(findOnPath("python3") ?? findOnPath("python")),
      uv: tool(findOnPath("uv")),
      blender: tool(findBlender()),
      dotnet: tool(findOnPath("dotnet")),
      ffmpeg: tool(findOnPath("ffmpeg"), ["-version"]),
    },
  };
}

if (process.argv[1] && realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const report = probeHardware();
  if (process.argv.includes("--json")) {
    console.log(JSON.stringify(report, null, 2));
  } else {
    console.log(`System   ${report.os} ${report.arch}, ${report.ramGb} GB RAM`);
    const gpus = report.nvidia.map((g) => `${g.name} (${g.vramGb} GB)`).join(", ");
    console.log(`GPU      ${gpus || (report.appleSilicon ? "Apple Silicon (no CUDA)" : "no NVIDIA GPU found; other GPUs are not detected")}`);
    for (const [name, t] of Object.entries(report.tools)) {
      console.log(`${name.padEnd(8)} ${t.found ? (t.version ?? "found") : "not found"}`);
    }
  }
}
