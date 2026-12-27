/**
 * Novelty steering for the 1024-node design graph and Jev feeds.
 * Always prefer novel variants or complete breaks from stock games / pop culture.
 */
import { createRng } from "./seeded-rng.mjs";

/** Saturated default cells on the first graph — de-prioritize unless user pins them. */
export const SATURATED_CELLS = [
  { gameplay: "action_roguelite", aesthetics: "lowpoly_stylized", features: "procedural_runs" },
  { gameplay: "survivors_horde", aesthetics: "pixel_crisp", features: "procedural_runs" },
  { gameplay: "cozy_farming", aesthetics: "cozy_soft", features: "solo_campaign" },
  { gameplay: "fps_tps", aesthetics: "pbr_grounded", features: "online_multiplayer" },
  { gameplay: "card_deckbuilder", aesthetics: "pixel_crisp", features: "procedural_runs" },
  { gameplay: "tower_defense", aesthetics: "lowpoly_stylized", features: "solo_campaign" },
];

/** Language that usually means “clone this franchise / trope sandwich”. */
export const CLONE_RISK_PATTERNS = [
  /\b(like|clone of|copy of|remake of|inspired by)\s+(zelda|souls|elden|minecraft|fortnite|roblox|pokemon|mario|zelda|stardew|hades|vampire survivors|among us|genshin|warzone)\b/i,
  /\b(soulslike|souls[- ]like|metroidvania but|rpg maker|asset flip)\b/i,
  /\b(same as|exactly like|reskin of)\b/i,
  /\b(marvel|disney|star wars|harry potter|lord of the rings|pokemon)\b/i,
];

export const TROPE_MARKERS = [
  /\b(chosen one|isekai|loot rarity|xp gems?|battle pass|daily login|bonfire|parry frames only)\b/i,
  /\b(evil corporation|dark fantasy kingdom|silent protagonist|lore tablets)\b/i,
];

/**
 * @param {string} text
 * @returns {{ cloneRisk: number, tropeHits: string[], reasons: string[] }}
 */
export function assessNoveltyRisk(text) {
  const src = String(text || "");
  const reasons = [];
  const tropeHits = [];
  let cloneRisk = 0;

  for (const re of CLONE_RISK_PATTERNS) {
    const m = src.match(re);
    if (m) {
      cloneRisk = Math.max(cloneRisk, 0.85);
      reasons.push(`clone_pattern:${m[0]}`);
    }
  }
  for (const re of TROPE_MARKERS) {
    const m = src.match(re);
    if (m) {
      cloneRisk = Math.max(cloneRisk, 0.55);
      tropeHits.push(m[0]);
      reasons.push(`trope:${m[0]}`);
    }
  }
  if (!src.trim() || /^(make me a game|a game|something fun)\b/i.test(src.trim())) {
    cloneRisk = Math.max(cloneRisk, 0.35);
    reasons.push("open_prompt_needs_novel_pitch");
  }
  return { cloneRisk, tropeHits, reasons };
}

export function isSaturatedNode(label) {
  return SATURATED_CELLS.some(
    (c) =>
      c.gameplay === label.gameplay &&
      c.aesthetics === label.aesthetics &&
      c.features === label.features,
  );
}

/**
 * Reweight graph edges: boost fractal / cross-cluster moves; demote saturated targets.
 * @param {Array<{ to: number, weight: number, via: string }>} edges
 * @param {(id: number) => object} nodeLabel
 * @param {object} [opts]
 * @param {number} [opts.noveltyPressure] 0..1
 */
