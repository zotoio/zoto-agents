/**
 * Route work by role:
 * - high-end: original design authorship + qualitative / human-interaction review
 *   (short prompts only — never token-heavy feed generation)
 * - cheap LLM: Jev feed candidates / rubrics / compression
 * - Jev: bulk decisions including Box + images
 * - deterministic: scaffolds, gates, hashing
 */

/** @typedef {"high_end" | "cheap_llm" | "jev" | "deterministic"} ModelTier */

/**
 * @typedef {object} RouteDecision
 * @property {ModelTier} tier
 * @property {string} reason
 * @property {string} [suggestedModel]
 * @property {boolean} allowSpend
 * @property {boolean} [tokenHeavy]
 */

/** True high-end family names — exclude cheap gpt-5.x-nano / luna variants. */
const HIGH_END_HINT =
  /opus|astra|claude-opus|claude-fable|o3\b|gpt-5(?![\w.-]*(?:nano|luna|mini|flash))|gemini-.*-(ultra|pro)|muse-wonder|sonnet-4|reasoning/i;

const CHEAP_OVERRIDE =
  /nano|luna|mini|flash|haiku|sonnet-3|composer-2|gemma|llama|mistral|qwen|phi\b/i;

/** Roles that may use Opus / Astra / other high-end models. */
export const HIGH_END_ROLES = new Set([
  "original_design",
  "design",
  "qualitative_review",
  "human_interaction",
  "design_review",
]);

/** Roles that must never burn high-end context windows. */
export const TOKEN_HEAVY_ROLES = new Set([
  "feed_generation",
  "candidate_gen",
  "rubric_draft",
  "state_compress",
  "bulk_summarize",
  "asset_batch",
]);

/** Roles owned by Jev System One. */
export const JEV_ROLES = new Set([
  "decision",
  "gate",
  "noul",
  "choice",
  "score",
  "box",
  "stage_gate",
  "skill_select",
  "visual_qa",
]);

/**
 * @param {string} [requested]
 */
export function looksHighEndModel(requested) {
  const m = String(requested || "");
  if (!m) return false;
  if (CHEAP_OVERRIDE.test(m) && !/opus|astra|claude-opus|claude-fable|o3\b/i.test(m)) {
    return false;
  }
  return HIGH_END_HINT.test(m);
}

/**
 * @param {object} input
 * @param {string} input.role
 * @param {string} [input.requestedModel]
 * @param {boolean} [input.tokenHeavy]
 * @param {boolean} [input.needsImages]
 */
export function routeModel(input) {
  const role = String(input.role || "decision");
  const requested = input.requestedModel || "";
  const looksHighEnd = looksHighEndModel(requested);

  if (HIGH_END_ROLES.has(role)) {
    return {
      tier: "high_end",
      reason:
        role === "original_design" || role === "design"
          ? `Role ${role} is high-end original design authorship (short prompts only — not token-heavy feed).`
          : `Role ${role} is reserved for design / qualitative human-interaction review.`,
      suggestedModel: requested || "high-end-design",
      allowSpend: true,
      tokenHeavy: false,
    };
  }

  if (TOKEN_HEAVY_ROLES.has(role) || input.tokenHeavy) {
    if (looksHighEnd) {
      return {
        tier: "cheap_llm",
        reason: `Refused high-end model for token-heavy role ${role}; use cheap LLM or deterministic feed.`,
        suggestedModel: "cheap-feed",
        allowSpend: true,
        tokenHeavy: true,
      };
    }
    return {
      tier: "cheap_llm",
      reason: `Role ${role} is token-heavy — generate Jev feed with a cheap model.`,
      suggestedModel: requested || "cheap-feed",
      allowSpend: true,
      tokenHeavy: true,
    };
  }

  if (JEV_ROLES.has(role) || input.needsImages) {
    return {
      tier: "jev",
      reason: `Role ${role} is a System One decision${input.needsImages ? " (images/Box)" : ""}.`,
      suggestedModel: input.needsImages ? "jev-1.14.0" : "jev-latest",
      allowSpend: true,
      tokenHeavy: false,
    };
  }

  if (looksHighEnd) {
    return {
      tier: "deterministic",
      reason: `High-end model requested for non-design/review role ${role}; fall back to deterministic code.`,
      suggestedModel: "code",
      allowSpend: false,
      tokenHeavy: false,
    };
  }

  return {
    tier: "deterministic",
    reason: `Role ${role} runs as deterministic code.`,
    suggestedModel: "code",
    allowSpend: false,
    tokenHeavy: false,
  };
}

/**
 * Guard: throw if a caller tries to assign Opus/Astra to token-heavy work.
 * @param {string} role
 * @param {string} [model]
 */
export function assertModelPolicy(role, model) {
  const decision = routeModel({ role, requestedModel: model, tokenHeavy: TOKEN_HEAVY_ROLES.has(role) });
  if (looksHighEndModel(model) && decision.tier !== "high_end") {
    const err = new Error(
      `Model policy: ${model} cannot run role "${role}" (${decision.reason})`,
    );
    err.code = "MODEL_POLICY";
    err.route = decision;
    throw err;
  }
  return decision;
}
