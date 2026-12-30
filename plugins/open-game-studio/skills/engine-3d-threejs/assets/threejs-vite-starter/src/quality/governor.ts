import {
  DEFAULT_BUDGETS,
  FramePacer,
  MAX_RUNTIME_TRIM,
  fpsLadderForRefresh,
  nextHigherFps,
  nextLowerFps,
  resolveFpsPolicy,
  trimBudget,
} from "./preset.ts";
import type { FpsPolicy, QualityBudget, QualityPresetId } from "./types.ts";
import { VIEWMODEL_LOD } from "./types.ts";

export interface GovernorOptions {
  /** Native viewport DPR (e.g. window.devicePixelRatio). */
  basePixelRatio: number;
  /** Maximum allowed pixel ratio (e.g. 1.5 on mobile, 2.0 on desktop). */
  maxPixelRatio: number;
  /** Lowest pixel ratio allowed during throttling. */
  minPixelRatio: number;
  /** Downscale when smoothed frame time stays above this (ms). Defaults to 21ms (~47fps). */
  slowMs?: number;
  /** Upscale when smoothed frame time stays below this (ms). Defaults to 14.5ms (~69fps headroom). */
  fastMs?: number;
  /** Pixel ratio decrement per downscale step. */
  downStep?: number;
  /** Pixel ratio increment per upscale step. */
  upStep?: number;
  /** Sustained slow seconds required before downscaling. */
  downHoldSec?: number;
  /** Sustained fast seconds required before upscaling. */
  upHoldSec?: number;
  /** Minimum cooldown seconds between consecutive ratio changes. */
  cooldownSec?: number;
  /** Warmup grace seconds after creation/reset before downscaling can trigger. Defaults to 2.5s. */
  warmupSec?: number;
  /** Steady vsync ceiling (ms) below which a downscaled display gently probes upscaling. Defaults to 17.2ms. */
  vsyncMs?: number;
  /** Exponential moving average alpha per sample (0..1). */
  emaAlpha?: number;
}

export interface GovernorStep {
  changed: boolean;
  pixelRatio: number;
  scale: number;
  smoothedMs: number;
  direction: "down" | "up" | "hold";
}

/**
 * Dynamic-resolution governor with EMA smoothing, dead-band hysteresis,
 * hold timers, and cooldown so pixel ratio never oscillates frame-to-frame.
 */
export class ResolutionGovernor {
  private readonly maxRatio: number;
  private readonly minRatio: number;
  private readonly slowMs: number;
  private readonly fastMs: number;
  private readonly downStep: number;
  private readonly upStep: number;
  private readonly downHoldSec: number;
  private readonly upHoldSec: number;
  private readonly cooldownSec: number;
  private readonly warmupSec: number;
  private readonly vsyncMs: number;
  private readonly emaAlpha: number;
  private ceiling: number;
  private current: number;
  private smoothedMs = 16.67;
  private slowAccum = 0;
  private fastAccum = 0;
  private cooldown = 0;
  private warmupLeft: number;

  constructor(options: GovernorOptions) {
    this.maxRatio = Math.max(0.5, options.maxPixelRatio);
    this.minRatio = Math.max(0.5, Math.min(this.maxRatio, options.minPixelRatio));
    this.ceiling = Math.min(this.maxRatio, Math.max(this.minRatio, options.basePixelRatio));
    this.current = this.ceiling;
    this.slowMs = options.slowMs ?? 21.0;
    this.fastMs = options.fastMs ?? 14.5;
    this.downStep = options.downStep ?? 0.1;
    this.upStep = options.upStep ?? 0.05;
    this.downHoldSec = options.downHoldSec ?? 1.5;
    this.upHoldSec = options.upHoldSec ?? 3.2;
    this.cooldownSec = options.cooldownSec ?? 1.25;
    this.warmupSec = options.warmupSec ?? 2.5;
    this.vsyncMs = options.vsyncMs ?? 17.2;
    this.emaAlpha = options.emaAlpha ?? 0.18;
    this.warmupLeft = this.warmupSec;
  }

  get pixelRatio(): number {
    return Math.round(this.current * 100) / 100;
  }

  get scale(): number {
    return this.ceiling > 0 ? Math.round((this.current / this.ceiling) * 1000) / 1000 : 1;
  }

