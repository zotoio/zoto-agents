/** Mirrors `@demos/quality` in zotoio/D20-games (`packages/quality`). Keep these ids and labels identical. */
export const QUALITY_PRESETS = ["mobile", "low", "medium", "high", "ultra"] as const;
export type QualityPresetId = (typeof QUALITY_PRESETS)[number];

export const QUALITY_OVERRIDES = ["auto", ...QUALITY_PRESETS] as const;
export type QualityOverride = (typeof QUALITY_OVERRIDES)[number];

export const QUALITY_OVERRIDE_LABELS: Readonly<Record<QualityOverride, string>> = {
  auto: "Auto",
  mobile: "Mobile",
  low: "Low",
  medium: "Medium",
  high: "High",
  ultra: "Ultra",
};

/** First-person hands and held objects stay at LOD0 on every preset. */
export const VIEWMODEL_LOD = 0;

/** Mobile / low-power default: keep the starting visual tier and lock a lower fps first. */
export const FPS_POLICIES = ["quality-first", "fps-first"] as const;
export type FpsPolicy = (typeof FPS_POLICIES)[number];

/** Named fps targets. The governor only locks rates that divide the display refresh. */
export const FPS_LADDER = [60, 40, 30] as const;
export type FpsTarget = (typeof FPS_LADDER)[number];

export type GpuTier = "software" | "mobile" | "integrated" | "discrete" | "unknown";

export interface DeviceSignals {
  coarsePointer: boolean;
  anyCoarsePointer?: boolean;
  maxTouchPoints: number;
  hasTouchStart: boolean;
  userAgentDataMobile?: boolean;
  userAgent?: string;
  viewportWidth: number;
  viewportHeight: number;
  devicePixelRatio: number;
  deviceMemoryGb?: number;
  hardwareConcurrency?: number;
  gpuRenderer?: string;
  gpuAdapter?: string;
  gpuTier?: GpuTier;
  screenPixelCount?: number;
  saveData?: boolean;
  batteryCharging?: boolean;
  batteryLevel?: number;
  powerSaving?: boolean;
}

export interface DeviceProfile {
  isSoftwareRenderer: boolean;
  isMobileGpu: boolean;
  isMobileViewport: boolean;
  isTouchPrimary: boolean;
  isMobile: boolean;
  isLowPower: boolean;
  gpuTier: GpuTier;
  recommendedPreset: QualityPresetId;
}

export interface QualityBudget {
  id: QualityPresetId;
  maxPixelRatio: number;
  minPixelRatio: number;
  anisotropyCap: number;
  farScale: number;
  fogDensityScale: number;
  /** Multiplier < 1 switches LODs (e.g. -lod1 / -lod2) earlier. Viewmodels ignore this and stay at LOD0. */
  lodBias: number;
  foliageDensity: number;
  shadowMapSize: number;
  shadowDistanceScale: number;
  shadowCascades: number;
  particleScale: number;
  crowdScale: number;
  fireScale: number;
  lightBudgetScale: number;
  postEnabled: boolean;
  bloomEnabled: boolean;
  samples: number;
  targetFps: number;
  floorFps: number;
  /** `quality-first` on mobile/low-power; `fps-first` on capable desktop hardware. */
  fpsPolicy: FpsPolicy;
}

export interface SettledQuality {
  preset: QualityPresetId;
  pixelRatio: number;
  trim: number;
  targetFps?: number;
  fpsPolicy?: FpsPolicy;
}
