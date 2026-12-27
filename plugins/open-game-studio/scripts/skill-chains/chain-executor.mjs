/**
 * Deterministic skill-chain executor with Jev decisioning, LLM feed generation,
 * 1024-node branching graph, token optimization, and model-tier routing.
 *
 * Same seed + chain version + memory snapshot → same run fingerprint.
 * Evolution happens only through recorded feedback into memory (organic over time).
 */
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { createBranchingGraph } from "./branching-graph.mjs";
import { attachImageAssets, createJevClient, estimateRequestTokens } from "./jev-client.mjs";
import {
  decideFromBox,
  decideFromChoice,
  decideFromNoul,
  decideFromScore,
  formatUsage,
} from "./gates.mjs";
import { createFeedGenerator, generateJevFeed, generateOriginalDesign } from "./llm-feed.mjs";
import { resolveLlmConfig } from "./llm-config.mjs";
import { routeModel } from "./model-router.mjs";
import { compressState, recordFeedback, recordFeedUsage } from "./token-optimizer.mjs";
import { deriveReuseSignals } from "./rubric-reuse.mjs";
import { fingerprint } from "./hash.mjs";
import { defaultMemory } from "./memory-store.mjs";
import {
  assessNoveltyRisk,
  isSaturatedNode,
  noveltyGateFromCloneNoul,
  preferNovelStart,
} from "./novelty-steer.mjs";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
export const CHAINS_DIR = path.join(__dirname, "chains");

export function loadChain(chainIdOrPath) {
  if (chainIdOrPath.endsWith(".json")) {
    return JSON.parse(readFileSync(chainIdOrPath, "utf8"));
  }
  const candidates = [
    path.join(CHAINS_DIR, `${chainIdOrPath}.chain.json`),
    path.join(CHAINS_DIR, `${chainIdOrPath}.json`),
  ];
  const file = candidates.find((p) => existsSync(p));
  if (!file) throw new Error(`Chain not found: ${chainIdOrPath} (tried ${candidates.join(", ")})`);
  return JSON.parse(readFileSync(file, "utf8"));
}

/**
 * @param {object} opts
 * @param {string|object} opts.chain chain id or loaded definition
 * @param {string} [opts.seed]
 * @param {object} [opts.memory]
 * @param {object} [opts.intent]
 * @param {"fixture"|"live"} [opts.jevMode]
 * @param {object} [opts.jev]
 * @param {Function} [opts.generateFeed]
 * @param {boolean} [opts.includeImages]
 * @param {Array<{ name?: string, format: "png"|"jpg"|"jpeg", data_base64: string }>} [opts.images]
 * @param {object} [opts.llm] LLM feed config overrides (provider, mode, cachePath, models)
 * @param {ReturnType<typeof createFeedGenerator>} [opts.feedGenerator]
 * @param {Function} [opts.generateFeed] inject override for feed generation
 * @param {Function} [opts.generateDesign] inject override for original design
 */
