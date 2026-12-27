/**
 * Organic token optimization from run feedback.
 * Tracks per-question yield (confidence × gate usefulness / tokens) and proposes
 * prune / compress / promote actions for the next chain evolution step.
 */
import { fingerprint } from "./hash.mjs";

/**
 * @typedef {object} QuestionStat
 * @property {number} calls
 * @property {number} totalConfidence
 * @property {number} totalInputTokens
 * @property {number} actCount
 * @property {number} askHumanCount
 */

/**
 * @typedef {object} OptimizerMemory
 * @property {string} version
 * @property {Record<string, QuestionStat>} questions
 * @property {number[]} preferredNodes
 * @property {string[]} highYieldQuestions
 * @property {string[]} lowYieldQuestions
 * @property {string[]} pruneQuestionKeys
 * @property {number} avgInputTokens
 * @property {number} runs
 * @property {number} tokenBudgetMultiplier
 */

export function emptyOptimizerMemory() {
  return {
    version: "1",
    questions: {},
    preferredNodes: [],
    highYieldQuestions: [],
    lowYieldQuestions: [],
    pruneQuestionKeys: [],
    avgInputTokens: 0,
    avgFeedInputTokens: 0,
    avgFeedOutputTokens: 0,
    feedRuns: 0,
    designRuns: 0,
    runs: 0,
    tokenBudgetMultiplier: 1,
  };
}

/**
 * Record actual LLM feed / design token usage for organic budget tuning.
 * @param {OptimizerMemory} memory
 * @param {{ input_tokens?: number, output_tokens?: number }} usage
 * @param {"feed"|"design"} [kind]
 */
export function recordFeedUsage(memory, usage, kind = "feed") {
  const next = structuredClone(memory?.questions ? memory : emptyOptimizerMemory());
  const input = Number(usage?.input_tokens) || 0;
  const output = Number(usage?.output_tokens) || 0;
  if (kind === "design") {
    next.designRuns = (next.designRuns || 0) + 1;
  } else {
    next.feedRuns = (next.feedRuns || 0) + 1;
    const n = next.feedRuns;
    next.avgFeedInputTokens =
      n === 1 ? input : next.avgFeedInputTokens + (input - next.avgFeedInputTokens) / n;
    next.avgFeedOutputTokens =
      n === 1 ? output : next.avgFeedOutputTokens + (output - next.avgFeedOutputTokens) / n;
    // Heavy feeds tighten the next budget slightly so prune/compress engage sooner.
    if (input > 1200) {
      next.tokenBudgetMultiplier = clamp((next.tokenBudgetMultiplier || 1) * 0.95, 0.75, 1.35);
    }
  }
  next.fingerprint = fingerprint({
    runs: next.runs,
    feedRuns: next.feedRuns,
    avgInputTokens: next.avgInputTokens,
    avgFeedInputTokens: next.avgFeedInputTokens,
    high: next.highYieldQuestions,
    low: next.lowYieldQuestions,
    mult: next.tokenBudgetMultiplier,
  });
  return next;
}

/**
 * @param {OptimizerMemory} memory
 * @param {object} feedback
 * @param {Array<{ key: string, confidence: number, outcome: string }>} feedback.answers
 * @param {{ input_tokens?: number, output_tokens?: number }} [feedback.usage]
 * @param {number} [feedback.nodeId]
 * @param {number} [feedback.innovationScore] unconventional: score reused as budget multiplier
 */
export function recordFeedback(memory, feedback) {
  const next = structuredClone(memory?.questions ? memory : emptyOptimizerMemory());
  const inputTokens = Number(feedback.usage?.input_tokens) || 0;
  const perQ = feedback.answers?.length ? inputTokens / feedback.answers.length : inputTokens;

  for (const ans of feedback.answers || []) {
    const st = next.questions[ans.key] || {
      calls: 0,
      totalConfidence: 0,
      totalInputTokens: 0,
      actCount: 0,
      askHumanCount: 0,
    };
    st.calls += 1;
    st.totalConfidence += Number(ans.confidence) || 0;
    st.totalInputTokens += perQ;
    if (ans.outcome === "act") st.actCount += 1;
    if (ans.outcome === "ask_human") st.askHumanCount += 1;
    next.questions[ans.key] = st;
  }

  next.runs += 1;
  next.avgInputTokens =
    next.runs === 1 ? inputTokens : next.avgInputTokens + (inputTokens - next.avgInputTokens) / next.runs;

  if (feedback.nodeId != null) {
    next.preferredNodes = uniquePush(next.preferredNodes, feedback.nodeId, 32);
  }

  // Unconventional: innovation Score → token budget multiplier (0.75..1.35).
  if (feedback.innovationScore != null) {
    const s = Number(feedback.innovationScore);
    next.tokenBudgetMultiplier = clamp(0.75 + s * 0.2, 0.75, 1.35);
  }

  const ranked = rankQuestions(next.questions);
  next.highYieldQuestions = ranked.filter((r) => r.yield >= 0.25).map((r) => r.key).slice(0, 12);
  next.lowYieldQuestions = ranked.filter((r) => r.yield < 0.12 && r.calls >= 2).map((r) => r.key).slice(0, 12);
  // Keep at least one question; prune only clearly low-yield keys seen often.
  next.pruneQuestionKeys = next.lowYieldQuestions.filter((k) => k !== "select" && k !== "phase_ready").slice(0, 4);

  next.fingerprint = fingerprint({
    runs: next.runs,
    avgInputTokens: next.avgInputTokens,
    high: next.highYieldQuestions,
    low: next.lowYieldQuestions,
    mult: next.tokenBudgetMultiplier,
  });
  return next;
}

function rankQuestions(questions) {
  return Object.entries(questions)
    .map(([key, st]) => {
      const avgConf = st.calls ? st.totalConfidence / st.calls : 0;
      const actRate = st.calls ? st.actCount / st.calls : 0;
      const tokens = st.calls ? st.totalInputTokens / st.calls : 1;
      const yieldScore = (avgConf * 0.5 + actRate * 0.5) / Math.max(0.25, Math.log10(10 + tokens));
      return { key, yield: yieldScore, calls: st.calls, avgConf, tokens };
    })
    .sort((a, b) => b.yield - a.yield);
}

/**
 * Propose state compression: drop nulls and verbose memory when budget is tight.
 * @param {object} state
 * @param {OptimizerMemory} memory
 */
export function compressState(state, memory) {
  const budget = memory?.tokenBudgetMultiplier ?? 1;
  const out = { ...state };
  if (budget < 0.9) {
    delete out.memory_hints;
    if (out.node) {
      out.node = {
        id: out.node.id,
        gameplay: out.node.gameplay,
        aesthetics: out.node.aesthetics,
        features: out.node.features,
      };
    }
  }
  for (const [k, v] of Object.entries(out)) {
    if (v == null) delete out[k];
  }
  return out;
}

function uniquePush(arr, value, max) {
  const next = [value, ...arr.filter((x) => x !== value)];
  return next.slice(0, max);
}

function clamp(n, lo, hi) {
  return Math.max(lo, Math.min(hi, n));
}
