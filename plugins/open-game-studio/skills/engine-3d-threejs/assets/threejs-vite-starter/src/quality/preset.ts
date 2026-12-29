import type { DeviceProfile, FpsPolicy, QualityBudget, QualityPresetId } from "./types.ts";
import { FPS_LADDER } from "./types.ts";

export const MOBILE_PRESET: QualityBudget = {
  id: "mobile",
  maxPixelRatio: 1.5,
  minPixelRatio: 0.75,
  anisotropyCap: 2,
  farScale: 0.42,
  fogDensityScale: 1.65,
  lodBias: 0.5,
  foliageDensity: 0.35,
  shadowMapSize: 512,
  shadowDistanceScale: 0.42,
  shadowCascades: 1,
  particleScale: 0.45,
  crowdScale: 0.3,
  fireScale: 0.5,
  lightBudgetScale: 0.25,
  postEnabled: false,
  bloomEnabled: false,
  samples: 0,
  targetFps: 60,
  floorFps: 30,
  fpsPolicy: "quality-first",
};

export const DEFAULT_BUDGETS: Readonly<Record<QualityPresetId, QualityBudget>> = {
  mobile: MOBILE_PRESET,
  low: {
    id: "low",
    maxPixelRatio: 1.0,
    minPixelRatio: 0.65,
    anisotropyCap: 2,
    farScale: 0.55,
    fogDensityScale: 1.35,
    lodBias: 0.6,
    foliageDensity: 0.25,
    shadowMapSize: 512,
    shadowDistanceScale: 0.45,
    shadowCascades: 1,
    particleScale: 0.35,
    crowdScale: 0.25,
    fireScale: 0.45,
    lightBudgetScale: 0.25,
    postEnabled: false,
    bloomEnabled: false,
    samples: 0,
    targetFps: 60,
    floorFps: 30,
    fpsPolicy: "quality-first",
  },
  medium: {
    id: "medium",
    maxPixelRatio: 1.35,
    minPixelRatio: 0.75,
    anisotropyCap: 4,
    farScale: 0.75,
    fogDensityScale: 1.15,
    lodBias: 0.8,
    foliageDensity: 0.6,
    shadowMapSize: 1024,
    shadowDistanceScale: 0.65,
    shadowCascades: 1,
    particleScale: 0.65,
    crowdScale: 0.5,
    fireScale: 0.7,
    lightBudgetScale: 0.5,
    postEnabled: true,
    bloomEnabled: true,
    samples: 2,
    targetFps: 60,
    floorFps: 30,
    fpsPolicy: "fps-first",
  },
  high: {
    id: "high",
    maxPixelRatio: 1.75,
    minPixelRatio: 0.9,
    anisotropyCap: 8,
    farScale: 0.88,
    fogDensityScale: 1.05,
    lodBias: 0.92,
    foliageDensity: 0.82,
    shadowMapSize: 2048,
    shadowDistanceScale: 0.82,
    shadowCascades: 2,
    particleScale: 0.82,
    crowdScale: 0.75,
    fireScale: 0.88,
    lightBudgetScale: 0.75,
    postEnabled: true,
    bloomEnabled: true,
    samples: 4,
    targetFps: 60,
    floorFps: 30,
    fpsPolicy: "fps-first",
  },
  ultra: {
    id: "ultra",
    maxPixelRatio: 2.0,
    minPixelRatio: 1.0,
    anisotropyCap: 16,
    farScale: 1.0,
    fogDensityScale: 1.0,
    lodBias: 1.0,
    foliageDensity: 1.0,
    shadowMapSize: 4096,
    shadowDistanceScale: 1.0,
    shadowCascades: 3,
    particleScale: 1.0,
    crowdScale: 1.0,
    fireScale: 1.0,
    lightBudgetScale: 1.0,
    postEnabled: true,
    bloomEnabled: true,
    samples: 4,
    targetFps: 60,
    floorFps: 60,
    fpsPolicy: "fps-first",
  },
};

/** Mobile and low-power devices default to quality-first; capable desktops stay fps-first. */
export function resolveFpsPolicy(
  preset: QualityPresetId,
  profile?: Pick<DeviceProfile, "isMobile" | "isLowPower">,
): FpsPolicy {
  if (preset === "mobile" || preset === "low" || profile?.isMobile || profile?.isLowPower) return "quality-first";
  return DEFAULT_BUDGETS[preset].fpsPolicy;
}

export function isRefreshDivisor(refreshHz: number, fps: number): boolean {
  if (!(refreshHz > 0) || !(fps > 0)) return false;
  const ratio = refreshHz / fps;
  return Math.abs(ratio - Math.round(ratio)) <= 0.02 && Math.round(ratio) >= 1;
}

