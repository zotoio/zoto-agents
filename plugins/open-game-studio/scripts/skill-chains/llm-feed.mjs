/**
 * LLM feed layer: generates the candidates / questions / rubrics / compressed state
 * that Jev consumes.
 *
 * Modes:
 *   - deterministic — offline/test templates (always available)
 *   - llm / auto — built-in OpenAI-compatible / Ollama adapter (+ optional inject)
 *
 * Feeds are cached by fingerprint so replays stay deterministic. High-end models
 * must NOT run token-heavy feed roles (enforced via model-router); use
 * `original_design` for short design authorship instead.
 */
import { assertModelPolicy, routeModel } from "./model-router.mjs";
import { neighborsAsChoiceCriteria } from "./branching-graph.mjs";
import { fingerprint } from "./hash.mjs";
import { noveltyQuestionPack } from "./novelty-steer.mjs";
import { resolveLlmConfig } from "./llm-config.mjs";
import { createLlmAdapter } from "./llm-adapter.mjs";
import { createFeedCache, feedCacheKey } from "./feed-cache.mjs";

/**
 * @typedef {object} FeedContext
 * @property {string} intent user intent / brief snippet
 * @property {string} [innovation] what is novel about this game
 * @property {string} [focus] current focus axis
 * @property {object} [brief] optional game-brief fields
 * @property {object} [design] optional high-end original design seed
 * @property {ReturnType<import('./branching-graph.mjs').createBranchingGraph>} [graph]
 * @property {number} [nodeId]
 * @property {object} [memory] token-optimizer / evolution memory slice
 */

/**
 * @param {object} [opts]
 * @param {ReturnType<typeof resolveLlmConfig>} [opts.config]
 * @param {ReturnType<typeof createLlmAdapter>} [opts.adapter]
 * @param {ReturnType<typeof createFeedCache>} [opts.cache]
 * @param {typeof fetch} [opts.fetchImpl]
 * @param {(prompt: object) => Promise<object>|object} [opts.generate] inject override
 */
export function createFeedGenerator(opts = {}) {
  const config = opts.config || resolveLlmConfig();
  const adapter = opts.adapter || createLlmAdapter({ config, fetchImpl: opts.fetchImpl });
  const cache = opts.cache || createFeedCache(config.cachePath);
  const inject = opts.generate || null;

  /**
   * @param {FeedContext} ctx
   * @param {object} stepDef
   * @param {object} [callOpts]
   */
  async function generate(ctx, stepDef, callOpts = {}) {
    return generateJevFeed(ctx, stepDef, {
      ...callOpts,
      config,
      adapter,
      cache,
      generate: callOpts.generate || inject,
    });
  }

  return { config, adapter, cache, generate };
}

/**
 * Build a System One question pack for a chain step.
 * @param {FeedContext} ctx
 * @param {object} stepDef chain step definition
 * @param {object} [opts]
 * @param {(prompt: object) => Promise<object>|object} [opts.generate] injectable override
 * @param {string} [opts.model] feed model (must be cheap / not high-end)
 * @param {string} [opts.mode] auto | llm | deterministic
 * @param {ReturnType<typeof resolveLlmConfig>} [opts.config]
 * @param {ReturnType<typeof createLlmAdapter>} [opts.adapter]
 * @param {ReturnType<typeof createFeedCache>} [opts.cache]
 * @param {boolean} [opts.forceDeterministic]
 */
