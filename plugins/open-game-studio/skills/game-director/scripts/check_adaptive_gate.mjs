#!/usr/bin/env node
// Checks an adaptive-quality QA matrix against the Open Game Studio release gate
// (references/production-gates.md, "Required Gate: Adaptive Quality").
import { readFileSync } from "node:fs";

const USAGE = `Usage: node check_adaptive_gate.mjs <qa-matrix.json> [--json]
       node check_adaptive_gate.mjs --print-template

Checks the three required QA profiles and the mobile, laptop and Ultra gates:
  low-end-mobile   390x844, DPR 3, 6x CPU throttle, locked 30/40/60 (p90 frame time <= target + 10%)
  mid-laptop       1920x1080, 4x CPU throttle, active preset target held (p90 frame time <= target + 10%)
  high-end-ultra   preset ultra, 60 fps locked (p90 frame time <= 16.67 ms + 10%)
Every run: no visible popping, manual override changes preset at once and survives reload,
first-person viewmodel LOD stays 0, and no quality drop below the starting tier.

Options:
  --json            print the result as JSON
  --print-template  print an example matrix file and exit 0
  -h, --help        show this help

Exit codes: 0 gate passes, 1 gate fails, 2 usage or unreadable input.
No environment variables are read.`;

const TIERS = ["mobile", "low", "medium", "high", "ultra"];
const PROFILES = ["low-end-mobile", "mid-laptop", "high-end-ultra"];

const TEMPLATE = {
  game: "example-game",
  runs: [
    {
      profile: "low-end-mobile",
      viewport: "390x844",
      dpr: 3,
      cpuThrottle: 6,
      startingTier: "mobile",
      minTierReached: "mobile",
      targetFps: 30,
      lockedFps: 30,
      p90FrameMs: 33.0,
      popping: false,
      viewmodelLod: 0,
      manualOverride: { changesPresetImmediately: true, survivesReload: true },
    },
    {
      profile: "mid-laptop",
      viewport: "1920x1080",
      cpuThrottle: 4,
      startingTier: "high",
      minTierReached: "high",
      targetFps: 60,
      lockedFps: 60,
      p90FrameMs: 17.2,
      popping: false,
      viewmodelLod: 0,
      manualOverride: { changesPresetImmediately: true, survivesReload: true },
    },
    {
      profile: "high-end-ultra",
      viewport: "1920x1080",
      startingTier: "ultra",
      minTierReached: "ultra",
      preset: "ultra",
      targetFps: 60,
      lockedFps: 60,
      p90FrameMs: 16.9,
      popping: false,
      viewmodelLod: 0,
      manualOverride: { changesPresetImmediately: true, survivesReload: true },
    },
  ],
};

const FRAME_TOLERANCE = 1.1;

function frameBudgetMs(fps) {
  return 1000 / fps;
}

function tierRank(tier) {
  return TIERS.indexOf(tier);
}

function isRecognisedTier(tier) {
  return typeof tier === "string" && TIERS.includes(tier);
}

function describeTierField(field, value) {
  const valid = TIERS.join(", ");
  if (value === undefined || value === null || value === "") {
    return `${field} is missing; valid tiers: ${valid}`;
  }
  if (!isRecognisedTier(value)) {
    return `${field}=${JSON.stringify(value)} is unrecognised; valid tiers: ${valid}`;
  }
  return `${field}=${value}`;
}