  get frameMs(): number {
    return this.smoothedMs;
  }

  setBasePixelRatio(basePixelRatio: number): void {
    const nextCeiling = Math.min(this.maxRatio, Math.max(this.minRatio, basePixelRatio));
    this.ceiling = nextCeiling;
    if (this.current > nextCeiling) this.current = nextCeiling;
  }

  reset(pixelRatio?: number): void {
    const target = pixelRatio ?? this.ceiling;
    this.current = Math.min(this.ceiling, Math.max(this.minRatio, target));
    this.smoothedMs = 16.67;
    this.slowAccum = 0;
    this.fastAccum = 0;
    this.cooldown = 0;
    this.warmupLeft = this.warmupSec;
  }

  /** Feed one real frame delta in seconds. Outliers (>0.25s) are ignored. */
  step(dtSec: number): GovernorStep {
    if (!Number.isFinite(dtSec) || dtSec <= 0 || dtSec > 0.25) {
      return { changed: false, pixelRatio: this.pixelRatio, scale: this.scale, smoothedMs: this.smoothedMs, direction: "hold" };
    }
    if (this.warmupLeft > 0) {
      this.warmupLeft = Math.max(0, this.warmupLeft - dtSec);
      return { changed: false, pixelRatio: this.pixelRatio, scale: this.scale, smoothedMs: this.smoothedMs, direction: "hold" };
    }
    const ms = dtSec * 1000;
    this.smoothedMs = this.smoothedMs + (ms - this.smoothedMs) * this.emaAlpha;

    if (this.cooldown > 0) {
      this.cooldown = Math.max(0, this.cooldown - dtSec);
      return { changed: false, pixelRatio: this.pixelRatio, scale: this.scale, smoothedMs: this.smoothedMs, direction: "hold" };
    }

    if (this.smoothedMs > this.slowMs) {
      this.slowAccum += dtSec;
      this.fastAccum = 0;
      if (this.slowAccum >= this.downHoldSec && this.current > this.minRatio) {
        const next = Math.max(this.minRatio, Math.round((this.current - this.downStep) * 100) / 100);
        this.slowAccum = 0;
        if (next < this.current) {
          this.current = next;
          this.cooldown = this.cooldownSec;
          return { changed: true, pixelRatio: this.pixelRatio, scale: this.scale, smoothedMs: this.smoothedMs, direction: "down" };
        }
      }
    } else if (this.smoothedMs < this.fastMs || (this.current < this.ceiling && this.smoothedMs <= this.vsyncMs)) {
      const rate = this.smoothedMs < this.fastMs ? 1 : 0.5;
      this.fastAccum += dtSec * rate;
      this.slowAccum = 0;
      if (this.fastAccum >= this.upHoldSec && this.current < this.ceiling) {
        const next = Math.min(this.ceiling, Math.round((this.current + this.upStep) * 100) / 100);
        this.fastAccum = 0;
        if (next > this.current) {
          this.current = next;
          this.cooldown = this.cooldownSec;
          return { changed: true, pixelRatio: this.pixelRatio, scale: this.scale, smoothedMs: this.smoothedMs, direction: "up" };
        }
      }
    } else {
      this.slowAccum = Math.max(0, this.slowAccum - dtSec * 0.5);
      this.fastAccum = Math.max(0, this.fastAccum - dtSec * 0.5);
    }

    return { changed: false, pixelRatio: this.pixelRatio, scale: this.scale, smoothedMs: this.smoothedMs, direction: "hold" };
  }
}

export interface QualityGovernorOptions {
  preset: QualityPresetId;
  devicePixelRatio: number;
  startPixelRatio?: number;
  startTrim?: number;
  settleSec?: number;
  fpsPolicy?: FpsPolicy;
  refreshHz?: number;
  startTargetFps?: number;
}

export interface QualityGovernorStep {
  changed: boolean;
  present: boolean;
  pixelRatio: number;
  scale: number;
  trim: number;
  budget: QualityBudget;
  viewmodelLod: typeof VIEWMODEL_LOD;
  smoothedMs: number;
  direction: "down" | "up" | "hold";
  settled: boolean;
  targetFps: number;
  fpsPolicy: FpsPolicy;
  pacedDt: number;
}

