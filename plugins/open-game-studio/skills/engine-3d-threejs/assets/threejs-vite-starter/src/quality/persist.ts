import {
  FPS_POLICIES,
  QUALITY_OVERRIDES,
  QUALITY_PRESETS,
  type FpsPolicy,
  type QualityOverride,
  type QualityPresetId,
  type SettledQuality,
} from "./types.ts";

export interface StorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}

function isOverride(value: unknown): value is QualityOverride {
  return typeof value === "string" && (QUALITY_OVERRIDES as readonly string[]).includes(value);
}

function isPreset(value: unknown): value is QualityPresetId {
  return typeof value === "string" && (QUALITY_PRESETS as readonly string[]).includes(value);
}

function isFpsPolicy(value: unknown): value is FpsPolicy {
  return typeof value === "string" && (FPS_POLICIES as readonly string[]).includes(value);
}

function defaultStorage(): StorageLike | null {
  try {
    return typeof localStorage !== "undefined" ? localStorage : null;
  } catch {
    return null;
  }
}

/** Strict parser for persisted quality overrides; returns "auto" on any invalid payload. */
export function parseQualityOverride(raw: unknown): QualityOverride {
  if (typeof raw === "string") {
    const trimmed = raw.trim();
    if (trimmed.startsWith("{")) {
      try {
        const parsed = JSON.parse(trimmed) as { version?: unknown; override?: unknown; extra?: unknown };
        if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return "auto";
        const keys = Object.keys(parsed);
        if (keys.length !== 2 || parsed.version !== 1 || !isOverride(parsed.override)) return "auto";
        return parsed.override;
      } catch {
        return "auto";
      }
    }
    const legacy = trimmed.toLowerCase();
    if (legacy === "standard") return "medium";
    return isOverride(legacy) ? legacy : "auto";
  }
  return isOverride(raw) ? raw : "auto";
}

export function normalizePresetId(raw: unknown, fallback: QualityPresetId = "ultra"): QualityPresetId {
  if (typeof raw === "string") {
    const lower = raw.trim().toLowerCase();
    if (lower === "standard") return "medium";
    return isPreset(lower) ? lower : fallback;
  }
  return fallback;
}

export function loadQualityOverride(storageKey: string, storage: StorageLike | null = defaultStorage()): QualityOverride {
  if (!storage) return "auto";
  try {
    const raw = storage.getItem(storageKey);
    return raw === null ? "auto" : parseQualityOverride(raw);
  } catch {
    return "auto";
  }
}

export function saveQualityOverride(
  storageKey: string,
  override: QualityOverride,
  storage: StorageLike | null = defaultStorage(),
): boolean {
  if (!isOverride(override) || !storage) return false;
  try {
    storage.setItem(storageKey, JSON.stringify({ version: 1, override }));
    return true;
  } catch {
    return false;
  }
}

export function parseSettledQuality(raw: unknown): SettledQuality | null {
  if (typeof raw !== "string" || !raw.trim().startsWith("{")) return null;
  try {
    const parsed = JSON.parse(raw) as Record<string, unknown>;
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return null;
    const keys = Object.keys(parsed);
    const version = parsed.version;
    if (version !== 1 && version !== 2) return null;
    if (version === 1 && keys.length !== 4) return null;
    if (version === 2 && (keys.length < 4 || keys.length > 6)) return null;
    if (!isPreset(parsed.preset)) return null;
    if (typeof parsed.pixelRatio !== "number" || !Number.isFinite(parsed.pixelRatio)) return null;
    if (typeof parsed.trim !== "number" || !Number.isInteger(parsed.trim) || parsed.trim < 0 || parsed.trim > 4) return null;
    const settled: SettledQuality = { preset: parsed.preset, pixelRatio: parsed.pixelRatio, trim: parsed.trim };
    if (parsed.targetFps !== undefined) {
      if (typeof parsed.targetFps !== "number" || ![30, 40, 60].includes(parsed.targetFps)) return null;
      settled.targetFps = parsed.targetFps;
    }
    if (parsed.fpsPolicy !== undefined) {
      if (!isFpsPolicy(parsed.fpsPolicy)) return null;
      settled.fpsPolicy = parsed.fpsPolicy;
    }
    return settled;
  } catch {
    return null;
  }
}

export function loadSettledQuality(storageKey: string, storage: StorageLike | null = defaultStorage()): SettledQuality | null {
  if (!storage) return null;
  try {
    const raw = storage.getItem(storageKey);
    return raw === null ? null : parseSettledQuality(raw);
  } catch {
    return null;
  }
}

export function saveSettledQuality(
  storageKey: string,
  settled: SettledQuality,
  storage: StorageLike | null = defaultStorage(),
): boolean {
  if (!storage || !isPreset(settled.preset)) return false;
  if (!Number.isFinite(settled.pixelRatio) || !Number.isInteger(settled.trim)) return false;
  try {
    storage.setItem(
      storageKey,
      JSON.stringify({
        version: 2,
        preset: settled.preset,
        pixelRatio: Math.round(settled.pixelRatio * 100) / 100,
        trim: settled.trim,
        ...(settled.targetFps ? { targetFps: settled.targetFps } : {}),
        ...(settled.fpsPolicy ? { fpsPolicy: settled.fpsPolicy } : {}),
      }),
    );
    return true;
  } catch {
    return false;
  }
}

export function qualityStorageKeys(gameId: string): { override: string; settled: string } {
  const id = gameId.trim() || "game";
  return {
    override: `d20.quality.${id}.v1`,
    settled: `d20.quality.${id}.settled.v1`,
  };
}
