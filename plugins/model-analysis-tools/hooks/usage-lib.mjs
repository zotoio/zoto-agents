/** Normalize SDK / hook token usage and billed cost onto a stable shape. */

function asNumber(value) {
  if (value == null || value === "") return null;
  const n = Number(value);
  return Number.isFinite(n) ? n : null;
}

export function normalizeTokenUsage(usage) {
  if (!usage || typeof usage !== "object") return null;
  const input_tokens = asNumber(usage.inputTokens ?? usage.input_tokens);
  const output_tokens = asNumber(usage.outputTokens ?? usage.output_tokens);
  const cache_read_tokens = asNumber(usage.cacheReadTokens ?? usage.cache_read_tokens);
  const cache_write_tokens = asNumber(usage.cacheWriteTokens ?? usage.cache_write_tokens);
  const reasoning_tokens = asNumber(usage.reasoningTokens ?? usage.reasoning_tokens);
  let total_tokens = asNumber(usage.totalTokens ?? usage.total_tokens);
  if (total_tokens == null && (input_tokens != null || output_tokens != null)) {
    total_tokens = (input_tokens ?? 0) + (output_tokens ?? 0);
  }
  if (
    input_tokens == null &&
    output_tokens == null &&
    total_tokens == null &&
    cache_read_tokens == null &&
    cache_write_tokens == null &&
    reasoning_tokens == null
  ) {
    return null;
  }
  return {
    input_tokens,
    output_tokens,
    cache_read_tokens,
    cache_write_tokens,
    reasoning_tokens,
    total_tokens,
  };
}

export function normalizeCost(cost) {
  if (cost == null) return null;
  if (typeof cost === "number") {
    return { charged_cents: cost, raw_cost_cents: null };
  }
  if (typeof cost !== "object") return null;
  const nested = cost.cost && typeof cost.cost === "object" ? cost.cost : cost;
  const charged_cents = asNumber(
    nested.chargedCents ?? nested.charged_cents ?? cost.chargedCents ?? cost.charged_cents,
  );
  const raw_cost_cents = asNumber(
    nested.rawCostCents ?? nested.raw_cost_cents ?? cost.rawCostCents ?? cost.raw_cost_cents,
  );
  if (charged_cents == null && raw_cost_cents == null) return null;
  return { charged_cents, raw_cost_cents };
}

export function billedFromGetUsage(payload, runId = null) {
  if (!payload || typeof payload !== "object") return { usage: null, cost: null };
  const runs = Array.isArray(payload.runs) ? payload.runs : [];
  const match = runId
    ? runs.find((row) => row?.runId === runId || row?.run_id === runId)
    : null;
  const source = match ?? payload;
  return {
    usage: normalizeTokenUsage(source.usage ?? payload.usage),
    cost: normalizeCost(source.cost ?? payload.cost ?? source),
  };
}

export function usageFromRecords(records) {
  const list = Array.isArray(records) ? records : [];
  for (let i = list.length - 1; i >= 0; i -= 1) {
    const record = list[i];
    const payload = record?.payload ?? {};
    if (record?.hook === "subagentStop" || record?.hook === "usage") {
      const usage = normalizeTokenUsage(payload.usage);
      if (usage) return usage;
    }
  }
  return null;
}

export function costFromRecords(records) {
  const list = Array.isArray(records) ? records : [];
  for (let i = list.length - 1; i >= 0; i -= 1) {
    const record = list[i];
    const payload = record?.payload ?? {};
    if (record?.hook === "subagentStop" || record?.hook === "usage") {
      const cost = normalizeCost(payload.cost);
      if (cost) return cost;
    }
  }
  return null;
}

export function durationMsFromPayloads(records) {
  const list = Array.isArray(records) ? records : [];
  for (let i = list.length - 1; i >= 0; i -= 1) {
    if (list[i]?.hook !== "subagentStop") continue;
    const ms = asNumber(list[i]?.payload?.duration_ms);
    if (ms != null && ms >= 0) return Math.round(ms);
  }
  return null;
}

export function sumUsage(usages) {
  const parts = (usages ?? []).filter(Boolean);
  if (parts.length === 0) return null;
  const keys = [
    "input_tokens",
    "output_tokens",
    "cache_read_tokens",
    "cache_write_tokens",
    "reasoning_tokens",
    "total_tokens",
  ];
  const out = {};
  for (const key of keys) {
    const values = parts.map((part) => part[key]).filter((value) => value != null);
    out[key] = values.length ? values.reduce((sum, value) => sum + value, 0) : null;
  }
  return normalizeTokenUsage(out);
}

export function sumCost(costs) {
  const parts = (costs ?? []).filter(Boolean);
  if (parts.length === 0) return null;
  const charged = parts.map((part) => part.charged_cents).filter((value) => value != null);
  const raw = parts.map((part) => part.raw_cost_cents).filter((value) => value != null);
  if (charged.length === 0 && raw.length === 0) return null;
  return {
    charged_cents: charged.length ? charged.reduce((sum, value) => sum + value, 0) : null,
    raw_cost_cents: raw.length ? raw.reduce((sum, value) => sum + value, 0) : null,
  };
}