export async function runSkillChain(opts) {
  const chain = typeof opts.chain === "string" ? loadChain(opts.chain) : opts.chain;
  const memory = opts.memory || defaultMemory();
  const seed = opts.seed || memory.graphSeed || chain.graph?.seed || "d20-graph-v1";
  const graph = createBranchingGraph({ seed, steer: memory.steer || {} });
  const jev = opts.jev || createJevClient({ mode: opts.jevMode || "fixture" });

  const llmConfig = resolveLlmConfig({
    ...(chain.llm || {}),
    ...(opts.llm || {}),
    mode: opts.llm?.mode || chain.llm?.mode || opts.feedMode || chain.feedMode || undefined,
  });
  const feedGenerator =
    opts.feedGenerator ||
    createFeedGenerator({
      config: llmConfig,
      generate: opts.generateFeed,
    });

  const intent = opts.intent || {};
  const intentText = [intent.text, intent.intent, intent.innovation, intent.focus].filter(Boolean).join(" | ");
  let nodeId =
    graph.findByLabels(chain.graph?.start || {}) ??
    graph.encode(0, 0, 0);
  // Novelty-first start: keep unsaturated labeled starts; otherwise re-pick away from saturated cells.
  if (chain.graph?.preferNovelStart !== false) {
    const startLabel = graph.nodeLabel(nodeId);
    const risk = assessNoveltyRisk(intentText);
    if (isSaturatedNode(startLabel) || risk.cloneRisk >= 0.55 || !chain.graph?.start) {
      nodeId = preferNovelStart(graph, seed, intentText || "open brief");
    }
  }

  const run = {
    chainId: chain.id,
    chainVersion: chain.version,
    seed: String(seed),
    startedAt: new Date().toISOString(),
    steps: [],
    graph: graph.summary(),
    nodeId,
    node: graph.nodeLabel(nodeId),
    decisions: [],
    reuse: null,
    escalation: null,
    novelty: null,
    design: null,
    llm: {
      mode: llmConfig.mode,
      provider: llmConfig.provider,
      feedModel: llmConfig.feedModel,
      designModel: llmConfig.designModel,
      cachePath: llmConfig.cachePath || null,
    },
    usageTotals: { input_tokens: 0, output_tokens: 0 },
    feedUsageTotals: { input_tokens: 0, output_tokens: 0 },
  };

  let optimizer = memory.optimizer;
  let lastReuse = null;
  let designSeed = intent.design || null;

  for (const step of chain.steps) {
    if (step.type === "conditional") {
      if (step.when === "escalateQualitativeReview" && lastReuse?.escalateQualitativeReview) {
        const route = routeModel({
          role: "qualitative_review",
          requestedModel: intent.reviewModel || "opus",
        });
        run.escalation = {
          step: step.id,
          route,
          note: step.note,
        };
        run.steps.push({ id: step.id, type: step.type, status: "escalated", route });
      } else {
        run.steps.push({ id: step.id, type: step.type, status: "skipped" });
      }
      continue;
    }

    if (step.type === "deterministic") {
      const result = runDeterministicStep(step, { graph, nodeId, run, optimizer, lastReuse });
      if (result.nodeId != null) {
        nodeId = result.nodeId;
        run.nodeId = nodeId;
        run.node = graph.nodeLabel(nodeId);
      }
      if (result.reuse) {
        lastReuse = result.reuse;
        run.reuse = result.reuse;
      }
      if (result.optimizer) optimizer = result.optimizer;
      run.steps.push({ id: step.id, type: step.type, status: "ok", ...result.trace });
      continue;
    }

    if (step.type === "llm" && (step.role === "original_design" || step.action === "original_design")) {
      const designOut = await generateOriginalDesign(
        {
          intent: intent.text || intent.intent || "make a game",
          innovation: intent.innovation,
          focus: intent.focus,
        },
        {
          config: llmConfig,
          adapter: feedGenerator.adapter,
          cache: feedGenerator.cache,
          model: intent.designModel || llmConfig.designModel,
          generate: opts.generateDesign,
          forceDeterministic:
            opts.forceDeterministicFeed ||
            llmConfig.mode === "deterministic" ||
            (!opts.generateDesign && !llmConfig.liveReady),
        },
      );
      designSeed = designOut.design;
      run.design = designOut.design;
      run.feedUsageTotals.input_tokens += designOut.usage?.input_tokens || 0;
      run.feedUsageTotals.output_tokens += designOut.usage?.output_tokens || 0;
      if (designOut.usage && (designOut.usage.input_tokens || designOut.usage.output_tokens)) {
        optimizer = recordFeedUsage(optimizer, designOut.usage, "design");
      }
      run.steps.push({
        id: step.id,
        type: step.type,
        status: "ok",
        role: "original_design",
        route: designOut.route,
        source: designOut.source,
        cache: designOut.cache,
        usage: designOut.usage,
        design: designOut.design,
      });
      continue;
    }

    if (step.type === "jev") {
      const captureImages = resolveCaptureImages(opts, intent);
      if (step.requiresImages) {
        const hasCapture = captureImages.length > 0;
        if (!hasCapture) {
          if (step.optional || !opts.includeImages) {
            run.steps.push({ id: step.id, type: step.type, status: "skipped_no_images" });
            continue;
          }
          run.steps.push({
            id: step.id,
            type: step.type,
            status: "rejected_missing_capture",
            note: "visual QA requires an attached capture image (opts.images or intent.capture)",
          });
          continue;
        }
      }

      const route = routeModel({
        role: step.role || "decision",
        needsImages: Boolean(step.requiresImages),
      });

      const feed = await (feedGenerator.generate || generateJevFeed)(
        {
          intent: intent.text || intent.intent || "make a game",
          innovation: intent.innovation,
          focus: intent.focus,
          brief: intent.brief,
          design: designSeed,
          graph,
          nodeId,
          memory: optimizer,
        },
        step,
        {
          generate: opts.generateFeed,
          model: intent.feedModel || llmConfig.feedModel,
          mode: opts.forceDeterministicFeed ? "deterministic" : llmConfig.mode,
          forceDeterministic: opts.forceDeterministicFeed,
          config: llmConfig,
          adapter: feedGenerator.adapter,
          cache: feedGenerator.cache,
        },
      );

      if (feed.usage && (feed.usage.input_tokens || feed.usage.output_tokens)) {
        run.feedUsageTotals.input_tokens += feed.usage.input_tokens || 0;
        run.feedUsageTotals.output_tokens += feed.usage.output_tokens || 0;
        optimizer = recordFeedUsage(optimizer, feed.usage, "feed");
      }

      if (step.requiresImages && captureImages.length) {
        const attached = attachImageAssets(feed.state, captureImages);
        feed.state = attached.state;
        feed.assets = { ...(feed.assets || {}), ...attached.assets };
      }

      feed.state = compressState(feed.state, optimizer);

      const estimated = estimateRequestTokens({ state: feed.state, questions: feed.questions });
      const response = await jev.systemOne(
        {
          model: route.suggestedModel,
          state: feed.state,
          questions: feed.questions,
          assets: feed.assets,
        },
        { fixture: step.fixture, forceFixture: jev.mode === "fixture" },
      );

      const decided = decideAnswers(response.answers, step);
      run.usageTotals.input_tokens += response.usage?.input_tokens || 0;
      run.usageTotals.output_tokens += response.usage?.output_tokens || 0;

      if (step.jevKind === "novelty_gate") {
        const cloneAns = response.answers?.clone_risk;
        const gate =
          cloneAns?.type === "noul"
            ? noveltyGateFromCloneNoul(cloneAns.noul)
            : { outcome: "act", reason: "novelty_unscored" };
        run.novelty = {
          path: response.answers?.novelty_path?.choice || null,
          breakStrength: response.answers?.break_strength?.score ?? null,
          cloneRiskNoul: cloneAns?.noul ?? null,
          gate,
        };
        if (gate.outcome === "deny" || gate.outcome === "ask_human") {
          lastReuse = {
            ...(lastReuse || {}),
            escalateQualitativeReview: true,
            qualitySafeguards: [
              ...((lastReuse && lastReuse.qualitySafeguards) || []),
              `novelty:${gate.reason}`,
            ],
          };
          run.reuse = lastReuse;
        }
      }

      // Advance graph when Choice names n<id>.
      const branchChoice = decided.find((d) => d.key === (step.answerKey || "branch") || d.key === "branch");
      if (step.onAct === "advance_graph" && branchChoice?.outcome === "act") {
        const m = String(branchChoice.proposal?.choice || "").match(/^n(\d+)$/);
        if (m) {
          const nextId = Number(m[1]);
          if (nextId >= 0 && nextId < graph.nodeCount) {
            // Blend Jev probs into entropy walk for organic branching; novelty bias on by default.
            const walked = graph.step(nodeId, {
              stepSeed: `${run.chainId}:${step.id}`,
              jevProbabilities: response.answers?.[branchChoice.key]?.probabilities,
              noveltySteer: true,
              noveltyPressure: 0.75,
            });
            // Prefer explicit Jev choice when it is a positive-weight neighbor; else entropy step.
            // Zero-weight (suppressed) edges must not be accepted — same constraint as graph.step().
            const neighborIds = new Set(
              graph.neighbors(nodeId).filter((e) => e.weight > 0).map((e) => e.to),
            );
            nodeId = neighborIds.has(nextId) ? nextId : walked.to;
            run.nodeId = nodeId;
            run.node = graph.nodeLabel(nodeId);
          }
        }
      }

      const reuse = deriveReuseSignals(response.answers, { preferredReviewModel: intent.reviewModel });
      lastReuse = mergeReuseSignals(lastReuse, reuse);
      run.reuse = lastReuse;

      optimizer = recordFeedback(optimizer, {
        answers: decided.map((d) => ({
          key: d.key,
          confidence: d.confidence,
          outcome: d.outcome,
        })),
        usage: response.usage,
        nodeId,
        innovationScore: response.answers?.innovation_fit?.score,
      });

      run.decisions.push(...decided.map((d) => ({ step: step.id, ...d })));
      run.steps.push({
        id: step.id,
        type: step.type,
        status: "ok",
        route,
        feedSource: feed.source,
        feedFingerprint: feed.feedFingerprint,
        feedUsage: feed.usage,
        feedCache: feed.cache || null,
        estimatedTokens: estimated,
        usage: formatUsage(response.usage),
        model: response.model,
        decisions: decided,
        reuse,
      });
      continue;
    }

    run.steps.push({ id: step.id, type: step.type, status: "unknown_type" });
  }

  run.finishedAt = new Date().toISOString();
  run.fingerprint = fingerprint({
    chainId: chain.id,
    chainVersion: chain.version,
    seed,
    nodeId: run.nodeId,
    decisions: run.decisions,
    design: run.design,
    graphFingerprint: run.graph.fingerprint,
    optimizerFingerprint: optimizer.fingerprint,
  });
  run.optimizer = optimizer;

  return run;
}

