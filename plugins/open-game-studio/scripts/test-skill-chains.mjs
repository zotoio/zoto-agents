import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

import {
  BOX_MIN_CONF,
  assertModelPolicy,
  assessNoveltyRisk,
  biasEdgesForNovelty,
  choiceEntropy,
  compressState,
  createBranchingGraph,
  createFeedCache,
  createFeedGenerator,
  createJevClient,
  createLlmAdapter,
  decideFromBox,
  decideFromNoul,
  emptyOptimizerMemory,
  fingerprint,
  fractalSibling,
  generateJevFeed,
  generateOriginalDesign,
  isSaturatedNode,
  loadChain,
  loadMemory,
  mergeReuseSignals,
  noveltyGateFromCloneNoul,
  neighborsAsChoiceCriteria,
  preferNovelStart,
  prepareRequestMeta,
  recordFeedback,
  recordFeedUsage,
  resolveLlmConfig,
  deriveReuseSignals,
  routeModel,
  runSkillChain,
  saveMemory,
  sameCluster,
  SATURATED_CELLS,
} from "./skill-chains/index.mjs";

const TINY_PNG_B64 =
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==";

const __dirname = path.dirname(fileURLToPath(import.meta.url));

test("design graph has exactly 1024 nodes (16×8×8)", () => {
  const g = createBranchingGraph({ seed: "d20-graph-v1" });
  assert.equal(g.nodeCount, 1024);
  const nodes = g.allNodes();
  assert.equal(nodes.length, 1024);
  assert.equal(nodes[0].id, 0);
  assert.equal(nodes[1023].id, 1023);
  assert.equal(new Set(nodes.map((n) => n.id)).size, 1024);
});

test("graph is reproducible from seed", () => {
  const a = createBranchingGraph({ seed: "alpha" });
  const b = createBranchingGraph({ seed: "alpha" });
  const c = createBranchingGraph({ seed: "beta" });
  assert.equal(a.summary().fingerprint, b.summary().fingerprint);
  assert.notEqual(a.summary().fingerprint, c.summary().fingerprint);
  const wa = a.walk(0, 8, { walkSeed: "w" });
  const wb = b.walk(0, 8, { walkSeed: "w" });
  assert.deepEqual(wa.path, wb.path);
});

test("fractal sibling flips halves within parent bucket", () => {
  assert.equal(fractalSibling(3, 1, 16), 11);
  assert.equal(fractalSibling(11, 1, 16), 3);
  assert.equal(fractalSibling(1, 2, 16), 5);
  assert.equal(sameCluster(0, 1, 4, 16), true);
  // depth 2 → parent buckets of size 8; 0 and 15 are in opposite halves
  assert.equal(sameCluster(0, 15, 2, 16), false);
});

test("human steering pins, forbids, and reshape bias change edges without rewriting base seed", () => {
  const base = createBranchingGraph({ seed: "steer-test" });
  const steered = base.withSteer({
    pins: [100],
    forbid: [101],
    reshapeBias: { aesthetics: 2 },
  });
  assert.equal(base.summary().fingerprint !== steered.summary().fingerprint, true);
  assert.equal(base.seed, steered.seed);
  const from = 0;
  const edges = steered.neighbors(from);
  assert.ok(edges.some((e) => e.to === 100));
  assert.ok(!edges.some((e) => e.to === 101));
  assert.ok(edges.some((e) => String(e.via).includes("reshape")));
});

test("model router: high-end for design+review; cheap feed; nano not high-end", () => {
  const review = routeModel({ role: "qualitative_review", requestedModel: "opus" });
  assert.equal(review.tier, "high_end");
  const design = routeModel({ role: "original_design", requestedModel: "claude-opus-4" });
  assert.equal(design.tier, "high_end");
  assert.equal(design.tokenHeavy, false);
  const heavy = routeModel({ role: "feed_generation", requestedModel: "opus", tokenHeavy: true });
  assert.equal(heavy.tier, "cheap_llm");
  assert.throws(() => assertModelPolicy("feed_generation", "claude-opus-4"), /Model policy/);
  assert.doesNotThrow(() => assertModelPolicy("feed_generation", "gpt-5.4-nano"));
  assert.doesNotThrow(() => assertModelPolicy("original_design", "claude-opus-4"));
  const jev = routeModel({ role: "box", needsImages: true });
  assert.equal(jev.tier, "jev");
  assert.match(jev.suggestedModel, /1\.14/);
});

