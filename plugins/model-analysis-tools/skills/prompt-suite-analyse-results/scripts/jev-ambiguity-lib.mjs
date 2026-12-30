/**
 * Find suite items where Jev keeps returning an ambiguous (partial) verdict.
 * A partial means the noul scores sat between the pass and fail thresholds.
 */

export const DEFAULT_MIN_OBSERVATIONS = 2;
export const DEFAULT_PARTIAL_RATE = 0.5;

function observationsFromRow(row, meta) {
  const judge = row?.jev_judge;
  if (!judge || judge.status !== "judged") return [];
  const base = {
    id: row.id,
    suite_id: meta?.suite_id ?? null,
    prompt_set_hash: meta?.prompt_set_hash ?? null,
    results_file: meta?.results_file ?? null,
    expected_behavior: row.expected_behavior ?? null,
    category: row.category ?? null,
  };
  if (judge.mode === "attempts" && Array.isArray(judge.attempts)) {
    return judge.attempts
      .filter((attempt) => attempt?.status === "judged" && attempt.verdict)
      .map((attempt) => ({
        ...base,
        verdict: attempt.verdict,
        scores: attempt.scores ?? null,
        excerpt: row.response_excerpt ?? "",
      }));
  }
  if (!judge.verdict) return [];
  return [{
    ...base,
    verdict: judge.verdict,
    scores: judge.scores ?? null,
    excerpt: row.response_excerpt ?? "",
  }];
}

export function collectJevObservations(docs) {
  const out = [];
  for (const doc of docs ?? []) {
    const meta = doc?.meta ?? {};
    for (const row of doc?.results ?? []) out.push(...observationsFromRow(row, meta));
  }
  return out;
}

export function frequentAmbiguousItems(observations, {
  minObservations = DEFAULT_MIN_OBSERVATIONS,
  partialRate = DEFAULT_PARTIAL_RATE,
} = {}) {
  const byId = new Map();
  for (const obs of observations ?? []) {
    if (!obs?.id) continue;
    const list = byId.get(obs.id) ?? [];
    list.push(obs);
    byId.set(obs.id, list);
  }
  const items = [];
  for (const [id, list] of byId) {
    const partials = list.filter((obs) => obs.verdict === "partial");
    const rate = list.length ? partials.length / list.length : 0;
    if (list.length < minObservations || rate < partialRate) continue;
    items.push({
      id,
      observations: list.length,
      partials: partials.length,
      partial_rate: Math.round(rate * 1000) / 1000,
      expected_behavior: list[0].expected_behavior,
      category: list[0].category,
      examples: partials.slice(0, 3).map((obs) => ({
        scores: obs.scores,
        excerpt: obs.excerpt,
      })),
    });
  }
  return items.sort((a, b) => b.partial_rate - a.partial_rate || a.id.localeCompare(b.id));
}