/**
 * Accumulate reuse / escalation across steps so a later Box or Score cannot
 * cancel an unresolved qualitative-review request.
 */
export function mergeReuseSignals(prev, next) {
  const a = prev || {};
  const b = next || {};
  const escalate = Boolean(a.escalateQualitativeReview) || Boolean(b.escalateQualitativeReview);
  const safeguards = [
    ...(b.qualitySafeguards || []),
    ...(a.qualitySafeguards || []).filter((s) => !(b.qualitySafeguards || []).includes(s)),
  ];
  return {
    ...a,
    ...b,
    escalateQualitativeReview: escalate,
    qualitySafeguards: safeguards,
    reviewRoute: escalate ? b.reviewRoute || a.reviewRoute : b.reviewRoute || a.reviewRoute,
    softPruneDownstream: Boolean(a.softPruneDownstream) || Boolean(b.softPruneDownstream),
  };
}

function resolveCaptureImages(opts, intent) {
  const fromOpts = Array.isArray(opts.images) ? opts.images : [];
  const fromIntent = intent.capture
    ? [
        {
          name: "capture",
          format: intent.capture.format || "png",
          data_base64: intent.capture.data_base64 || intent.capture.base64,
        },
      ].filter((img) => typeof img.data_base64 === "string" && img.data_base64.length > 0)
    : [];
  return [...fromOpts, ...fromIntent].map((img) => ({
    name: img.name || "capture",
    format: img.format || "png",
    data_base64: img.data_base64,
  }));
}