export function biasEdgesForNovelty(edges, nodeLabel, opts = {}) {
  const pressure = opts.noveltyPressure ?? 0.7;
  return edges.map((e) => {
    const label = nodeLabel(e.to);
    let w = e.weight;
    if (isSaturatedNode(label)) w *= 1 - 0.55 * pressure;
    if (String(e.via).startsWith("fractal:")) w *= 1 + 0.45 * pressure;
    if (String(e.via).includes("reshape")) w *= 1 + 0.2 * pressure;
    // Mild aesthetic–gameplay mismatch bonus (unexpected pairing).
    if (unexpectedPair(label)) w *= 1 + 0.25 * pressure;
    return { ...e, weight: Math.max(0.01, w), noveltyBiased: true };
  });
}

function unexpectedPair(label) {
  const odd = [
    ["cozy_farming", "neon_synth"],
    ["cozy_farming", "noir_high_contrast"],
    ["arcade_racer", "handpainted_painterly"],
    ["stealth_chase", "abstract_procedural"],
    ["sports_sim", "noir_high_contrast"],
    ["boss_rush", "cozy_soft"],
    ["tower_defense", "pixel_crisp"],
    ["rhythm", "pbr_grounded"],
  ];
  return odd.some(([g, a]) => label.gameplay === g && label.aesthetics === a);
}

/**
 * Pick a less-saturated start node for open briefs (deterministic from seed + intent).
 * @param {import('./branching-graph.mjs').createBranchingGraph extends Function} graph
 * @param {string} seed
 * @param {string} intent
 */
export function preferNovelStart(graph, seed, intent) {
  const risk = assessNoveltyRisk(intent);
  if (risk.cloneRisk < 0.3) {
    // Still avoid the most saturated default when possible.
  }
  const rng = createRng(`${seed}::novelty-start::${intent}`);
  const candidates = [];
  for (let i = 0; i < 48; i++) {
    const id = Math.floor(rng() * graph.nodeCount);
    const label = graph.nodeLabel(id);
    if (!isSaturatedNode(label)) candidates.push(id);
  }
  if (!candidates.length) return graph.encode(0, 0, 0);
  return candidates[Math.floor(rng() * candidates.length)];
}

/**
 * Extra System One questions that force novelty judgment.
 * @param {object} ctx
 */
export function noveltyQuestionPack(ctx = {}) {
  const risk = assessNoveltyRisk([ctx.intent, ctx.innovation, ctx.focus].filter(Boolean).join(" | "));
  return {
    risk,
    stateExtras: {
      novelty_rule: "Prefer novel variants or complete breaks from existing games and pop culture.",
      clone_risk_hints: risk.reasons,
      trope_hits: risk.tropeHits,
      saturated_cells_avoid: SATURATED_CELLS,
    },
    questions: {
      clone_risk: {
        type: "noul",
        instructions:
          "Is this pitch mostly a reskin, franchise homage, or stock trope sandwich of an existing game or pop-culture property?",
        criteria: {
          true: "Clearly derivative of a named IP, genre clone, or unaltered trope stack.",
          false: "Novel variant or complete break with a distinct fantasy and failure grammar.",
        },
      },
      novelty_path: {
        type: "choice",
        instructions: "Which novelty path should the studio commit to?",
        criteria: {
          novel_variant: "Keep one genre verb; invert at least two staples.",
          complete_break: "Refuse the cluster's expected win condition.",
          hostile_homage: "Look familiar for ~10s, then reveal a different contract.",
        },
      },
      break_strength: {
        type: "score",
        instructions: "How far does this design break from stock genre and pop-culture expectations?",
        criteria: ["Stock clone", "Light twist", "Clear break", "Hostile or unprecedented"],
      },
    },
  };
}

/**
 * Gate helper: treat high clone_risk noul as deny/ask_human for art spend.
 * @param {number} noul
 */
export function noveltyGateFromCloneNoul(noul) {
  // High noul = high clone risk → do not auto-act toward production art.
  if (noul >= 0.7) return { outcome: "deny", reason: "clone_risk_high" };
  if (noul >= 0.45) return { outcome: "ask_human", reason: "clone_risk_mid" };
  return { outcome: "act", reason: "novelty_ok" };
}
