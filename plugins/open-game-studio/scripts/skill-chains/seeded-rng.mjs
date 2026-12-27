/**
 * Deterministic mulberry32 PRNG. Same seed → same sequence.
 * @param {number|string} seed
 */
export function createRng(seed) {
  let t = typeof seed === "number" ? seed >>> 0 : hashString(String(seed));
  return function next() {
    t += 0x6d2b79f5;
    let r = Math.imul(t ^ (t >>> 15), 1 | t);
    r ^= r + Math.imul(r ^ (r >>> 7), 61 | r);
    return ((r ^ (r >>> 14)) >>> 0) / 4294967296;
  };
}

function hashString(s) {
  let h = 2166136261 >>> 0;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

/** Pick index with weights; deterministic given rng. */
export function weightedIndex(rng, weights) {
  const sum = weights.reduce((a, b) => a + b, 0);
  if (!(sum > 0)) return 0;
  let x = rng() * sum;
  for (let i = 0; i < weights.length; i++) {
    x -= weights[i];
    if (x <= 0) return i;
  }
  return weights.length - 1;
}
