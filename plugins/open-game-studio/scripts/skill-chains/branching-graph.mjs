/**
 * Multidimensional design graph: gameplay × aesthetics × features = 1024 nodes.
 *
 * - Deterministic from seed (mulberry32).
 * - Fractal clusters: power-of-two parent buckets per axis.
 * - Entropy-weighted edges: surprising same-cluster jumps cost more entropy.
 * - Human steering: pin / boost / suppress / reshape overlays without rewriting the base graph.
 *
 * Node id encoding: g * (A*F) + a * F + f  → 0..1023
 */
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { fingerprint, stableStringify } from "./hash.mjs";
import { createRng, weightedIndex } from "./seeded-rng.mjs";
import { choiceEntropy } from "./gates.mjs";
import { biasEdgesForNovelty } from "./novelty-steer.mjs";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DEFAULT_DIMS_PATH = path.join(__dirname, "dimensions.json");

/**
 * @typedef {object} HumanSteer
 * @property {number[]} [pins] preferred node ids
 * @property {Record<string, number>} [edgeBoost] "from->to" → multiplier (>=0)
 * @property {Record<string, number>} [edgeSuppress] "from->to" → multiplier in [0,1]
 * @property {number[]} [forbid] node ids blocked
 * @property {Partial<{gameplay:number,aesthetics:number,features:number}>} [reshapeBias] axis pull toward index
 */

/**
 * @param {object} [opts]
 * @param {string|number} [opts.seed]
 * @param {object} [opts.dimensions] override dimensions.json
 * @param {HumanSteer} [opts.steer]
 */