export async function generateJevFeed(ctx, stepDef, opts = {}) {
  const role = stepDef.feedRole || "feed_generation";
  const config = opts.config || resolveLlmConfig({ mode: opts.mode, feedModel: opts.model });
  const requestedModel = opts.model || config.feedModel;
  const route = routeModel({ role, requestedModel, tokenHeavy: true });
  if (requestedModel) assertModelPolicy(role, requestedModel);

  const base = buildDeterministicFeed(ctx, stepDef);
  const draftFingerprint = fingerprint(base);
  const mode = opts.forceDeterministic
    ? "deterministic"
    : opts.mode || config.mode || "auto";

  const useLlm =
    Boolean(opts.generate) ||
    (mode === "llm" && config.liveReady) ||
    (mode === "auto" && config.liveReady);

  if (!useLlm || mode === "deterministic") {
    return {
      ...base,
      route,
      source: "deterministic_feed",
      feedFingerprint: draftFingerprint,
      usage: { input_tokens: 0, output_tokens: 0 },
      cache: null,
    };
  }

  const cache = opts.cache || createFeedCache(config.cachePath);
  const cacheKey = feedCacheKey({
    provider: config.provider,
    model: requestedModel,
    role,
    stepId: stepDef.id,
    jevKind: stepDef.jevKind,
    draftFingerprint,
    intent: ctx.intent,
    innovation: ctx.innovation,
    focus: ctx.focus,
  });

  const hit = cache.get(cacheKey);
  if (hit) {
    return {
      state: hit.state,
      questions: hit.questions,
      assets: base.assets,
      route,
      source: "llm_feed_cache",
      feedFingerprint: fingerprint({ state: hit.state, questions: hit.questions }),
      usage: hit.usage || { input_tokens: 0, output_tokens: 0 },
      model: hit.model,
      cache: "hit",
      cacheKey,
    };
  }

  let refined;
  let usage = { input_tokens: 0, output_tokens: 0 };
  let modelUsed = requestedModel;
  let source = "cheap_llm_feed";

  if (opts.generate) {
    refined = await opts.generate({
      role,
      route,
      intent: ctx.intent,
      innovation: ctx.innovation,
      focus: ctx.focus,
      step: stepDef,
      draft: base,
    });
    usage = refined.usage || usage;
    modelUsed = refined.model || modelUsed;
    source = "injected_llm_feed";
  } else {
    const adapter = opts.adapter || createLlmAdapter({ config });
    const llmResult = await refineFeedWithAdapter(adapter, {
      model: requestedModel,
      ctx,
      stepDef,
      draft: base,
      maxTokens: budgetMaxTokens(ctx.memory),
    });
    refined = llmResult.refined;
    usage = llmResult.usage;
    modelUsed = llmResult.model;
    source = `llm_feed:${config.provider}`;
  }

  const state = refined.state || base.state;
  const questions = refined.questions || base.questions;
  cache.set(cacheKey, { state, questions, usage, model: modelUsed, source });

  return {
    ...base,
    state,
    questions,
    route,
    source,
    feedFingerprint: fingerprint({ state, questions }),
    usage,
    model: modelUsed,
    cache: "miss_recorded",
    cacheKey,
  };
}

/**
 * Short high-end original design call — authorship, not token-heavy feed.
 * Returns compact design seed fields for feed state / brief.
 * @param {object} ctx
 * @param {object} [opts]
 */
export async function generateOriginalDesign(ctx, opts = {}) {
  const config = opts.config || resolveLlmConfig({ designModel: opts.model });
  const model = opts.model || config.designModel;
  const role = "original_design";
  assertModelPolicy(role, model);
  const route = routeModel({ role, requestedModel: model, tokenHeavy: false });

  const cache = opts.cache || createFeedCache(config.cachePath);
  const cacheKey = feedCacheKey({
    provider: config.provider,
    model,
    role,
    stepId: "original_design",
    jevKind: "design",
    draftFingerprint: fingerprint({
      intent: ctx.intent,
      innovation: ctx.innovation,
      focus: ctx.focus,
    }),
    intent: ctx.intent,
    innovation: ctx.innovation,
    focus: ctx.focus,
  });

  const hit = cache.get(cacheKey);
  if (hit?.state?.design) {
    return {
      design: hit.state.design,
      route,
      source: "design_cache",
      usage: hit.usage || { input_tokens: 0, output_tokens: 0 },
      model: hit.model || model,
      cache: "hit",
      cacheKey,
    };
  }

  if (opts.forceDeterministic || config.mode === "deterministic" || (!opts.generate && config.provider === "off")) {
    const design = deterministicDesignSeed(ctx);
    return {
      design,
      route,
      source: "deterministic_design",
      usage: { input_tokens: 0, output_tokens: 0 },
      model: "code",
      cache: null,
    };
  }

  let design;
  let usage = { input_tokens: 0, output_tokens: 0 };
  let modelUsed = model;

  if (opts.generate) {
    const out = await opts.generate({ role, route, intent: ctx.intent, innovation: ctx.innovation, focus: ctx.focus });
    design = out.design || out;
    usage = out.usage || usage;
    modelUsed = out.model || modelUsed;
  } else {
    const adapter = opts.adapter || createLlmAdapter({ config });
    const result = await adapter.chatJson({
      model,
      maxTokens: 384,
      temperature: 0.4,
      messages: [
        {
          role: "system",
          content:
            "You are a game design author. Produce ORIGINAL design — novel variant or complete break from existing games and pop culture. Never clone named IPs. Reply JSON only. Keep every string short.",
        },
        {
          role: "user",
          content: JSON.stringify({
            intent: ctx.intent,
            innovation: ctx.innovation,
            focus: ctx.focus,
            schema: {
              novelty_path: "novel_variant|complete_break|hostile_homage",
              player_promise: "one sentence",
              core_verb: "primary verb",
              inverted_staples: ["two staples inverted"],
              failure_grammar: "how failure works differently",
              first_30s_unfamiliar: "controls|goal|tone note",
            },
          }),
        },
      ],
    });
    design = normalizeDesign(result.json, ctx);
    usage = result.usage;
    modelUsed = result.model;
  }

  cache.set(cacheKey, {
    state: { design },
    questions: {},
    usage,
    model: modelUsed,
    source: "original_design",
  });

  return {
    design,
    route,
    source: `original_design:${config.provider}`,
    usage,
    model: modelUsed,
    cache: "miss_recorded",
    cacheKey,
  };
}