/** 60 / 40 / 30, keeping only rates that divide the measured refresh. */
export function fpsLadderForRefresh(refreshHz: number, floorFps: number, ceilingFps: number): number[] {
  const refresh = Number.isFinite(refreshHz) && refreshHz > 0 ? refreshHz : 60;
  const ladder = FPS_LADDER.filter(
    (fps) => fps <= ceilingFps && fps >= floorFps && isRefreshDivisor(refresh, fps),
  );
  if (ladder.length > 0) return [...ladder];
  return FPS_LADDER.filter((fps) => fps <= ceilingFps && fps >= floorFps);
}

export function nextLowerFps(current: number, ladder: readonly number[]): number {
  return ladder.find((fps) => fps < current - 0.1) ?? current;
}

export function nextHigherFps(current: number, ladder: readonly number[]): number {
  const higher = ladder.filter((fps) => fps > current + 0.1);
  return higher[higher.length - 1] ?? current;
}

/** Steady presenter: skip vsyncs so the locked rate stays evenly paced. */
export class FramePacer {
  targetFps = 60;
  private acc = 0;

  setTarget(fps: number): void {
    this.targetFps = Math.max(1, fps);
    this.acc = 0;
  }

  step(dtSec: number): { present: boolean; frameDt: number } {
    const slot = 1 / this.targetFps;
    if (!Number.isFinite(dtSec) || dtSec <= 0) return { present: true, frameDt: slot };
    this.acc += dtSec;
    if (this.acc + 0.0008 < slot) return { present: false, frameDt: slot };
    const frames = Math.max(1, Math.floor((this.acc + 0.0008) / slot));
    this.acc -= frames * slot;
    if (this.acc < 0) this.acc = 0;
    return { present: true, frameDt: slot };
  }
}

export function effectivePixelRatio(
  deviceDpr: number,
  budget: Pick<QualityBudget, "maxPixelRatio" | "minPixelRatio">,
  scale = 1,
): number {
  const safeDpr = Number.isFinite(deviceDpr) && deviceDpr > 0 ? deviceDpr : 1;
  const safeScale = Number.isFinite(scale) && scale > 0 ? scale : 1;
  const cappedBase = Math.min(safeDpr, budget.maxPixelRatio);
  const floor = Math.min(cappedBase, budget.minPixelRatio);
  return Math.round(Math.max(floor, Math.min(cappedBase, cappedBase * safeScale)) * 100) / 100;
}

const TRIM_STEPS = 4;

function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

/** Applies one runtime trim step without jumping the whole budget at once. */
export function trimBudget(base: QualityBudget, trim: number, blend = 1): QualityBudget {
  const t = Math.max(0, Math.min(TRIM_STEPS, trim));
  const w = Math.max(0, Math.min(1, blend));
  const stepped: QualityBudget = { ...base };
  if (t >= 1) {
    stepped.postEnabled = false;
    stepped.bloomEnabled = false;
    stepped.samples = 0;
  }
  if (t >= 2) stepped.particleScale = Math.max(0.2, base.particleScale * 0.7);
  if (t >= 3) {
    stepped.shadowMapSize = Math.max(256, Math.round(base.shadowMapSize / 2));
    stepped.shadowDistanceScale = Math.max(0.3, base.shadowDistanceScale * 0.8);
    stepped.shadowCascades = Math.max(1, base.shadowCascades - 1);
  }
  if (t >= 4) {
    stepped.farScale = Math.max(0.35, base.farScale * 0.85);
    stepped.lodBias = Math.max(0.4, base.lodBias * 0.85);
    stepped.fogDensityScale = base.fogDensityScale * 1.08;
    stepped.foliageDensity = Math.max(0.15, base.foliageDensity * 0.85);
  }
  if (w >= 1) return stepped;
  return {
    ...base,
    farScale: lerp(base.farScale, stepped.farScale, w),
    fogDensityScale: lerp(base.fogDensityScale, stepped.fogDensityScale, w),
    lodBias: lerp(base.lodBias, stepped.lodBias, w),
    foliageDensity: lerp(base.foliageDensity, stepped.foliageDensity, w),
    shadowMapSize: Math.round(lerp(base.shadowMapSize, stepped.shadowMapSize, w)),
    shadowDistanceScale: lerp(base.shadowDistanceScale, stepped.shadowDistanceScale, w),
    particleScale: lerp(base.particleScale, stepped.particleScale, w),
    crowdScale: lerp(base.crowdScale, stepped.crowdScale, w),
    fireScale: lerp(base.fireScale, stepped.fireScale, w),
    lightBudgetScale: lerp(base.lightBudgetScale, stepped.lightBudgetScale, w),
    postEnabled: w < 0.5 ? base.postEnabled : stepped.postEnabled,
    bloomEnabled: w < 0.5 ? base.bloomEnabled : stepped.bloomEnabled,
    samples: w < 0.5 ? base.samples : stepped.samples,
    shadowCascades: w < 0.5 ? base.shadowCascades : stepped.shadowCascades,
  };
}

export const MAX_RUNTIME_TRIM = TRIM_STEPS;
