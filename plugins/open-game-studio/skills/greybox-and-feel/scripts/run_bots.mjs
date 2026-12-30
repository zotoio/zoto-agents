#!/usr/bin/env node
/**
 * Plays a greybox without a browser: three bots over many seeds, then checks that the level is fair.
 *
 * The rules module must export:
 *   createSim(seed) -> { over: "" | "win" | "lose", score, hits, step(dt, input) }
 *   bots            -> { idle(sim), careful(sim), greedy(sim) } returning the input for step()
 *
 * Usage: node run_bots.mjs <rules-module> [--seeds 40] [--max-seconds 240] [--json]
 * Exit codes: 0 balanced, 1 a gate failed, 2 bad usage or module.
 *
 * TypeScript modules need Node >= 22.18 (built-in type stripping) and `.ts` import extensions.
 * Bot-balance idea adapted from seeconever/game-studio (MIT).
 */
import { existsSync } from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";

const DT = 1 / 60;
const BOTS = ["idle", "careful", "greedy"];

const USAGE = "Usage: node run_bots.mjs <rules-module> [--seeds 40] [--max-seconds 240] [--json]";
const HELP = `${USAGE}

Plays the rules module with the idle, careful and greedy bots, then checks that the level is fair.
The module exports createSim(seed) and bots { idle, careful, greedy }.

Options:
  --seeds <n>        seeds per bot, 1 to 10000 (default 40)
  --max-seconds <n>  run length cap, 1 to 10000 (default 240)
  --json             print the results as JSON
  -h, --help         show this help

Environment variables: none.
Exit codes: 0 balanced, 1 a gate failed, 2 bad usage or module.`;

function usageError(message) {
  console.error(`run_bots.mjs error: ${message}`);
  console.error(USAGE);
  process.exit(2);
}

function parseArgs(argv) {
  const args = { module: null, seeds: 40, maxSeconds: 240, json: false };
  for (let i = 0; i < argv.length; i++) {
    const k = argv[i];
    if (k === "--help" || k === "-h") {
      console.log(HELP);
      process.exit(0);
    } else if (k === "--json") args.json = true;
    else if (k === "--seeds" || k === "--max-seconds") {
      const n = Number(argv[++i]);
      if (!Number.isInteger(n) || n < 1 || n > 10000) usageError(`${k} needs a whole number from 1 to 10000`);
      if (k === "--seeds") args.seeds = n;
      else args.maxSeconds = n;
    } else if (k.startsWith("-")) usageError(`unknown option ${k}`);
    else if (!args.module) args.module = path.resolve(k);
    else usageError(`unexpected argument ${k}`);
  }
  if (!args.module) usageError("missing rules module");
  if (!existsSync(args.module)) usageError(`rules module not found: ${args.module}`);
  return args;
}

function play(rules, botName, seed, maxSteps) {
  const sim = rules.createSim(seed);
  let steps = 0;
  while (!sim.over && steps < maxSteps) {
    sim.step(DT, rules.bots[botName](sim));
    steps++;
  }
  return { over: sim.over || "timeout", score: Number(sim.score) || 0, hits: Number(sim.hits) || 0, steps };
}

function summarize(runs) {
  const scores = runs.map((r) => r.score);
  return {
    wins: runs.filter((r) => r.over === "win").length,
    timeouts: runs.filter((r) => r.over === "timeout").length,
    hitsPerRun: Number((runs.reduce((a, r) => a + r.hits, 0) / runs.length).toFixed(2)),
    worstScore: Math.min(...scores),
    bestScore: Math.max(...scores),
    meanScore: Number((scores.reduce((a, b) => a + b, 0) / runs.length).toFixed(2)),
  };
}

function judge(results, seeds) {
  const { idle, careful, greedy } = results.bots;
  return [
    {
      id: "deterministic",
      pass: results.deterministic,
      fix: "The same seed gave two different runs. Remove Math.random, Date.now and frame time from the rules.",
    },
    {
      id: "no-endless-runs",
      pass: idle.timeouts + careful.timeouts + greedy.timeouts === 0,
      fix: "A run never ended. Add a win or lose condition, or raise --max-seconds.",
    },
    {
      id: "idle-loses",
      pass: idle.wins <= seeds * 0.05,
      fix: "Doing nothing wins, so the level plays itself. Put the first obstacle where the last free way was.",
    },
    {
      id: "careful-wins",
      pass: careful.wins >= seeds * 0.95,
      fix: "Following the free way still loses. Widen the gaps or give more time to cross.",
    },
    {
      id: "risk-pays-sometimes",
      pass: results.greedyWinsWithMore > 0,
      fix: "No seed lets a risk-taker finish with a higher score than a careful player. Give more time after each reward, or make it easier to reach.",
    },
    {
      id: "risk-costs-sometimes",
      pass: greedy.wins < careful.wins || greedy.hitsPerRun > careful.hitsPerRun || greedy.worstScore < careful.worstScore,
      fix: "Chasing rewards is free, so there is no decision. Place rewards closer to danger.",
    },
  ];
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  let rules;
  try {
    rules = await import(pathToFileURL(args.module).href);
  } catch (err) {
    usageError(`could not load ${args.module}: ${err.message}`);
  }
  if (typeof rules.createSim !== "function") usageError("rules module must export createSim(seed)");
  for (const name of BOTS) {
    if (typeof rules.bots?.[name] !== "function") usageError(`rules module must export bots.${name}(sim)`);
  }

  const maxSteps = Math.ceil(args.maxSeconds / DT);
  const results = { module: args.module, seeds: args.seeds, deterministic: true, bots: {} };
  const played = {};
  for (const name of BOTS) {
    const runs = (played[name] = []);
    for (let seed = 1; seed <= args.seeds; seed++) runs.push(play(rules, name, seed, maxSteps));
    results.bots[name] = summarize(runs);
    if (JSON.stringify(play(rules, name, 1, maxSteps)) !== JSON.stringify(runs[0])) results.deterministic = false;
  }
  results.greedyWinsWithMore = played.greedy.filter(
    (run, i) => run.over === "win" && run.score > played.careful[i].score
  ).length;
  results.gates = judge(results, args.seeds);
  results.pass = results.gates.every((g) => g.pass);

  if (args.json) {
    console.log(JSON.stringify(results, null, 2));
  } else {
    console.table(results.bots);
    for (const g of results.gates) console.log(g.pass ? `PASS  ${g.id}` : `FAIL  ${g.id}: ${g.fix}`);
  }
  process.exit(results.pass ? 0 : 1);
}

await main();