export function createBranchingGraph(opts = {}) {
  const dimensions = opts.dimensions || JSON.parse(readFileSync(DEFAULT_DIMS_PATH, "utf8"));
  const seed = opts.seed ?? "d20-graph-v1";
  const steer = normalizeSteer(opts.steer);
  const axes = dimensions.axes;
  const G = axes.gameplay.size;
  const A = axes.aesthetics.size;
  const F = axes.features.size;
  const nodeCount = G * A * F;
  if (nodeCount !== dimensions.targetNodes) {
    throw new Error(`dimensions targetNodes ${dimensions.targetNodes} != product ${nodeCount}`);
  }

  const rng = createRng(seed);
  // Precompute per-axis fractal noise so edge entropy is reproducible.
  const axisNoise = {
    gameplay: Float64Array.from({ length: G }, () => rng()),
    aesthetics: Float64Array.from({ length: A }, () => rng()),
    features: Float64Array.from({ length: F }, () => rng()),
  };

  const strideAF = A * F;
  const encode = (g, a, f) => g * strideAF + a * F + f;
  const decode = (id) => {
    const g = Math.floor(id / strideAF);
    const rem = id % strideAF;
    const a = Math.floor(rem / F);
    const f = rem % F;
    return { g, a, f, id };
  };

  function nodeLabel(id) {
    const { g, a, f } = decode(id);
    return {
      id,
      gameplay: axes.gameplay.values[g],
      aesthetics: axes.aesthetics.values[a],
      features: axes.features.values[f],
      coords: { gameplay: g, aesthetics: a, features: f },
      clusters: {
        gameplay: clusterPath(g, dimensions.fractal.clusterDepths.gameplay),
        aesthetics: clusterPath(a, dimensions.fractal.clusterDepths.aesthetics),
        features: clusterPath(f, dimensions.fractal.clusterDepths.features),
      },
    };
  }

  function isForbidden(id) {
    return steer.forbid.has(id);
  }

  /**
   * Fractal neighbors: same two axes, move ±radius on one axis within shared parent cluster,
   * plus cross-dimension "fractal jumps" to sibling clusters at each depth.
   */
  function neighbors(id) {
    if (isForbidden(id)) return [];
    const { g, a, f } = decode(id);
    /** @type {Map<number, { via: string, baseWeight: number }>} */
    const out = new Map();

    const add = (ng, na, nf, via, baseWeight) => {
      if (ng < 0 || ng >= G || na < 0 || na >= A || nf < 0 || nf >= F) return;
      const nid = encode(ng, na, nf);
      if (nid === id || isForbidden(nid)) return;
      const prev = out.get(nid);
      if (!prev || baseWeight > prev.baseWeight) out.set(nid, { via, baseWeight });
    };

    const radii = dimensions.fractal.neighborRadii;
    for (let d = -radii.gameplay; d <= radii.gameplay; d++) {
      if (!d) continue;
      if (sameCluster(g, g + d, dimensions.fractal.clusterDepths.gameplay, G)) {
        add(g + d, a, f, "gameplay", 1 - Math.abs(d) * 0.15);
      }
    }
    for (let d = -radii.aesthetics; d <= radii.aesthetics; d++) {
      if (!d) continue;
      if (sameCluster(a, a + d, dimensions.fractal.clusterDepths.aesthetics, A)) {
        add(g, a + d, f, "aesthetics", 1 - Math.abs(d) * 0.15);
      }
    }
    for (let d = -radii.features; d <= radii.features; d++) {
      if (!d) continue;
      if (sameCluster(f, f + d, dimensions.fractal.clusterDepths.features, F)) {
        add(g, a, f + d, "features", 1 - Math.abs(d) * 0.15);
      }
    }

    // Fractal sibling jumps: flip to the other half of the parent bucket at each depth.
    for (let depth = 1; depth <= dimensions.fractal.clusterDepths.gameplay; depth++) {
      const sib = fractalSibling(g, depth, G);
      if (sib !== g && sib >= 0 && sib < G) add(sib, a, f, `fractal:gameplay:d${depth}`, 0.55 / depth);
    }
    for (let depth = 1; depth <= dimensions.fractal.clusterDepths.aesthetics; depth++) {
      const sib = fractalSibling(a, depth, A);
      if (sib !== a && sib >= 0 && sib < A) add(g, sib, f, `fractal:aesthetics:d${depth}`, 0.55 / depth);
    }
    for (let depth = 1; depth <= dimensions.fractal.clusterDepths.features; depth++) {
      const sib = fractalSibling(f, depth, F);
      if (sib !== f && sib >= 0 && sib < F) add(g, a, sib, `fractal:features:d${depth}`, 0.55 / depth);
    }

    // Human reshape bias: soft pull toward preferred axis indices.
    if (steer.reshapeBias.gameplay != null) {
      add(clamp(steer.reshapeBias.gameplay, 0, G - 1), a, f, "steer:reshape:gameplay", 0.35);
    }
    if (steer.reshapeBias.aesthetics != null) {
      add(g, clamp(steer.reshapeBias.aesthetics, 0, A - 1), f, "steer:reshape:aesthetics", 0.35);
    }
    if (steer.reshapeBias.features != null) {
      add(g, a, clamp(steer.reshapeBias.features, 0, F - 1), "steer:reshape:features", 0.35);
    }

    // Pins always reachable as long-range human edges.
    for (const pin of steer.pins) {
      if (pin !== id && !isForbidden(pin)) {
        const cur = out.get(pin);
        const w = Math.max(cur?.baseWeight ?? 0, 0.9);
        out.set(pin, { via: cur?.via ? `${cur.via}+pin` : "steer:pin", baseWeight: w });
      }
    }

    return [...out.entries()].map(([to, meta]) => {
      const key = `${id}->${to}`;
      let weight = meta.baseWeight;
      weight *= entropyWeight(id, to, axisNoise, dimensions.fractal.entropyTemperature, decode);
      if (steer.edgeBoost[key] != null) weight *= Number(steer.edgeBoost[key]);
      if (steer.edgeSuppress[key] != null) weight *= Number(steer.edgeSuppress[key]);
      return { from: id, to, via: meta.via, weight: Math.max(0, weight) };
    });
  }

  /**
   * Walk one step using entropy-weighted edges. Reproducible given seed + path state.
   * @param {number} fromId
   * @param {object} [stepOpts]
   * @param {string|number} [stepOpts.stepSeed] mixes into path RNG
   * @param {Record<string, number>} [stepOpts.jevProbabilities] optional Choice probs to blend entropy
   */
  function step(fromId, stepOpts = {}) {
    let edges = neighbors(fromId).filter((e) => e.weight > 0);
    if (!edges.length) return { from: fromId, to: fromId, via: "dead-end", weight: 0, entropy: 0 };
    // Default: steer away from saturated genre/pop clones unless explicitly disabled.
    if (stepOpts.noveltySteer !== false) {
      edges = biasEdgesForNovelty(edges, nodeLabel, {
        noveltyPressure: stepOpts.noveltyPressure ?? 0.75,
      });
    }
    let weights = edges.map((e) => e.weight);
    if (stepOpts.jevProbabilities) {
      const h = choiceEntropy(stepOpts.jevProbabilities);
      // Higher Jev choice entropy → flatter branch distribution (explore); low → peakier (exploit).
      const temp = 0.5 + h;
      weights = weights.map((w) => Math.pow(w, 1 / temp));
    }
    const pathRng = createRng(`${seed}::${stepOpts.stepSeed ?? fromId}::${fromId}`);
    const idx = weightedIndex(pathRng, weights);
    const chosen = edges[idx];
    const probs = Object.fromEntries(edges.map((e, i) => [String(e.to), weights[i] / weights.reduce((a, b) => a + b, 0)]));
    return { ...chosen, entropy: choiceEntropy(probs), candidates: edges.length };
  }

  function walk(startId, steps, walkOpts = {}) {
    const path = [startId];
    const edges = [];
    let cur = startId;
    for (let i = 0; i < steps; i++) {
      const e = step(cur, { stepSeed: `${walkOpts.walkSeed ?? "walk"}:${i}`, jevProbabilities: walkOpts.jevProbabilities });
      edges.push(e);
      cur = e.to;
      path.push(cur);
    }
    return { path, edges, end: nodeLabel(cur) };
  }

  function findByLabels({ gameplay, aesthetics, features }) {
    const g = axes.gameplay.values.indexOf(gameplay);
    const a = axes.aesthetics.values.indexOf(aesthetics);
    const f = axes.features.values.indexOf(features);
    if (g < 0 || a < 0 || f < 0) return null;
    return encode(g, a, f);
  }

  /** Compact reproducible summary (does not dump all 1024 nodes unless asked). */
  function summary() {
    return {
      name: dimensions.name,
      version: dimensions.version,
      seed: String(seed),
      nodeCount,
      axes: {
        gameplay: axes.gameplay.values,
        aesthetics: axes.aesthetics.values,
        features: axes.features.values,
      },
      fingerprint: fingerprint({
        name: dimensions.name,
        seed: String(seed),
        axes: dimensions.axes,
        fractal: dimensions.fractal,
        steer: {
          pins: [...steer.pins].sort((x, y) => x - y),
          forbid: [...steer.forbid].sort((x, y) => x - y),
          edgeBoost: steer.edgeBoost,
          edgeSuppress: steer.edgeSuppress,
          reshapeBias: steer.reshapeBias,
        },
      }),
      steer: {
        pinCount: steer.pins.size,
        forbidCount: steer.forbid.size,
        boostCount: Object.keys(steer.edgeBoost).length,
        suppressCount: Object.keys(steer.edgeSuppress).length,
        reshapeBias: steer.reshapeBias,
      },
    };
  }

  /** Materialize all node ids 0..1023 with labels (for tests / export). */
  function allNodes() {
    const nodes = [];
    for (let id = 0; id < nodeCount; id++) nodes.push(nodeLabel(id));
    return nodes;
  }

  /**
   * Apply human steering overlay (immutable merge → new graph).
   * @param {HumanSteer} patch
   */
  function withSteer(patch) {
    return createBranchingGraph({
      seed,
      dimensions,
      steer: mergeSteer(steer, patch),
    });
  }

  return {
    nodeCount,
    seed: String(seed),
    encode,
    decode,
    nodeLabel,
    neighbors,
    step,
    walk,
    findByLabels,
    summary,
    allNodes,
    withSteer,
    dimensions,
  };
}