test("Jev client fixture mode + Danger-Zone header for Box/images", async () => {
  const client = createJevClient({ mode: "fixture", fixture: "box-focus" });
  const meta = prepareRequestMeta({
    state: { capture: "uuid-img" },
    questions: { focus_box: { type: "box", instructions: "subject in `capture`" } },
    assets: { "uuid-img": { type: "image", format: "png", data_base64: "aa" } },
  });
  assert.equal(meta.usesImages, true);
  assert.equal(meta.headers["TypeSafe-Danger-Zone-Images"], "true");
  assert.equal(meta.model, "jev-1.14.0");
  const res = await client.systemOne({
    state: { capture: "x" },
    questions: { focus_box: { type: "box", instructions: "x" } },
  });
  assert.equal(res.answers.focus_box.type, "box");
  assert.equal(res._meta.mode, "fixture");
});

test("gates: noul confidence and box min conf safeguard", () => {
  const n = decideFromNoul(0.92);
  assert.equal(n.outcome, "act");
  const weak = decideFromBox({ top: 0, bottom: 1, left: 0, right: 1 }, 0.1);
  assert.equal(weak.outcome, "abstain");
  const strong = decideFromBox({ top: 0.2, bottom: 0.8, left: 0.2, right: 0.8 }, BOX_MIN_CONF);
  assert.equal(strong.outcome, "act");
});

test("unconventional rubric reuse with quality safeguards", () => {
  const signals = deriveReuseSignals({
    innovation_fit: { type: "score", score: 2.5, confidence: 0.8 },
    focus_box: {
      type: "box",
      box: { top: 0.1, bottom: 0.5, left: 0.1, right: 0.4 },
      confidence: 0.2,
    },
    next_skill: {
      type: "choice",
      choice: "greybox_and_feel",
      confidence: 0.4,
      probabilities: { a: 0.34, b: 0.33, c: 0.33 },
    },
    phase_ready: { type: "noul", noul: 0.2 },
  });
  assert.ok(signals.tokenBudgetMultiplier > 1);
  assert.equal(signals.focusBox, null); // below BOX_MIN_CONF
  assert.ok(signals.escalateQualitativeReview);
  assert.equal(signals.reviewRoute.tier, "high_end");
  assert.ok(signals.softPruneDownstream);
  assert.ok(signals.qualitySafeguards.length >= 2);
});

test("token optimizer prunes low-yield questions organically", () => {
  let mem = emptyOptimizerMemory();
  for (let i = 0; i < 3; i++) {
    mem = recordFeedback(mem, {
      answers: [
        { key: "phase_ready", confidence: 0.9, outcome: "act" },
        { key: "noise_metric", confidence: 0.1, outcome: "abstain" },
      ],
      usage: { input_tokens: 800 },
      innovationScore: 2,
      nodeId: 7,
    });
  }
  assert.ok(mem.runs === 3);
  assert.ok(mem.highYieldQuestions.includes("phase_ready"));
  assert.ok(mem.pruneQuestionKeys.includes("noise_metric") || mem.lowYieldQuestions.includes("noise_metric"));
  const compressed = compressState(
    { intent: "x", memory_hints: { avg_input_tokens: 800 }, node: { id: 1, gameplay: "a", aesthetics: "b", features: "c", clusters: {} }, unused: null },
    { ...mem, tokenBudgetMultiplier: 0.8 },
  );
  assert.equal(compressed.memory_hints, undefined);
  assert.equal(compressed.unused, undefined);
  assert.equal(compressed.node.clusters, undefined);
});

