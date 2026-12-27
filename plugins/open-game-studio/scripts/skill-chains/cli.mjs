#!/usr/bin/env node
/**
 * CLI for skill chains + 1024-node design graph.
 *
 *   node scripts/skill-chains/cli.mjs graph --seed d20-graph-v1
 *   node scripts/skill-chains/cli.mjs walk --seed d20-graph-v1 --steps 5
 *   node scripts/skill-chains/cli.mjs run --chain game-production
 *   node scripts/skill-chains/cli.mjs run --chain game-production --feed ollama --feed-cache ./artifacts/feed-cache.json
 *   node scripts/skill-chains/cli.mjs steer --pin 42 --reshape-gameplay 3
 */
import path from "node:path";
import { fileURLToPath } from "node:url";
import { createBranchingGraph } from "./branching-graph.mjs";
import { runSkillChain, loadChain } from "./chain-executor.mjs";
import { loadMemory, saveMemory, defaultMemory } from "./memory-store.mjs";
import { resolveLlmConfig } from "./llm-config.mjs";

const __dirname = path.dirname(fileURLToPath(import.meta.url));

function arg(flag, fallback) {
  const i = process.argv.indexOf(flag);
  if (i === -1) return fallback;
  return process.argv[i + 1] ?? fallback;
}

function has(flag) {
  return process.argv.includes(flag);
}

async function main() {
  const cmd = process.argv[2] || "help";
  if (cmd === "help" || cmd === "-h" || cmd === "--help") {
    printHelp();
    return;
  }

  const seed = arg("--seed", "d20-graph-v1");
  const memoryPath = arg("--memory", "");

  if (cmd === "graph") {
    const g = createBranchingGraph({ seed });
    const s = g.summary();
    console.log(JSON.stringify({ ...s, sample: [g.nodeLabel(0), g.nodeLabel(511), g.nodeLabel(1023)] }, null, 2));
    return;
  }

  if (cmd === "walk") {
    const steps = Number(arg("--steps", "5"));
    let g = createBranchingGraph({ seed });
    if (memoryPath) {
      const mem = loadMemory(memoryPath);
      g = createBranchingGraph({ seed: mem.graphSeed || seed, steer: mem.steer });
    }
    const start =
      g.findByLabels({
        gameplay: arg("--gameplay", "action_roguelite"),
        aesthetics: arg("--aesthetics", "lowpoly_stylized"),
        features: arg("--features", "procedural_runs"),
      }) ?? 0;
    const result = g.walk(start, steps, { walkSeed: arg("--walk-seed", "cli") });
    console.log(
      JSON.stringify(
        {
          start: g.nodeLabel(start),
          path: result.path.map((id) => g.nodeLabel(id)),
          edges: result.edges,
          fingerprint: g.summary().fingerprint,
        },
        null,
        2,
      ),
    );
    return;
  }

  if (cmd === "run") {
    const chainId = arg("--chain", "game-production");
    const mem = memoryPath ? loadMemory(memoryPath) : defaultMemory();
    const capturePath = arg("--capture", "");
    let images;
    if (capturePath) {
      const { readFileSync } = await import("node:fs");
      const data_base64 = readFileSync(capturePath).toString("base64");
      const format = capturePath.toLowerCase().endsWith(".jpg") || capturePath.toLowerCase().endsWith(".jpeg") ? "jpeg" : "png";
      images = [{ name: "capture", format, data_base64 }];
    }

    const feedFlag = arg("--feed", "");
    const llm = resolveLlmConfig({
      mode: feedFlag || undefined,
      provider: feedFlag === "ollama" || feedFlag === "openai" ? feedFlag : arg("--provider", undefined),
      feedModel: arg("--feed-model", undefined),
      designModel: arg("--design-model", undefined),
      cachePath: arg("--feed-cache", memoryPath ? path.join(path.dirname(memoryPath), "feed-cache.json") : undefined),
      baseURL: arg("--llm-base-url", undefined),
    });

    const run = await runSkillChain({
      chain: chainId,
      seed: mem.graphSeed || seed,
      memory: mem,
      jevMode: has("--live") ? "live" : "fixture",
      includeImages: Boolean(images) || has("--images"),
      images,
      llm,
      forceDeterministicFeed: feedFlag === "deterministic" || has("--deterministic-feed"),
      intent: {
        text: arg("--intent", "make a distinctive roguelite with adaptive audio"),
        innovation: arg("--innovation", "musical engines that become the soundtrack"),
        focus: arg("--focus", "core loop feel"),
        feedModel: arg("--feed-model", undefined),
        designModel: arg("--design-model", undefined),
        reviewModel: arg("--review-model", undefined),
      },
    });
    if (memoryPath) {
      mem.optimizer = run.optimizer;
      mem.graphSeed = seed;
      mem.chainVersion = run.chainVersion;
      mem.lastRunFingerprint = run.fingerprint;
      saveMemory(memoryPath, mem);
    }
    console.log(JSON.stringify(run, null, 2));
    return;
  }

  if (cmd === "steer") {
    if (!memoryPath) {
      console.error("--memory path required for steer");
      process.exit(2);
    }
    const mem = loadMemory(memoryPath);
    const pin = arg("--pin", null);
    if (pin != null) mem.steer.pins = [...new Set([...(mem.steer.pins || []), Number(pin)])];
    const forbid = arg("--forbid", null);
    if (forbid != null) mem.steer.forbid = [...new Set([...(mem.steer.forbid || []), Number(forbid)])];
    const rg = arg("--reshape-gameplay", null);
    const ra = arg("--reshape-aesthetics", null);
    const rf = arg("--reshape-features", null);
    mem.steer.reshapeBias = {
      ...(mem.steer.reshapeBias || {}),
      ...(rg != null ? { gameplay: Number(rg) } : {}),
      ...(ra != null ? { aesthetics: Number(ra) } : {}),
      ...(rf != null ? { features: Number(rf) } : {}),
    };
    mem.graphSeed = seed;
    const saved = saveMemory(memoryPath, mem);
    const g = createBranchingGraph({ seed, steer: saved.steer });
    console.log(JSON.stringify({ memory: saved.fingerprint, graph: g.summary() }, null, 2));
    return;
  }

  if (cmd === "validate-chain") {
    const chain = loadChain(arg("--chain", "game-production"));
    console.log(JSON.stringify({ id: chain.id, version: chain.version, steps: chain.steps.length }, null, 2));
    return;
  }

  console.error(`Unknown command: ${cmd}`);
  printHelp();
  process.exit(2);
}