function runDeterministicStep(step, ctx) {
  if (step.action === "route_policy_banner") {
    return {
      trace: {
        policy: {
          high_end:
            "original_design (short) | qualitative_review | human_interaction | design_review — never token-heavy feed",
          jev: "decision bulk including Box + images",
          cheap_llm: "feed generation for Jev inputs (OpenAI-compatible / Ollama)",
          deterministic: "scaffolds, hashing, gates, graph walk, offline feed fallback",
        },
      },
    };
  }
  if (step.action === "resolve_graph_node") {
    return {
      nodeId: ctx.nodeId,
      trace: { node: ctx.run.node, graphNodes: ctx.graph.nodeCount },
    };
  }
  if (step.action === "apply_reuse_and_optimize") {
    return {
      reuse: ctx.lastReuse,
      optimizer: ctx.optimizer,
      trace: {
        tokenBudgetMultiplier: ctx.optimizer?.tokenBudgetMultiplier,
        pruneQuestionKeys: ctx.optimizer?.pruneQuestionKeys,
        reuseSafeguards: ctx.lastReuse?.qualitySafeguards || [],
      },
    };
  }
  return { trace: { action: step.action, note: "noop" } };
}

function decideAnswers(answers, step) {
  const out = [];
  for (const [key, ans] of Object.entries(answers || {})) {
    if (!ans || typeof ans !== "object") continue;
    let decided;
    // clone_risk Noul is inverted: high = bad (deny art spend / escalate).
    if (key === "clone_risk" && ans.type === "noul") {
      const gate = noveltyGateFromCloneNoul(ans.noul);
      decided = {
        outcome: gate.outcome,
        confidence: ans.confidence ?? Math.abs(0.5 - ans.noul) * 2,
        proposal: { noul: ans.noul, reason: gate.reason },
        reason: gate.reason,
      };
    } else if (ans.type === "noul") decided = decideFromNoul(ans.noul, step.gate);
    else if (ans.type === "choice") decided = decideFromChoice(ans.choice, ans.confidence, step.gate);
    else if (ans.type === "score") decided = decideFromScore(ans.score, ans.confidence, { thresholds: step.gate });
    else if (ans.type === "box") decided = decideFromBox(ans.box, ans.confidence);
    else continue;
    out.push({ key, type: ans.type, ...decided });
  }
  return out;
}