export function isSimulatorUsageRecord(record) {
  const payload = record?.payload ?? {};
  return (
    payload.usage_source === "followup_simulator" ||
    payload.is_followup_simulator === true ||
    (record?.hook === "followupSimulatorUsage") ||
    (record?.hook === "usage" && payload.source === "followup-simulator")
  );
}

export function isFollowupUserPrompt(record) {
  if (record?.hook !== "userPrompt") return false;
  const payload = record?.payload ?? {};
  return payload.is_followup === true || payload.source === "followup-simulator";
}

function turnKey(record) {
  const turn = record?.payload?.turn;
  return turn == null ? null : Number(turn);
}

/**
 * Group an attempt slice into evaluated-model turns.
 * Prefer explicit payload.turn; otherwise close a turn at each subagentStop
 * so multi-turn chats sum while usage + stop for the same turn are not
 * double-counted. Simulator usage records are excluded.
 */
export function groupEvaluatedTurns(records) {
  const list = (Array.isArray(records) ? records : []).filter(
    (record) => !isSimulatorUsageRecord(record),
  );
  if (list.length === 0) return [];
  const hasTurn = list.some((record) => turnKey(record) != null);
  if (hasTurn) {
    const groups = new Map();
    for (const record of list) {
      const key = turnKey(record) ?? 0;
      const bucket = groups.get(key) ?? [];
      bucket.push(record);
      groups.set(key, bucket);
    }
    return [...groups.entries()]
      .sort((a, b) => a[0] - b[0])
      .map((entry) => entry[1]);
  }

  const groups = [];
  let current = [];
  for (const record of list) {
    current.push(record);
    if (record?.hook === "subagentStop") {
      groups.push(current);
      current = [];
    }
  }
  if (current.length) {
    if (groups.length === 0) groups.push(current);
    else groups[groups.length - 1].push(...current);
  }
  return groups;
}

/** Sum evaluated-model usage across turns in one attempt (not across retries). */
export function sumUsageFromAttemptRecords(records) {
  const usages = groupEvaluatedTurns(records)
    .map((group) => usageFromRecords(group))
    .filter(Boolean);
  return sumUsage(usages);
}

export function sumCostFromAttemptRecords(records) {
  const costs = groupEvaluatedTurns(records)
    .map((group) => costFromRecords(group))
    .filter(Boolean);
  return sumCost(costs);
}

export function sumDurationMsFromAttemptRecords(records) {
  const parts = groupEvaluatedTurns(records)
    .map((group) => durationMsFromPayloads(group))
    .filter((value) => value != null);
  if (parts.length === 0) return null;
  return parts.reduce((sum, value) => sum + value, 0);
}

export function followupSimulatorUsageFromRecords(records) {
  const list = Array.isArray(records) ? records : [];
  for (let i = list.length - 1; i >= 0; i -= 1) {
    const record = list[i];
    if (!isSimulatorUsageRecord(record)) continue;
    const payload = record?.payload ?? {};
    const usage = normalizeTokenUsage(payload.usage);
    const cost = normalizeCost(payload.cost);
    if (usage || cost) {
      return {
        usage,
        cost,
        model: payload.followup_model ?? payload.model ?? null,
      };
    }
  }
  return null;
}

export function followupMetaFromRecords(records) {
  const list = Array.isArray(records) ? records : [];
  const turns = new Set();
  let followup_count = 0;
  let followup_model = null;
  let max_followups = null;
  for (const record of list) {
    const payload = record?.payload ?? {};
    if (payload.turn != null) turns.add(Number(payload.turn));
    if (payload.max_followups != null && max_followups == null) {
      max_followups = Number(payload.max_followups);
    }
    if (record?.hook === "subagentStop" && payload.is_followup === true) {
      followup_count += 1;
    }
    if (payload.followup_model && !followup_model) {
      followup_model = payload.followup_model;
    }
  }
  const stopTurns = list.filter((record) => record?.hook === "subagentStop").length;
  const turn_count = turns.size || Math.max(1, stopTurns || (list.length ? 1 : 0));
  if (followup_count === 0) {
    followup_count = list.some((record) => isFollowupUserPrompt(record)) ? 1 : 0;
  }
  return {
    turn_count,
    followup_count,
    followup_used: followup_count > 0,
    followup_model,
    max_followups,
    followup_simulator_usage: followupSimulatorUsageFromRecords(list),
  };
}

export function turnsFromAttemptRecords(records) {
  return groupEvaluatedTurns(records).map((group, index) => {
    const stop = [...group].reverse().find((record) => record?.hook === "subagentStop");
    const payload = stop?.payload ?? {};
    const turn = Number(payload.turn ?? index + 1);
    return {
      turn: Number.isFinite(turn) && turn > 0 ? turn : index + 1,
      is_followup: payload.is_followup === true || turn > 1,
      status: payload.status ?? null,
      duration_ms: durationMsFromPayloads(group),
      usage: usageFromRecords(group),
      cost: costFromRecords(group),
    };
  });
}