async function refineFeedWithAdapter(adapter, { model, ctx, stepDef, draft, maxTokens }) {
  const result = await adapter.chatJson({
    model,
    maxTokens: maxTokens ?? 900,
    temperature: 0.25,
    messages: [
      {
        role: "system",
        content:
          "You author Jev System One feeds only. Return JSON { state, questions }. Preserve question types (noul|choice|score|box). Prefer novelty-first wording. Do not invent Box coords. Keep instructions concise.",
      },
      {
        role: "user",
        content: JSON.stringify({
          intent: ctx.intent,
          innovation: ctx.innovation,
          focus: ctx.focus,
          design: ctx.design || null,
          step: { id: stepDef.id, jevKind: stepDef.jevKind, instructions: stepDef.instructions },
          draft,
          novelty_rule: "Prefer novel variants or complete breaks from existing games and pop culture.",
        }),
      },
    ],
  });

  const refined = {
    state: mergeState(draft.state, result.json.state),
    questions: mergeQuestions(draft.questions, result.json.questions),
  };
  return { refined, usage: result.usage, model: result.model };
}

function mergeState(base, overlay) {
  if (!overlay || typeof overlay !== "object") return base;
  return { ...base, ...overlay, novelty_rule: base.novelty_rule || overlay.novelty_rule };
}

function mergeQuestions(base, overlay) {
  if (!overlay || typeof overlay !== "object") return base;
  const out = { ...base };
  for (const [key, q] of Object.entries(overlay)) {
    if (!q || typeof q !== "object") continue;
    const prev = base[key];
    if (!prev) {
      // Only keep known keys from draft to avoid unbounded feed growth.
      continue;
    }
    out[key] = {
      ...prev,
      ...q,
      type: prev.type,
      criteria: q.criteria || prev.criteria,
    };
  }
  return out;
}

function budgetMaxTokens(memory) {
  const mult = memory?.tokenBudgetMultiplier ?? 1;
  return Math.round(clamp(700 * mult, 400, 1100));
}

function deterministicDesignSeed(ctx) {
  return normalizeDesign(
    {
      novelty_path: "novel_variant",
      player_promise: ctx.innovation
        ? `You pursue ${ctx.innovation} through play that refuses stock genre clones.`
        : "You invent a fresh fantasy from one clear verb.",
      core_verb: "invent",
      inverted_staples: ["stock win condition", "named-IP costume"],
      failure_grammar: "Failure teaches a new rule, not a longer grind.",
      first_30s_unfamiliar: "goal",
    },
    ctx,
  );
}

function normalizeDesign(raw, ctx) {
  const d = raw && typeof raw === "object" ? raw : {};
  return {
    novelty_path: d.novelty_path || "novel_variant",
    player_promise: String(d.player_promise || ctx.innovation || "A distinctive play fantasy").slice(0, 240),
    core_verb: String(d.core_verb || "play").slice(0, 40),
    inverted_staples: Array.isArray(d.inverted_staples)
      ? d.inverted_staples.map((s) => String(s).slice(0, 80)).slice(0, 4)
      : ["stock trope sandwich"],
    failure_grammar: String(d.failure_grammar || "readable cost + fast retry").slice(0, 160),
    first_30s_unfamiliar: String(d.first_30s_unfamiliar || "tone").slice(0, 40),
  };
}