function checkRun(run, index) {
  const label = `runs[${index}] (${run.profile ?? "unnamed"})`;
  const checks = [];
  const add = (name, ok, detail) => checks.push({ name: `${label} ${name}`, ok: Boolean(ok), detail });

  add("profile is one of " + PROFILES.join(" / "), PROFILES.includes(run.profile), run.profile);
  add("target fps is 30, 40 or 60", [30, 40, 60].includes(run.targetFps), `targetFps=${run.targetFps}`);
  add("locked fps equals target fps", run.lockedFps === run.targetFps, `lockedFps=${run.lockedFps}, targetFps=${run.targetFps}`);
  add(
    "p90 frame time within 10% of target",
    typeof run.p90FrameMs === "number" && [30, 40, 60].includes(run.targetFps) &&
      run.p90FrameMs <= frameBudgetMs(run.targetFps) * FRAME_TOLERANCE,
    `p90FrameMs=${run.p90FrameMs}, budget=${frameBudgetMs(run.targetFps).toFixed(2)} ms +10%`,
  );
  add(
    "startingTier is a recognised quality tier",
    isRecognisedTier(run.startingTier),
    describeTierField("startingTier", run.startingTier),
  );
  add(
    "minTierReached is a recognised quality tier",
    isRecognisedTier(run.minTierReached),
    describeTierField("minTierReached", run.minTierReached),
  );
  add(
    "no quality drop below starting tier",
    isRecognisedTier(run.startingTier) &&
      isRecognisedTier(run.minTierReached) &&
      tierRank(run.minTierReached) >= tierRank(run.startingTier),
    isRecognisedTier(run.startingTier) && isRecognisedTier(run.minTierReached)
      ? `startingTier=${run.startingTier}, minTierReached=${run.minTierReached}`
      : `${describeTierField("startingTier", run.startingTier)}; ${describeTierField("minTierReached", run.minTierReached)}`,
  );
  add("no visible popping", run.popping === false, `popping=${run.popping}`);
  add("viewmodel stays at LOD0", run.viewmodelLod === undefined || run.viewmodelLod === 0, `viewmodelLod=${run.viewmodelLod}`);
  add(
    "manual override works and survives reload",
    run.manualOverride?.changesPresetImmediately === true && run.manualOverride?.survivesReload === true,
    JSON.stringify(run.manualOverride ?? null),
  );

  if (run.profile === "low-end-mobile") {
    add("low-end mobile is 390x844 at DPR 3 with 6x throttle", run.viewport === "390x844" && run.dpr === 3 && run.cpuThrottle === 6,
      `viewport=${run.viewport}, dpr=${run.dpr}, cpuThrottle=${run.cpuThrottle}`);
    add("mobile lock is 30, 40 or 60", [30, 40, 60].includes(run.lockedFps), `lockedFps=${run.lockedFps}`);
  }
  if (run.profile === "mid-laptop") {
    add("mid-range laptop is 1920x1080 with 4x throttle", run.viewport === "1920x1080" && run.cpuThrottle === 4,
      `viewport=${run.viewport}, cpuThrottle=${run.cpuThrottle}`);
  }
  if (run.profile === "high-end-ultra") {
    add("high-end run uses the ultra preset at 60 fps locked", run.preset === "ultra" && run.targetFps === 60 && run.lockedFps === 60,
      `preset=${run.preset}, targetFps=${run.targetFps}, lockedFps=${run.lockedFps}`);
  }
  return checks;
}

function evaluate(matrix) {
  const checks = [];
  const runs = Array.isArray(matrix.runs) ? matrix.runs : [];
  checks.push({ name: "matrix has runs", ok: runs.length > 0, detail: `${runs.length} run(s)` });
  for (const profile of PROFILES) {
    checks.push({
      name: `required profile recorded: ${profile}`,
      ok: runs.some((r) => r.profile === profile),
      detail: "",
    });
  }
  runs.forEach((run, i) => checks.push(...checkRun(run, i)));
  const failed = checks.filter((c) => !c.ok);
  return { pass: failed.length === 0, checks, failed: failed.length };
}

function parseArgs(argv) {
  const args = { file: null, json: false, template: false, help: false };
  for (const a of argv) {
    if (a === "-h" || a === "--help") args.help = true;
    else if (a === "--json") args.json = true;
    else if (a === "--print-template") args.template = true;
    else if (a.startsWith("-")) throw new Error(`unknown option ${a}`);
    else if (args.file) throw new Error("only one matrix file may be given");
    else args.file = a;
  }
  return args;
}

function main(argv) {
  let args;
  try {
    args = parseArgs(argv);
  } catch (err) {
    console.error(`${err.message}\n\n${USAGE}`);
    return 2;
  }
  if (args.help) {
    console.log(USAGE);
    return 0;
  }
  if (args.template) {
    console.log(JSON.stringify(TEMPLATE, null, 2));
    return 0;
  }
  if (!args.file) {
    console.error(USAGE);
    return 2;
  }
  let matrix;
  try {
    matrix = JSON.parse(readFileSync(args.file, "utf8"));
  } catch (err) {
    console.error(`cannot read ${args.file}: ${err.message}`);
    return 2;
  }
  const result = evaluate(matrix);
  if (args.json) {
    console.log(JSON.stringify(result, null, 2));
  } else {
    for (const c of result.checks) {
      console.log(`${c.ok ? "PASS" : "FAIL"}  ${c.name}${c.detail ? `  (${c.detail})` : ""}`);
    }
    console.log(result.pass ? "\nAdaptive quality gate: PASS" : `\nAdaptive quality gate: FAIL (${result.failed} check(s))`);
  }
  return result.pass ? 0 : 1;
}

process.exitCode = main(process.argv.slice(2));