function normalizeSteer(steer = {}) {
  return {
    pins: new Set((steer.pins || []).map(Number)),
    forbid: new Set((steer.forbid || []).map(Number)),
    edgeBoost: { ...(steer.edgeBoost || {}) },
    edgeSuppress: { ...(steer.edgeSuppress || {}) },
    reshapeBias: { ...(steer.reshapeBias || {}) },
  };
}

function mergeSteer(base, patch = {}) {
  return {
    pins: [...base.pins, ...(patch.pins || [])],
    forbid: [...base.forbid, ...(patch.forbid || [])],
    edgeBoost: { ...base.edgeBoost, ...(patch.edgeBoost || {}) },
    edgeSuppress: { ...base.edgeSuppress, ...(patch.edgeSuppress || {}) },
    reshapeBias: { ...base.reshapeBias, ...(patch.reshapeBias || {}) },
  };
}

/** Cluster path labels from root to leaf bucket (fractal hierarchy). */
export function clusterPath(index, depth) {
  const path = [];
  let size = 2 ** depth;
  let offset = 0;
  let idx = index;
  for (let d = 1; d <= depth; d++) {
    const half = size / 2;
    const bit = idx < half ? 0 : 1;
    path.push(`${d}:${bit}`);
    if (bit) idx -= half;
    size = half;
  }
  return path;
}