export function buildDeterministicFeed(ctx, stepDef) {
  const intent = ctx.intent || "unspecified game";
  const innovation = ctx.innovation || "none stated";
  const focus = ctx.focus || "core loop";
  const kind = stepDef.jevKind || "choice";

  const novelty = noveltyQuestionPack({ intent, innovation, focus });
  const state = {
    intent,
    innovation,
    focus,
    rigor: ctx.brief?.rigor || "minimal",
    player_promise: ctx.brief?.playerPromise || ctx.design?.player_promise || null,
    design: ctx.design || null,
    node: ctx.graph && ctx.nodeId != null ? ctx.graph.nodeLabel(ctx.nodeId) : null,
    memory_hints: compressMemoryHints(ctx.memory),
    ...novelty.stateExtras,
  };

  /** @type {Record<string, object>} */
  let questions = {};

  if (kind === "novelty_gate") {
    questions = { ...novelty.questions };
  } else if (kind === "skill_select" || kind === "choice") {
    const criteria =
      stepDef.criteria ||
      (ctx.graph && ctx.nodeId != null
        ? neighborsAsChoiceCriteria(ctx.graph, ctx.nodeId, stepDef.choiceLimit || 6).criteria
        : defaultSkillCriteria(stepDef));
    questions = {
      [stepDef.answerKey || "select"]: {
        type: "choice",
        instructions:
          stepDef.instructions ||
          `Given intent, innovation, and focus, which option best advances a novel variant or complete break (never a stock clone or pop-culture reskin)?`,
        criteria,
      },
    };
  } else if (kind === "score") {
    questions = {
      [stepDef.answerKey || "score"]: {
        type: "score",
        instructions:
          stepDef.instructions ||
          `Score distinctive break from stock genre and pop culture (also reused as token budget multiplier).`,
        criteria: stepDef.scoreCriteria || [
          "Stock clone",
          "Light twist",
          "Clear break",
          "Hostile or unprecedented",
        ],
      },
    };
  } else if (kind === "noul") {
    questions = {
      [stepDef.answerKey || "ready"]: {
        type: "noul",
        instructions:
          stepDef.instructions ||
          `Is the current phase ready to advance given the brief and evidence so far?`,
        criteria: stepDef.noulCriteria || {
          true: "Evidence and brief gates for this phase are met.",
          false: "Material gaps remain before advancing.",
        },
      },
    };
  } else if (kind === "box" || kind === "visual_qa") {
    questions = {
      subject_present: {
        type: "noul",
        instructions: stepDef.presenceInstructions || "Is the focus subject clearly visible in `capture`?",
      },
      [stepDef.answerKey || "focus_box"]: {
        type: "box",
        instructions: stepDef.instructions || "the region of `capture` that most needs lookdev attention given `focus`",
      },
    };
  } else if (kind === "batch_stage_gate") {
    questions = {
      phase_ready: {
        type: "noul",
        instructions: "Is this production stage ready to advance?",
        criteria: {
          true: "Stage exit criteria are met.",
          false: "Stage exit criteria are not met.",
        },
      },
      next_skill: {
        type: "choice",
        instructions: "Which specialist skill should load next?",
        criteria: stepDef.criteria || defaultSkillCriteria(stepDef),
      },
      innovation_fit: {
        type: "score",
        instructions: "How far does this slice break from stock genre and pop-culture expectations?",
        criteria: ["Stock clone", "Light twist", "Clear break", "Hostile or unprecedented"],
      },
      clone_risk: novelty.questions.clone_risk,
    };
  } else {
    questions = {
      check: {
        type: "noul",
        instructions: stepDef.instructions || "Does the state support continuing?",
      },
    };
  }

  if (ctx.memory?.pruneQuestionKeys?.length) {
    for (const key of ctx.memory.pruneQuestionKeys) {
      if (questions[key] && Object.keys(questions).length > 1) delete questions[key];
    }
  }

  return { state, questions, assets: stepDef.assets || undefined };
}

function defaultSkillCriteria(stepDef) {
  return (
    stepDef.criteria || {
      greybox_and_feel: "Prove fun in flat boxes before art",
      engine_3d_threejs: "Browser 3D world and lookdev",
      engine_2d_phaser: "Browser 2D / pixel maps",
      audio_and_music: "Adaptive soundtrack and musical SFX",
      package_and_ship: "QA evidence, intro video, packaging",
      other: "None of the listed skills",
    }
  );
}

function compressMemoryHints(memory) {
  if (!memory) return null;
  return {
    avg_input_tokens: memory.avgInputTokens ?? null,
    avg_feed_input_tokens: memory.avgFeedInputTokens ?? null,
    high_yield_questions: (memory.highYieldQuestions || []).slice(0, 5),
    low_yield_questions: (memory.lowYieldQuestions || []).slice(0, 5),
    preferred_nodes: (memory.preferredNodes || []).slice(0, 5),
  };
}

function clamp(n, lo, hi) {
  return Math.max(lo, Math.min(hi, n));
}