test("LLM feed is deterministic by default and rejects high-end for feed role", async () => {
  const feed = await generateJevFeed(
    { intent: "racer", innovation: "musical engines", focus: "handling" },
    { jevKind: "choice", answerKey: "select" },
    { mode: "deterministic", config: resolveLlmConfig({ mode: "deterministic", env: {} }) },
  );
  assert.equal(feed.source, "deterministic_feed");
  assert.equal(feed.questions.select.type, "choice");
  assert.equal(feed.route.tier, "cheap_llm");
  assert.throws(() => assertModelPolicy("candidate_gen", "astra"), /Model policy/);
});

test("resolveLlmConfig auto without creds stays deterministic", () => {
  const cfg = resolveLlmConfig({ mode: "auto", env: {} });
  assert.equal(cfg.provider, "off");
  assert.equal(cfg.liveReady, false);
  assert.equal(cfg.mode, "deterministic");
});

test("built-in LLM adapter refines feed, records cache, tracks tokens", async () => {
  const dir = mkdtempSync(path.join(os.tmpdir(), "ogs-feed-"));
  const cachePath = path.join(dir, "feed-cache.json");
  let calls = 0;
  const fetchImpl = async () => {
    calls += 1;
    return {
      ok: true,
      status: 200,
      async text() {
        return JSON.stringify({
          model: "gemma2:9b",
          choices: [
            {
              message: {
                content: JSON.stringify({
                  state: { intent: "racer", innovation: "musical engines", focus: "handling", novelty_rule: "Prefer novel variants" },
                  questions: {
                    select: {
                      type: "choice",
                      instructions: "Pick the least clone-like branch",
                      criteria: { a: "novel", b: "stock" },
                    },
                  },
                }),
              },
            },
          ],
          usage: { prompt_tokens: 120, completion_tokens: 40 },
        });
      },
    };
  };

  const config = resolveLlmConfig({
    mode: "llm",
    provider: "ollama",
    feedModel: "gemma2:9b",
    cachePath,
    env: { D20_LLM_PROVIDER: "ollama" },
  });
  const adapter = createLlmAdapter({ config, fetchImpl });
  const cache = createFeedCache(cachePath);
  const gen = createFeedGenerator({ config, adapter, cache });

  const first = await gen.generate(
    { intent: "racer", innovation: "musical engines", focus: "handling" },
    { id: "t1", jevKind: "choice", answerKey: "select" },
  );
  assert.match(first.source, /llm_feed/);
  assert.equal(first.cache, "miss_recorded");
  assert.equal(first.usage.input_tokens, 120);
  assert.equal(first.questions.select.instructions, "Pick the least clone-like branch");
  assert.equal(calls, 1);

  const second = await gen.generate(
    { intent: "racer", innovation: "musical engines", focus: "handling" },
    { id: "t1", jevKind: "choice", answerKey: "select" },
  );
  assert.equal(second.source, "llm_feed_cache");
  assert.equal(second.cache, "hit");
  assert.equal(calls, 1);
  assert.equal(second.usage.input_tokens, 120);

  let mem = emptyOptimizerMemory();
  mem = recordFeedUsage(mem, first.usage, "feed");
  assert.equal(mem.feedRuns, 1);
  assert.equal(mem.avgFeedInputTokens, 120);

  rmSync(dir, { recursive: true, force: true });
});

test("original design uses high-end role with short deterministic fallback", async () => {
  const out = await generateOriginalDesign(
    { intent: "burial rites", innovation: "map gravity rewrite", focus: "dusk" },
    { forceDeterministic: true, config: resolveLlmConfig({ mode: "deterministic", env: {} }) },
  );
  assert.equal(out.route.tier, "high_end");
  assert.ok(out.design.novelty_path);
  assert.ok(out.design.player_promise);
});