/** True when a and b share a parent bucket at the axis fractal depth. */
export function sameCluster(a, b, depth, axisSize) {
  if (a < 0 || b < 0 || a >= axisSize || b >= axisSize) return false;
  const parentSize = Math.max(1, axisSize / 2 ** Math.max(0, depth - 1));
  return Math.floor(a / parentSize) === Math.floor(b / parentSize);
}

/**
 * Flip index into the sibling half of its depth-d parent bucket.
 * depth 1 = coarsest split (halves of the whole axis).
 */
export function fractalSibling(index, depth, axisSize) {
  if (depth < 1 || axisSize < 2) return index;
  const parentSize = axisSize / 2 ** (depth - 1);
  if (!Number.isInteger(parentSize) || parentSize < 2) return index;
  const half = parentSize / 2;
  const parentStart = Math.floor(index / parentSize) * parentSize;
  const local = index - parentStart;
  if (local < half) return parentStart + local + half;
  return parentStart + local - half;
}

function entropyWeight(fromId, toId, axisNoise, temperature, decode) {
  const a = decode(fromId);
  const b = decode(toId);
  const dg = Math.abs(axisNoise.gameplay[a.g] - axisNoise.gameplay[b.g]);
  const da = Math.abs(axisNoise.aesthetics[a.a] - axisNoise.aesthetics[b.a]);
  const df = Math.abs(axisNoise.features[a.f] - axisNoise.features[b.f]);
  // Mid entropy preferred: very similar OR totally alien both get slight penalty.
  const surprise = (dg + da + df) / 3;
  const peak = 1 - Math.abs(surprise - 0.45);
  return Math.max(0.05, peak) ** (1 / Math.max(0.1, temperature));
}

function clamp(n, lo, hi) {
  return Math.max(lo, Math.min(hi, Number(n)));
}

/**
 * Build Choice criteria for Jev from graph neighbor labels (LLM/cheap feed can refine).
 * @param {ReturnType<typeof createBranchingGraph>} graph
 * @param {number} fromId
 * @param {number} [limit]
 */
export function neighborsAsChoiceCriteria(graph, fromId, limit = 6) {
  const edges = graph
    .neighbors(fromId)
    .filter((e) => e.weight > 0)
    .sort((x, y) => y.weight - x.weight)
    .slice(0, limit);
  /** @type {Record<string, string>} */
  const criteria = {};
  for (const e of edges) {
    const n = graph.nodeLabel(e.to);
    criteria[`n${e.to}`] = `${n.gameplay} / ${n.aesthetics} / ${n.features} (via ${e.via})`;
  }
  if (Object.keys(criteria).length < 2) {
    criteria.stay = "Remain on the current design node";
    criteria.explore = "Take any adjacent fractal branch";
  }
  return { criteria, edges };
}

export { stableStringify };
