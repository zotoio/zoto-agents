/**
 * Application-owned confidence gates. Jev proposes; code promotes.
 * Adapted from zotoio/jev-feature-demo confidence-gates patterns.
 */

/** @typedef {"act" | "ask_human" | "deny" | "abstain"} GateOutcome */

/**
 * @typedef {object} GateThresholds
 * @property {number} act
 * @property {number} askHuman
 * @property {number} deny
 */

/** @type {GateThresholds} */
export const DEFAULT_THRESHOLDS = { act: 0.85, askHuman: 0.6, deny: 0.4 };

/** Box act floor used by splat-explode / presentation sandbox (docs + scenarios). */
export const BOX_MIN_CONF = 0.3;

export function noulConfidence(noul) {
  return Math.max(Number(noul) || 0, 1 - (Number(noul) || 0));
}

/**
 * @param {number} confidence
 * @param {GateThresholds} [thresholds]
 * @returns {GateOutcome}
 */
export function routeByConfidence(confidence, thresholds = DEFAULT_THRESHOLDS) {
  const c = Number(confidence) || 0;
  if (c >= thresholds.act) return "act";
  if (c >= thresholds.askHuman) return "ask_human";
  if (c >= thresholds.deny) return "deny";
  return "abstain";
}

const GATE_ORDER = ["abstain", "deny", "ask_human", "act"];

export function capGateOutcome(current, maxAllowed) {
  return GATE_ORDER[Math.min(GATE_ORDER.indexOf(current), GATE_ORDER.indexOf(maxAllowed))];
}

/**
 * @param {number} noul
 * @param {GateThresholds} [thresholds]
 */
export function decideFromNoul(noul, thresholds) {
  const confidence = noulConfidence(noul);
  return {
    proposal: { noul, yes: noul >= 0.5 },
    confidence,
    outcome: routeByConfidence(confidence, thresholds),
  };
}

/**
 * @param {string} choice
 * @param {number} confidence
 * @param {GateThresholds} [thresholds]
 */
export function decideFromChoice(choice, confidence, thresholds) {
  return {
    proposal: { choice },
    confidence: Number(confidence) || 0,
    outcome: routeByConfidence(confidence, thresholds),
  };
}

/**
 * @param {number} score
 * @param {number} confidence
 * @param {{ thresholds?: GateThresholds, scoreBands?: Array<{ band: { min: number, max: number }, maxOutcome: GateOutcome }> }} [opts]
 */
export function decideFromScore(score, confidence, opts = {}) {
  let outcome = routeByConfidence(confidence, opts.thresholds);
  for (const policy of opts.scoreBands ?? []) {
    if (score >= policy.band.min && score <= policy.band.max) {
      outcome = capGateOutcome(outcome, policy.maxOutcome);
    }
  }
  return { proposal: { score }, confidence: Number(confidence) || 0, outcome };
}

/**
 * Box: act only when confidence >= BOX_MIN_CONF (or override).
 * @param {{ top: number, bottom: number, left: number, right: number }} box
 * @param {number | null | undefined} confidence
 * @param {number} [minConf]
 */
export function decideFromBox(box, confidence, minConf = BOX_MIN_CONF) {
  const c = confidence == null ? 0 : Number(confidence);
  const outcome = c >= minConf ? "act" : "abstain";
  return { proposal: { box }, confidence: c, outcome };
}

/**
 * Shannon entropy of a probability map (bits). High entropy → escalate qualitative review.
 * @param {Record<string, number>} probabilities
 */
export function choiceEntropy(probabilities) {
  const vals = Object.values(probabilities || {}).map(Number).filter((p) => p > 0);
  if (!vals.length) return 0;
  const sum = vals.reduce((a, b) => a + b, 0) || 1;
  let h = 0;
  for (const p of vals) {
    const q = p / sum;
    h -= q * Math.log2(q);
  }
  return h;
}

export function formatUsage(usage) {
  if (!usage) return "input=? output=?";
  return `input=${usage.input_tokens ?? "?"} output=${usage.output_tokens ?? "?"}`;
}
