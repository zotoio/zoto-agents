/**
 * Unconventional metric / rubric reuse — keep quality safeguards.
 *
 * Signals are repurposed beyond their original purpose while hard gates still apply:
 * - Score (innovation fit) → token budget multiplier + skill-load priority weight
 * - Box confidence → focus crop AND attention tax (fewer concurrent questions)
 * - Choice entropy → escalate to high-end qualitative review when too uncertain
 * - Noul phase_ready → soft-prune downstream chain edges when low (still ask_human on deny)
 */
import { choiceEntropy, noulConfidence, BOX_MIN_CONF } from "./gates.mjs";
import { routeModel } from "./model-router.mjs";

/**
 * @param {object} answers System One answers map
 * @param {object} [ctx]
 */
export function deriveReuseSignals(answers, ctx = {}) {
  const signals = {
    tokenBudgetMultiplier: 1,
    skillPriorityBoost: {},
    attentionTax: 0,
    focusBox: null,
    escalateQualitativeReview: false,
    softPruneDownstream: false,
    qualitySafeguards: [],
  };

  for (const [key, ans] of Object.entries(answers || {})) {
    if (!ans || typeof ans !== "object") continue;

    if (ans.type === "score" && typeof ans.score === "number") {
      // Original: rubric score. Reuse: budget + priority.
      signals.tokenBudgetMultiplier = clamp(0.75 + ans.score * 0.2, 0.75, 1.35);
      signals.skillPriorityBoost[key] = ans.score;
      if ((ans.confidence ?? 1) < 0.5) {
        signals.qualitySafeguards.push(`score:${key}:low_confidence`);
      }
      // Low break_strength / innovation_fit → stock clone; escalate qualitative review.
      if ((key.includes("break") || key.includes("innovation")) && ans.score < 1.5) {
        signals.escalateQualitativeReview = true;
        signals.qualitySafeguards.push(`score:${key}:stock_or_weak_break`);
      }
    }

    if (ans.type === "box" && ans.box) {
      const conf = ans.confidence == null ? 0 : Number(ans.confidence);
      signals.focusBox = { ...ans.box, confidence: conf, key };
      // Reuse: attention tax scales with confidence (high confidence focus → spend less elsewhere).
      signals.attentionTax = conf >= BOX_MIN_CONF ? conf * 0.4 : 0;
      if (conf < BOX_MIN_CONF) {
        signals.qualitySafeguards.push(`box:${key}:below_BOX_MIN_CONF`);
        signals.focusBox = null; // safeguard: do not crop on weak boxes
      }
    }

    if (ans.type === "choice") {
      const h = choiceEntropy(ans.probabilities || {});
      if (h >= 1.5 || (ans.confidence ?? 0) < 0.55) {
        signals.escalateQualitativeReview = true;
        signals.qualitySafeguards.push(`choice:${key}:high_entropy_or_low_conf`);
      }
      if (ans.choice) {
        signals.skillPriorityBoost[ans.choice] = (signals.skillPriorityBoost[ans.choice] || 0) + (ans.confidence || 0);
      }
    }

    if (ans.type === "noul") {
      const conf = noulConfidence(ans.noul);
      const yes = ans.noul >= 0.5;
      if (key.includes("ready") || key.includes("phase")) {
        if (!yes || conf < 0.6) {
          signals.softPruneDownstream = true;
          signals.qualitySafeguards.push(`noul:${key}:not_ready`);
        }
      }
      // High clone_risk Noul = derivative pitch → escalate; soft-prune art spend path.
      if (key.includes("clone")) {
        if (ans.noul >= 0.45) {
          signals.escalateQualitativeReview = true;
          signals.softPruneDownstream = true;
          signals.qualitySafeguards.push(`noul:${key}:clone_risk`);
        }
      }
    }
  }

  if (signals.escalateQualitativeReview) {
    signals.reviewRoute = routeModel({
      role: "qualitative_review",
      requestedModel: ctx.preferredReviewModel || "opus",
    });
  }

  // Attention tax reduces recommended max questions in the next batch.
  signals.maxQuestionsHint = Math.max(1, Math.round(8 * (1 - signals.attentionTax) * signals.tokenBudgetMultiplier));

  return signals;
}

function clamp(n, lo, hi) {
  return Math.max(lo, Math.min(hi, n));
}
