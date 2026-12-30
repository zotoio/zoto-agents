import { probeQualityPreset, probeQualityPresetAsync, extractGpuRenderer } from "./detect.ts";
import { QualityGovernor, type QualityGovernorStep } from "./governor.ts";
import {
  loadQualityOverride,
  loadSettledQuality,
  qualityStorageKeys,
  saveQualityOverride,
  saveSettledQuality,
} from "./persist.ts";
import { DEFAULT_BUDGETS, effectivePixelRatio, resolveFpsPolicy } from "./preset.ts";
import {
  QUALITY_OVERRIDE_LABELS,
  QUALITY_OVERRIDES,
  VIEWMODEL_LOD,
  type FpsPolicy,
  type QualityOverride,
  type QualityPresetId,
} from "./types.ts";

export interface AdaptiveQualityHandle {
  override: QualityOverride;
  preset: QualityPresetId;
  targetFps: number;
  fpsPolicy: FpsPolicy;
  viewmodelLod: typeof VIEWMODEL_LOD;
  step(dtSec: number): QualityGovernorStep;
  current(): QualityGovernorStep;
  setOverride(next: QualityOverride): void;
  applyPixelRatio(setPixelRatio: (ratio: number) => void): void;
}

export interface CreateAdaptiveQualityOptions {
  gameId: string;
  canvas?: HTMLCanvasElement | null;
  mount?: HTMLElement | null;
}

function currentDpr(): number {
  return typeof window !== "undefined" && window.devicePixelRatio > 0 ? window.devicePixelRatio : 1;
}

function currentRefreshHz(): number {
  if (typeof screen !== "undefined" && "refreshRate" in screen) {
    const rate = Number((screen as Screen & { refreshRate?: number }).refreshRate);
    if (Number.isFinite(rate) && rate > 0) return rate;
  }
  return 60;
}

function mountOverrideControl(
  mount: HTMLElement,
  value: QualityOverride,
  onChange: (next: QualityOverride) => void,
): HTMLSelectElement {
  const wrap = document.createElement("label");
  wrap.id = "quality-override";
  wrap.style.cssText =
    "pointer-events:auto;display:flex;gap:8px;align-items:center;align-self:flex-end;font-size:14px;background:rgba(15,23,42,.72);padding:6px 8px;border-radius:8px;";
  wrap.append("Quality");
  const select = document.createElement("select");
  select.setAttribute("aria-label", "Graphics quality");
  for (const id of QUALITY_OVERRIDES) {
    const option = document.createElement("option");
    option.value = id;
    option.textContent = QUALITY_OVERRIDE_LABELS[id];
    select.append(option);
  }
  select.value = value;
  select.addEventListener("change", () => onChange(select.value as QualityOverride));
  wrap.append(select);
  mount.append(wrap);
  return select;
}

/** Boots capability-based Auto quality, persisted override, and the runtime governor. */
export function createAdaptiveQuality(options: CreateAdaptiveQualityOptions): AdaptiveQualityHandle {
  const keys = qualityStorageKeys(options.gameId);
  let override = loadQualityOverride(keys.override);
  const canvas = options.canvas ?? (typeof document !== "undefined" ? document.querySelector("canvas") : null);
  const gl = canvas?.getContext("webgl2") ?? canvas?.getContext("webgl") ?? null;
  const gpuRenderer = extractGpuRenderer(gl);
  const probed = probeQualityPreset(override, gpuRenderer);
  const settled = override === "auto" ? loadSettledQuality(keys.settled) : null;
  let preset: QualityPresetId = override === "auto" && settled ? settled.preset : probed.preset;
  let fpsPolicy: FpsPolicy = settled?.fpsPolicy ?? resolveFpsPolicy(preset, probed.profile);
  const governor = new QualityGovernor({
    preset,
    devicePixelRatio: currentDpr(),
    startPixelRatio: settled?.pixelRatio,
    startTrim: settled?.trim,
    startTargetFps: settled?.targetFps,
    fpsPolicy,
    refreshHz: currentRefreshHz(),
  });

  const applyResolved = (nextPreset: QualityPresetId) => {
    preset = nextPreset;
    fpsPolicy = resolveFpsPolicy(preset, probed.profile);
    governor.setPreset(preset, currentDpr(), fpsPolicy);
  };

  const handle: AdaptiveQualityHandle = {
    get override() {
      return override;
    },
    get preset() {
      return preset;
    },
    get targetFps() {
      return governor.snapshot().targetFps;
    },
    get fpsPolicy() {
      return fpsPolicy;
    },
    viewmodelLod: VIEWMODEL_LOD,
    current() {
      return governor.snapshot();
    },
    step(dtSec: number) {
      const result = governor.step(dtSec);
      if (override === "auto" && result.settled) {
        saveSettledQuality(keys.settled, {
          preset,
          pixelRatio: result.pixelRatio,
          trim: result.trim,
          targetFps: result.targetFps,
          fpsPolicy: result.fpsPolicy,
        });
      }
      return result;
    },
    setOverride(next: QualityOverride) {
      override = next;
      saveQualityOverride(keys.override, override);
      if (override === "auto") {
        const again = probeQualityPreset("auto", gpuRenderer);
        const saved = loadSettledQuality(keys.settled);
        applyResolved(saved?.preset ?? again.preset);
      } else {
        applyResolved(override);
      }
      if (select) select.value = override;
    },
    applyPixelRatio(setPixelRatio) {
      const budget = DEFAULT_BUDGETS[preset];
      setPixelRatio(effectivePixelRatio(currentDpr(), budget, governor.resolution.scale));
    },
  };

  let select: HTMLSelectElement | null = null;
  const mount = options.mount ?? (typeof document !== "undefined" ? document.getElementById("hud") : null);
  if (mount) {
    select = mountOverrideControl(mount, override, (next) => handle.setOverride(next));
  }

  void probeQualityPresetAsync(override, gpuRenderer).then((asyncProbe) => {
    if (override !== "auto") return;
    if (settled) return;
    if (asyncProbe.preset !== preset) applyResolved(asyncProbe.preset);
    else {
      const nextPolicy = resolveFpsPolicy(preset, asyncProbe.profile);
      if (nextPolicy !== fpsPolicy) applyResolved(preset);
    }
  });

  return handle;
}