/**
 * Frame-time governor.
 * quality-first (mobile / low-power): lock 60 → 40 → 30 on refresh divisors with steady pacing,
 * and degrade visual quality only after the fps floor.
 * fps-first (desktop / capable): keep Ultra 60 and trim DPR / post-FX / particles / shadows / LOD.
 * First-person viewmodels stay at LOD0.
 */
export class QualityGovernor {
  resolution: ResolutionGovernor;
  readonly pacer = new FramePacer();
  private preset: QualityPresetId;
  private devicePixelRatio: number;
  private trim: number;
  private displayedTrim: number;
  private trimCooldown = 0;
  private slowAccum = 0;
  private fastAccum = 0;
  private fpsSlowAccum = 0;
  private fpsFastAccum = 0;
  private fpsCooldown = 0;
  private settleLeft: number;
  private readonly settleSec: number;
  private settled = false;
  private fpsPolicy: FpsPolicy;
  private refreshHz: number;
  private targetFps: number;
  private ladder: number[];
  private smoothedMs = 16.67;
  private warmupLeft = 2.5;
  private pendingChanged = false;

  constructor(options: QualityGovernorOptions) {
    this.preset = options.preset;
    this.devicePixelRatio = options.devicePixelRatio;
    this.fpsPolicy = options.fpsPolicy ?? resolveFpsPolicy(options.preset);
    this.refreshHz = options.refreshHz && options.refreshHz > 0 ? options.refreshHz : 60;
    const budget = DEFAULT_BUDGETS[this.preset];
    this.ladder = fpsLadderForRefresh(this.refreshHz, budget.floorFps, budget.targetFps);
    this.targetFps = this.clampTarget(options.startTargetFps ?? budget.targetFps);
    this.pacer.setTarget(this.targetFps);
    this.resolution = new ResolutionGovernor({
      basePixelRatio: options.devicePixelRatio,
      maxPixelRatio: budget.maxPixelRatio,
      minPixelRatio: budget.minPixelRatio,
    });
    if (options.startPixelRatio) this.resolution.reset(options.startPixelRatio);
    this.trim = Math.max(0, Math.min(MAX_RUNTIME_TRIM, options.startTrim ?? 0));
    this.displayedTrim = this.trim;
    this.settleSec = options.settleSec ?? 4;
    this.settleLeft = this.settleSec;
  }

  get budget(): QualityBudget {
    return {
      ...trimBudget(DEFAULT_BUDGETS[this.preset], this.trim, Math.min(1, Math.abs(this.displayedTrim - Math.floor(this.displayedTrim)) || 1)),
      targetFps: this.targetFps,
      fpsPolicy: this.fpsPolicy,
    };
  }

  snapshot(): QualityGovernorStep {
    return this.buildStep(false, "hold", true);
  }

  setPreset(preset: QualityPresetId, devicePixelRatio: number, fpsPolicy?: FpsPolicy): void {
    this.preset = preset;
    this.devicePixelRatio = devicePixelRatio;
    this.fpsPolicy = fpsPolicy ?? resolveFpsPolicy(preset);
    const budget = DEFAULT_BUDGETS[preset];
    this.ladder = fpsLadderForRefresh(this.refreshHz, budget.floorFps, budget.targetFps);
    this.targetFps = this.clampTarget(budget.targetFps);
    this.pacer.setTarget(this.targetFps);
    this.resolution = new ResolutionGovernor({
      basePixelRatio: devicePixelRatio,
      maxPixelRatio: budget.maxPixelRatio,
      minPixelRatio: budget.minPixelRatio,
    });
    this.trim = 0;
    this.displayedTrim = 0;
    this.settled = false;
    this.settleLeft = this.settleSec;
    this.warmupLeft = 2.5;
    this.pendingChanged = true;
    this.fpsSlowAccum = 0;
    this.fpsFastAccum = 0;
    this.fpsCooldown = 0;
  }

