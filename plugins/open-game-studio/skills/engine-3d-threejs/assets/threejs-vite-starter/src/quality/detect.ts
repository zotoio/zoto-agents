import type { DeviceProfile, DeviceSignals, GpuTier, QualityOverride, QualityPresetId } from "./types.ts";

const SOFTWARE_GPU_RE = /swiftshader|llvmpipe|software|basic render|subzero/i;
const MOBILE_GPU_RE = /adreno|mali|apple gpu|powervr|xclipse|videocore|immortalis|vivante|tegra/i;
const DISCRETE_GPU_RE = /nvidia|geforce|rtx|gtx|radeon rx|radeon pro|apple m[1-9]|arc a\d/i;
const INTEGRATED_GPU_RE = /intel|uhd graphics|iris|radeon graphics|vega \d|apple gpu/i;
const MOBILE_UA_RE = /android|iphone|ipad|ipod|mobile|blackberry|iemobile|opera mini/i;

/** Reads UNMASKED_RENDERER_WEBGL without throwing if the extension is unavailable. */
export function extractGpuRenderer(gl: WebGLRenderingContext | WebGL2RenderingContext | null | undefined): string {
  if (!gl) return "";
  try {
    const ext = gl.getExtension("WEBGL_debug_renderer_info");
    if (ext) return String(gl.getParameter(ext.UNMASKED_RENDERER_WEBGL) ?? "");
    return String(gl.getParameter(gl.RENDERER) ?? "");
  } catch {
    return "";
  }
}

/** Reads a WebGPU adapter label when `navigator.gpu` is present. */
export async function extractGpuAdapter(): Promise<string> {
  try {
    const gpu = (navigator as Navigator & { gpu?: { requestAdapter: () => Promise<{ info?: { vendor?: string; architecture?: string; device?: string; description?: string } } | null> } }).gpu;
    if (!gpu?.requestAdapter) return "";
    const adapter = await gpu.requestAdapter();
    if (!adapter) return "";
    const info = adapter.info;
    return [info?.vendor, info?.architecture, info?.device, info?.description].filter(Boolean).join(" ");
  } catch {
    return "";
  }
}

export function classifyGpuTier(renderer: string): GpuTier {
  const gpu = renderer.trim();
  if (!gpu) return "unknown";
  if (SOFTWARE_GPU_RE.test(gpu)) return "software";
  if (MOBILE_GPU_RE.test(gpu) && !DISCRETE_GPU_RE.test(gpu)) return "mobile";
  if (DISCRETE_GPU_RE.test(gpu)) return "discrete";
  if (INTEGRATED_GPU_RE.test(gpu)) return "integrated";
  return "unknown";
}

function screenPixelCount(): number {
  if (typeof window === "undefined") return 1280 * 720;
  const dpr = typeof window.devicePixelRatio === "number" && window.devicePixelRatio > 0 ? window.devicePixelRatio : 1;
  const w = window.screen?.width || window.innerWidth || 1280;
  const h = window.screen?.height || window.innerHeight || 720;
  return Math.round(w * h * dpr * dpr);
}

/** Collects browser capability signals safely (returns desktop defaults in SSR/Node). */
export function collectDeviceSignals(gpuRenderer = "", gpuAdapter = ""): DeviceSignals {
  if (typeof window === "undefined" || typeof navigator === "undefined") {
    return {
      coarsePointer: false,
      anyCoarsePointer: false,
      maxTouchPoints: 0,
      hasTouchStart: false,
      viewportWidth: 1280,
      viewportHeight: 720,
      devicePixelRatio: 1,
      gpuRenderer,
      gpuAdapter,
      gpuTier: classifyGpuTier(gpuAdapter || gpuRenderer),
      screenPixelCount: 1280 * 720,
    };
  }
  const mm = typeof window.matchMedia === "function" ? window.matchMedia.bind(window) : null;
  const nav = navigator as Navigator & {
    userAgentData?: { mobile?: boolean };
    deviceMemory?: number;
    connection?: { saveData?: boolean };
  };
  const renderer = gpuAdapter || gpuRenderer;
  const signals: DeviceSignals = {
    coarsePointer: mm ? mm("(pointer: coarse)").matches : false,
    anyCoarsePointer: mm ? mm("(any-pointer: coarse)").matches : false,
    maxTouchPoints: typeof navigator.maxTouchPoints === "number" ? navigator.maxTouchPoints : 0,
    hasTouchStart: "ontouchstart" in window,
    userAgent: typeof navigator.userAgent === "string" ? navigator.userAgent : undefined,
    viewportWidth: window.innerWidth || 1280,
    viewportHeight: window.innerHeight || 720,
    devicePixelRatio: typeof window.devicePixelRatio === "number" && window.devicePixelRatio > 0 ? window.devicePixelRatio : 1,
    gpuRenderer,
    gpuAdapter,
    gpuTier: classifyGpuTier(renderer),
    screenPixelCount: screenPixelCount(),
    saveData: nav.connection?.saveData === true,
  };
  if (typeof nav.userAgentData?.mobile === "boolean") signals.userAgentDataMobile = nav.userAgentData.mobile;
  if (typeof nav.deviceMemory === "number" && Number.isFinite(nav.deviceMemory)) signals.deviceMemoryGb = nav.deviceMemory;
  if (typeof navigator.hardwareConcurrency === "number" && Number.isFinite(navigator.hardwareConcurrency)) {
    signals.hardwareConcurrency = navigator.hardwareConcurrency;
  }
  return signals;
}