test("memory store refuses secret-like keys", () => {
  const dir = mkdtempSync(path.join(os.tmpdir(), "ogs-mem-"));
  try {
    const file = path.join(dir, "memory.json");
    const mem = loadMemory(file);
    mem.optimizer.runs = 1;
    saveMemory(file, mem);
    assert.throws(() => saveMemory(file, { ...mem, TYPESAFE_API_KEY: "sk-test" }), /secret/i);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("skill chain run is fixture-complete and fingerprint-stable", async () => {
  const chain = loadChain("game-production");
  assert.equal(chain.id, "game-production");
  const images = [{ name: "capture", format: "png", data_base64: TINY_PNG_B64 }];
  const a = await runSkillChain({
    chain,
    seed: "d20-graph-v1",
    jevMode: "fixture",
    includeImages: true,
    images,
    intent: {
      text: "make a roguelite",
      innovation: "adaptive musical engines",
      focus: "feel",
    },
  });
  const b = await runSkillChain({
    chain,
    seed: "d20-graph-v1",
    jevMode: "fixture",
    includeImages: true,
    images,
    intent: {
      text: "make a roguelite",
      innovation: "adaptive musical engines",
      focus: "feel",
    },
  });
  assert.equal(a.fingerprint, b.fingerprint);
  assert.equal(a.graph.nodeCount, 1024);
  assert.ok(a.steps.some((s) => s.id === "S03_branch_choice" && s.status === "ok"));
  assert.ok(a.steps.some((s) => s.id === "S06_visual_box" && s.status === "ok"));
  assert.ok(a.usageTotals.input_tokens > 0);
  assert.ok(a.decisions.length >= 3);
});

test("visual QA skips without capture even when includeImages is true", async () => {
  const run = await runSkillChain({
    chain: "game-production",
    seed: "d20-graph-v1",
    jevMode: "fixture",
    includeImages: true,
    intent: { text: "musical burial rites", innovation: "map gravity", focus: "dusk" },
  });
  assert.ok(run.steps.some((s) => s.id === "S06_visual_box" && s.status === "skipped_no_images"));
});

test("mergeReuseSignals preserves pending escalation across later steps", () => {
  const mid = mergeReuseSignals(
    { escalateQualitativeReview: true, qualitySafeguards: ["choice:x:high_entropy"], reviewRoute: { tier: "high_end" } },
    { escalateQualitativeReview: false, qualitySafeguards: [], tokenBudgetMultiplier: 1.1 },
  );
  assert.equal(mid.escalateQualitativeReview, true);
  assert.equal(mid.reviewRoute.tier, "high_end");
  assert.ok(mid.qualitySafeguards.includes("choice:x:high_entropy"));
});

test("zero-weight suppressed edges are not choice criteria or explicit advances", async () => {
  const g = createBranchingGraph({
    seed: "suppress-test",
    steer: { edgeSuppress: { "0->1": 0 } },
  });
  const crit = neighborsAsChoiceCriteria(g, 0, 12);
  assert.ok(!Object.keys(crit.criteria).includes("n1") || !g.neighbors(0).find((e) => e.to === 1 && e.weight > 0));
  const edge = g.neighbors(0).find((e) => e.to === 1);
  if (edge) assert.equal(edge.weight, 0);

  // Explicit Jev choice n1 must fall back to entropy walk when edge is suppressed.
  const client = createJevClient({
    mode: "fixture",
    fixtureResolver: () => ({
      model: "jev-1.13.0",
      answers: {
        branch: {
          type: "choice",
          choice: "n1",
          probabilities: { n1: 0.9, n2: 0.1 },
          confidence: 0.95,
        },
      },
      usage: { input_tokens: 10, output_tokens: 2 },
    }),
  });
  const mini = {
    id: "suppress-chain",
    version: "1.0.0",
    graph: { seed: "suppress-test", preferNovelStart: false, start: {} },
    steps: [
      {
        id: "branch",
        type: "jev",
        role: "skill_select",
        jevKind: "choice",
        answerKey: "branch",
        onAct: "advance_graph",
        fixture: "choice-branch",
        gate: { act: 0.5, askHuman: 0.3, deny: 0.2 },
      },
    ],
  };
  // Force start at node 0 by patching find — use encode via empty start → 0,0,0
  const run = await runSkillChain({
    chain: {
      ...mini,
      graph: { seed: "suppress-test", preferNovelStart: false, start: { gameplay: g.nodeLabel(0).gameplay, aesthetics: g.nodeLabel(0).aesthetics, features: g.nodeLabel(0).features } },
    },
    seed: "suppress-test",
    memory: { steer: { edgeSuppress: { "0->1": 0 } }, optimizer: undefined },
    jev: client,
    intent: { text: "unique ritual map rewrite" },
  });
  assert.notEqual(run.nodeId, 1);
});

test("choice entropy helper", () => {
  assert.ok(choiceEntropy({ a: 0.5, b: 0.5 }) > 0.9);
  assert.ok(choiceEntropy({ a: 1 }) < 0.01);
});

test("fingerprint stability for objects", () => {
  assert.equal(fingerprint({ b: 1, a: 2 }), fingerprint({ a: 2, b: 1 }));
});

test("novelty risk flags clone language and tropes", () => {
  const clone = assessNoveltyRisk("make a soulslike like Elden Ring with battle pass");
  assert.ok(clone.cloneRisk >= 0.55);
  assert.ok(clone.reasons.length >= 1);
  const open = assessNoveltyRisk("make me a game");
  assert.ok(open.cloneRisk >= 0.35);
  const novel = assessNoveltyRisk("conduct burial rites that rewrite the map's gravity each dusk");
  assert.ok(novel.cloneRisk < 0.35);
});

test("novelty edge bias demotes saturated cells and boosts fractal", () => {
  const g = createBranchingGraph({ seed: "novelty-bias" });
  const from = 0;
  const raw = g.neighbors(from);
  const biased = biasEdgesForNovelty(raw, (id) => g.nodeLabel(id), { noveltyPressure: 1 });
  const sat = SATURATED_CELLS[0];
  const satId = g.findByLabels(sat);
  if (satId != null) {
    const rawW = raw.find((e) => e.to === satId)?.weight;
    const biasW = biased.find((e) => e.to === satId)?.weight;
    if (rawW != null && biasW != null) assert.ok(biasW < rawW);
  }
  const fractal = biased.filter((e) => String(e.via).startsWith("fractal:"));
  const rawFractal = raw.filter((e) => String(e.via).startsWith("fractal:"));
  if (fractal.length && rawFractal.length) {
    assert.ok(fractal[0].weight >= rawFractal.find((e) => e.to === fractal[0].to)?.weight);
  }
  assert.ok(biased.every((e) => e.noveltyBiased));
});

test("preferNovelStart avoids saturated cells", () => {
  const g = createBranchingGraph({ seed: "d20-graph-v1" });
  const id = preferNovelStart(g, "d20-graph-v1", "make me a game");
  assert.equal(isSaturatedNode(g.nodeLabel(id)), false);
  assert.equal(noveltyGateFromCloneNoul(0.8).outcome, "deny");
  assert.equal(noveltyGateFromCloneNoul(0.5).outcome, "ask_human");
  assert.equal(noveltyGateFromCloneNoul(0.2).outcome, "act");
});

test("novelty_gate feed and chain step run", async () => {
  const feed = await generateJevFeed(
    { intent: "soulslike like Dark Souls", innovation: "parry frames", focus: "bonfire" },
    { jevKind: "novelty_gate" },
  );
  assert.ok(feed.state.novelty_rule);
  assert.ok(feed.questions.clone_risk);
  assert.ok(feed.questions.novelty_path);
  assert.ok(feed.questions.break_strength);
  assert.ok((feed.state.clone_risk_hints || []).length >= 1);

  const run = await runSkillChain({
    chain: "game-production",
    seed: "d20-graph-v1",
    jevMode: "fixture",
    images: [{ name: "capture", format: "png", data_base64: TINY_PNG_B64 }],
    intent: { text: "musical burial rites", innovation: "map gravity rewrite", focus: "dusk" },
  });
  assert.ok(run.steps.some((s) => s.id === "S02a_original_design" && s.status === "ok"));
  assert.ok(run.steps.some((s) => s.id === "S02b_novelty_gate" && s.status === "ok"));
  assert.ok(run.novelty);
  assert.ok(run.design);
  assert.equal(run.novelty.gate.outcome, "act");
  assert.equal(isSaturatedNode(run.node), false);
});