  step(dtSec: number): QualityGovernorStep {
    let direction: "down" | "up" | "hold" = "hold";
    let changed = this.pendingChanged;
    this.pendingChanged = false;
    const paced = this.pacer.step(Number.isFinite(dtSec) && dtSec > 0 ? dtSec : 1 / this.targetFps);

    if (this.fpsPolicy === "quality-first") {
      const qualityStep = this.stepQualityFirst(dtSec);
      direction = qualityStep.direction;
      changed = changed || qualityStep.changed;
    } else {
      const res = this.resolution.step(dtSec);
      direction = res.direction;
      changed = changed || res.changed;
      this.smoothedMs = this.resolution.frameMs;
      const trimStep = this.stepTrim(dtSec, res.changed);
      if (trimStep.changed) {
        changed = true;
        direction = trimStep.direction;
      }
    }

    if (!changed && direction === "hold" && Number.isFinite(dtSec) && dtSec > 0 && dtSec <= 0.25) {
      this.settleLeft = Math.max(0, this.settleLeft - dtSec);
      if (this.settleLeft === 0) this.settled = true;
    }

    return this.buildStep(changed, direction, paced.present, paced.frameDt);
  }

  private clampTarget(fps: number): number {
    if (this.ladder.includes(fps)) return fps;
    const ceiling = this.ladder[0] ?? 60;
    const floor = this.ladder[this.ladder.length - 1] ?? 30;
    if (fps >= ceiling) return ceiling;
    if (fps <= floor) return floor;
    return this.ladder.find((step) => step <= fps) ?? floor;
  }

  private atFpsFloor(): boolean {
    const floor = this.ladder[this.ladder.length - 1] ?? DEFAULT_BUDGETS[this.preset].floorFps;
    return this.targetFps <= floor + 0.1;
  }

  private qualityHeld(): boolean {
    return this.trim === 0 && this.resolution.scale >= 0.999;
  }

  private stepQualityFirst(dtSec: number): { changed: boolean; direction: "down" | "up" | "hold" } {
    if (!Number.isFinite(dtSec) || dtSec <= 0 || dtSec > 0.25) {
      return { changed: false, direction: "hold" };
    }
    this.smoothedMs += (dtSec * 1000 - this.smoothedMs) * 0.18;
    if (this.warmupLeft > 0) {
      this.warmupLeft = Math.max(0, this.warmupLeft - dtSec);
      return { changed: false, direction: "hold" };
    }
    if (this.fpsCooldown > 0) this.fpsCooldown = Math.max(0, this.fpsCooldown - dtSec);

    const budgetMs = 1000 / this.targetFps;
    const slow = this.smoothedMs > budgetMs * 1.1;
    const fast = this.smoothedMs < budgetMs * 0.92;

    if (this.fpsCooldown <= 0 && slow && !this.atFpsFloor()) {
      this.fpsSlowAccum += dtSec;
      this.fpsFastAccum = 0;
      if (this.fpsSlowAccum >= 1.5) {
        const next = nextLowerFps(this.targetFps, this.ladder);
        this.fpsSlowAccum = 0;
        if (next < this.targetFps) {
          this.targetFps = next;
          this.pacer.setTarget(this.targetFps);
          this.fpsCooldown = 1.25;
          this.settled = false;
          this.settleLeft = this.settleSec;
          return { changed: true, direction: "down" };
        }
      }
      return { changed: false, direction: "hold" };
    }

    if (this.atFpsFloor() && (slow || !this.qualityHeld())) {
      if (slow) {
        const res = this.resolution.step(dtSec);
        const trimStep = this.stepTrim(dtSec, res.changed);
        if (res.changed || trimStep.changed) {
          return { changed: true, direction: "down" };
        }
      } else if (fast) {
        const restored = this.restoreQuality(dtSec);
        if (restored) return { changed: true, direction: "up" };
      }
    }

    if (this.fpsCooldown <= 0 && fast && this.qualityHeld() && this.targetFps < (this.ladder[0] ?? 60)) {
      this.fpsFastAccum += dtSec;
      this.fpsSlowAccum = 0;
      if (this.fpsFastAccum >= 3.2) {
        const next = nextHigherFps(this.targetFps, this.ladder);
        this.fpsFastAccum = 0;
        if (next > this.targetFps) {
          this.targetFps = next;
          this.pacer.setTarget(this.targetFps);
          this.fpsCooldown = 1.25;
          this.settled = false;
          this.settleLeft = this.settleSec;
          return { changed: true, direction: "up" };
        }
      }
    } else if (!slow) {
      this.fpsSlowAccum = Math.max(0, this.fpsSlowAccum - dtSec * 0.5);
      if (!fast) this.fpsFastAccum = Math.max(0, this.fpsFastAccum - dtSec * 0.5);
    }

    return { changed: false, direction: "hold" };
  }