function printHelp() {
  console.log(`D20 skill-chains CLI (${path.relative(process.cwd(), __dirname)})

Commands:
  graph [--seed S]                         Summarize the 1024-node design graph
  walk [--seed S] [--steps N]              Entropy walk with optional human memory steer
  run [--chain ID] [--memory PATH]         Execute skill chain (fixture Jev by default)
  steer --memory PATH [--pin ID] ...       Record human steering overlay
  validate-chain [--chain ID]              Load and print chain metadata

Flags:
  --live                 Use live TypeSafe API (TYPESAFE_API_KEY / JEV_API_KEY)
  --images               Include optional Box/image steps
  --capture PATH         Attach a capture image for visual QA
  --feed MODE            auto|llm|deterministic|ollama|openai (default: auto → deterministic without creds)
  --feed-model NAME      Cheap model for Jev feed generation
  --design-model NAME    High-end model for short original design (not token-heavy feed)
  --feed-cache PATH      Record/replay LLM feeds for deterministic reruns
  --llm-base-url URL     OpenAI-compatible base (default Ollama http://127.0.0.1:11434/v1)
  --deterministic-feed   Force template feeds even if LLM env is set

Env:
  D20_LLM_PROVIDER / D20_LLM_BASE_URL / D20_LLM_API_KEY / D20_LLM_MODEL
  D20_LLM_DESIGN_MODEL / D20_LLM_FEED_CACHE / OPENAI_API_KEY / OPENAI_BASE_URL / OLLAMA_HOST
`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