/** Adds WebGPU adapter info and Battery Status / power-saving hints when the browser exposes them. */
export async function collectDeviceSignalsAsync(gpuRenderer = ""): Promise<DeviceSignals> {
  const gpuAdapter = await extractGpuAdapter();
  const signals = collectDeviceSignals(gpuRenderer, gpuAdapter);
  const nav = typeof navigator === "undefined" ? null : (navigator as Navigator & {
    getBattery?: () => Promise<{ charging: boolean; level: number }>;
  });
  if (nav?.getBattery) {
    try {
      const battery = await nav.getBattery();
      signals.batteryCharging = battery.charging;
      signals.batteryLevel = battery.level;
      signals.powerSaving = battery.charging === false && battery.level <= 0.2;
    } catch {
      // Battery Status is optional and may be blocked.
    }
  }
  if (signals.saveData) signals.powerSaving = true;
  return signals;
}

function stepDown(preset: QualityPresetId): QualityPresetId {
  if (preset === "ultra") return "high";
  if (preset === "high") return "medium";
  if (preset === "medium") return "low";
  if (preset === "mobile") return "low";
  return "low";
}

/** Classifies a device from raw capability signals and picks the recommended Auto preset. */
export function classifyDevice(signals: DeviceSignals, desktopDefault: QualityPresetId = "ultra"): DeviceProfile {
  const gpu = `${signals.gpuAdapter ?? ""} ${signals.gpuRenderer ?? ""}`.trim();
  const ua = signals.userAgent ?? "";
  const gpuTier = signals.gpuTier ?? classifyGpuTier(gpu);
  const isSoftwareRenderer = gpuTier === "software" || SOFTWARE_GPU_RE.test(gpu);
  const isMobileGpu = gpuTier === "mobile" || MOBILE_GPU_RE.test(gpu);
  const minDim = Math.min(signals.viewportWidth, signals.viewportHeight);
  const maxDim = Math.max(signals.viewportWidth, signals.viewportHeight);
  const isMobileViewport = minDim > 0 && minDim <= 560 && maxDim <= 1024;
  const hasTouch = signals.maxTouchPoints > 0 || signals.hasTouchStart;
  const uaMobile = signals.userAgentDataMobile === true || (signals.userAgentDataMobile === undefined && MOBILE_UA_RE.test(ua));
  const isTouchPrimary = signals.coarsePointer || uaMobile || (hasTouch && isMobileViewport);

  const isMobile =
    signals.userAgentDataMobile === true ||
    (signals.coarsePointer && (hasTouch || isMobileViewport || uaMobile)) ||
    (hasTouch && isMobileViewport) ||
    (uaMobile && (hasTouch || signals.anyCoarsePointer === true || isMobileViewport));

  const mem = signals.deviceMemoryGb;
  const cores = signals.hardwareConcurrency;
  const pixels = signals.screenPixelCount ?? signals.viewportWidth * signals.viewportHeight * (signals.devicePixelRatio || 1) ** 2;
  const heavyFill = pixels >= 2560 * 1440 * 2;
  const powerSaving = signals.powerSaving === true || signals.saveData === true;
  const isLowPower =
    isSoftwareRenderer ||
    powerSaving ||
    (mem !== undefined && mem <= 4) ||
    (cores !== undefined && cores <= 4) ||
    (isMobile && ((mem !== undefined && mem <= 6) || (cores !== undefined && cores <= 6) || isMobileGpu));

  let recommendedPreset: QualityPresetId = desktopDefault;
  if (isSoftwareRenderer) {
    recommendedPreset = "low";
  } else if (isMobile) {
    recommendedPreset = "mobile";
  } else if ((mem !== undefined && mem <= 4) || (cores !== undefined && cores <= 2)) {
    recommendedPreset = "low";
  } else if (gpuTier === "integrated" && ((mem !== undefined && mem <= 8) || (cores !== undefined && cores <= 4))) {
    recommendedPreset = "medium";
  } else if (gpuTier === "integrated") {
    recommendedPreset = "high";
  } else if (heavyFill && gpuTier !== "discrete") {
    recommendedPreset = "high";
  }

  if (powerSaving) recommendedPreset = stepDown(recommendedPreset);
  if (isLowPower && recommendedPreset === "ultra") recommendedPreset = "high";

  return {
    isSoftwareRenderer,
    isMobileGpu,
    isMobileViewport,
    isTouchPrimary,
    isMobile,
    isLowPower,
    gpuTier,
    recommendedPreset,
  };
}

/** Resolves an explicit user override or picks via device classification when set to "auto". */
export function resolveQualityPreset(
  override: QualityOverride,
  signals: DeviceSignals,
  desktopDefault: QualityPresetId = "ultra",
): QualityPresetId {
  if (override !== "auto") return override;
  return classifyDevice(signals, desktopDefault).recommendedPreset;
}

/** Convenience helper combining live browser signal collection and preset resolution. */
export function probeQualityPreset(
  override: QualityOverride = "auto",
  gpuRenderer = "",
  desktopDefault: QualityPresetId = "ultra",
): { preset: QualityPresetId; profile: DeviceProfile; signals: DeviceSignals } {
  const signals = collectDeviceSignals(gpuRenderer);
  const profile = classifyDevice(signals, desktopDefault);
  const preset = override === "auto" ? profile.recommendedPreset : override;
  return { preset, profile, signals };
}

export async function probeQualityPresetAsync(
  override: QualityOverride = "auto",
  gpuRenderer = "",
  desktopDefault: QualityPresetId = "ultra",
): Promise<{ preset: QualityPresetId; profile: DeviceProfile; signals: DeviceSignals }> {
  const signals = await collectDeviceSignalsAsync(gpuRenderer);
  const profile = classifyDevice(signals, desktopDefault);
  const preset = override === "auto" ? profile.recommendedPreset : override;
  return { preset, profile, signals };
}