  private restoreQuality(dtSec: number): boolean {
    const budget = DEFAULT_BUDGETS[this.preset];
    if (this.trim > 0 && this.smoothedMs < 1000 / this.targetFps * 0.92) {
      this.fastAccum += dtSec;
      if (this.fastAccum >= 3.4) {
        this.trim -= 1;
        this.fastAccum = 0;
        this.trimCooldown = 1.4;
        this.settled = false;
        this.settleLeft = this.settleSec;
        return true;
      }
      return false;
    }
    if (this.resolution.pixelRatio < Math.min(this.devicePixelRatio, budget.maxPixelRatio) - 0.001) {
      const res = this.resolution.step(Math.min(dtSec, 0.012));
      return res.changed;
    }
    return false;
  }

  private stepTrim(dtSec: number, resolutionChanged: boolean): { changed: boolean; direction: "down" | "up" | "hold" } {
    const budget = DEFAULT_BUDGETS[this.preset];
    const atFloor = this.resolution.pixelRatio <= budget.minPixelRatio + 0.001;
    const atCeiling = this.resolution.scale >= 0.999;
    let changed = false;
    let direction: "down" | "up" | "hold" = "hold";

    if (Number.isFinite(dtSec) && dtSec > 0 && dtSec <= 0.25) {
      this.displayedTrim += (this.trim - this.displayedTrim) * Math.min(1, dtSec * 3);
      if (this.trimCooldown > 0) this.trimCooldown = Math.max(0, this.trimCooldown - dtSec);
      const frameMs = this.fpsPolicy === "quality-first" ? this.smoothedMs : this.resolution.frameMs;
      const slowMs = this.fpsPolicy === "quality-first" ? (1000 / this.targetFps) * 1.1 : 21;
      const fastMs = this.fpsPolicy === "quality-first" ? (1000 / this.targetFps) * 0.92 : 15.2;

      if (this.trimCooldown <= 0 && atFloor && frameMs > slowMs && this.trim < MAX_RUNTIME_TRIM) {
        this.slowAccum += dtSec;
        this.fastAccum = 0;
        if (this.slowAccum >= 1.6) {
          this.trim += 1;
          this.slowAccum = 0;
          this.trimCooldown = 1.4;
          changed = true;
          direction = "down";
          this.settled = false;
          this.settleLeft = this.settleSec;
        }
      } else if (this.trimCooldown <= 0 && atCeiling && frameMs < fastMs && this.trim > 0) {
        this.fastAccum += dtSec;
        this.slowAccum = 0;
        if (this.fastAccum >= 3.4) {
          this.trim -= 1;
          this.fastAccum = 0;
          this.trimCooldown = 1.4;
          changed = true;
          direction = "up";
          this.settled = false;
          this.settleLeft = this.settleSec;
        }
      } else if (!resolutionChanged) {
        this.slowAccum = Math.max(0, this.slowAccum - dtSec * 0.5);
        this.fastAccum = Math.max(0, this.fastAccum - dtSec * 0.5);
      }
    }
    return { changed, direction };
  }

  private buildStep(
    changed: boolean,
    direction: "down" | "up" | "hold",
    present: boolean,
    pacedDt = 1 / this.targetFps,
  ): QualityGovernorStep {
    const blend = 1 - Math.min(1, Math.abs(this.trim - this.displayedTrim));
    return {
      changed,
      present,
      pixelRatio: this.resolution.pixelRatio,
      scale: this.resolution.scale,
      trim: this.trim,
      budget: {
        ...trimBudget(DEFAULT_BUDGETS[this.preset], Math.max(this.trim, Math.ceil(this.displayedTrim - 0.001)), blend),
        targetFps: this.targetFps,
        fpsPolicy: this.fpsPolicy,
      },
      viewmodelLod: VIEWMODEL_LOD,
      smoothedMs: this.smoothedMs,
      direction,
      settled: this.settled,
      targetFps: this.targetFps,
      fpsPolicy: this.fpsPolicy,
      pacedDt,
    };
  }
}
