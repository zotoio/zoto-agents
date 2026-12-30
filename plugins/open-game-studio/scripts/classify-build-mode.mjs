#!/usr/bin/env node
/**
 * Complexity classifier and mode-switch logger for Open Game Studio (D20) build modes.
 *
 * Modes:
 *   - Fast Track  (fast-track):  0–4 pts  — single agent, straight to polished playable build
 *   - Staged      (staged):      5–10 pts — quick win first, guided refinement ladder w/ checkpoints
 *   - Full Studio (full-studio): 11–18 pts — multi-agent, parallel art/audio/systems/QA lanes
 *
 * Every mode passes the exact same release gates (Fast Track skips stages, not quality).
 *
 * CLI examples:
 *   node scripts/classify-build-mode.mjs --text "Single-screen one-verb arcade loop in 2D browser"
 *   node scripts/classify-build-mode.mjs --scope 1 --mechanics 1 --assets 2 --audio 1 --multiplayer 0 --campaign 1 --platforms 1 --json
 *   node scripts/classify-build-mode.mjs --switch --from fast-track --to staged --reason "Added crafting and second biome" --json
 *   node scripts/classify-build-mode.mjs --table
 */

import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { pathToFileURL } from "node:url";

export const THRESHOLDS = Object.freeze({
  fastTrackMax: 4,
  stagedMax: 10,
  maxTotal: 18,
});

export const BUILD_MODES = Object.freeze(["fast-track", "staged", "full-studio"]);

export const MODE_RANK = Object.freeze({
  "fast-track": 0,
  staged: 1,
  "full-studio": 2,
});

export const MODE_METADATA = Object.freeze({
  "fast-track": Object.freeze({
    id: "fast-track",
    label: "Fast Track",
    scoreRange: `0–${THRESHOLDS.fastTrackMax}`,
    agents: "Single agent",
    summary:
      "Goes straight from the user's idea to a polished, playable build — skips grey box and early ladder rungs as separate stages while enforcing every release gate.",
    switchCommand: "switch to Fast Track",
  }),
  staged: Object.freeze({
    id: "staged",
    label: "Staged",
    scoreRange: `${THRESHOLDS.fastTrackMax + 1}–${THRESHOLDS.stagedMax}`,
    agents: "Single agent (optional specialist splits after Rung 4)",
    summary:
      "Quick-win vertical slice first, then the guided refinement ladder (Rungs 0–8) with playtest checkpoints and multi-select refinement questions.",
    switchCommand: "switch to Staged",
  }),
  "full-studio": Object.freeze({
    id: "full-studio",
    label: "Full Studio",
    scoreRange: `${THRESHOLDS.stagedMax + 1}–${THRESHOLDS.maxTotal}`,
    agents: "Multi-agent parallel lanes (art, audio, systems, QA)",
    summary:
      "Multi-stage studio pipeline with explicit file ownership, typed event contracts, parallel lanes, and deterministic GPU handoff once approved.",
    switchCommand: "switch to Full Studio",
  }),
});

export const SHARED_RELEASE_GATES = Object.freeze([
  "visual_qa_jev",
  "tests_and_build",
  "ultra_60fps_fallbacks",
  "adaptive_quality",
  "mobile_touch_support",
  "intro_video_zoto",
  "adaptive_soundtrack",
  "security_scan",
  "mechanic_onboarding_and_help",
  "hero_viewmodel_quality",
]);

export const SCORING_TABLE = Object.freeze([
  Object.freeze({
    id: "scope",
    label: "Scope",
    max: 3,
    levels: Object.freeze([
      { score: 0, label: "Single-screen / jam / tiny loop" },
      { score: 1, label: "Focused multi-level or compact arena" },
      { score: 2, label: "Multiple biomes, zones, or rich progression" },
      { score: 3, label: "Large expansive world or multi-game monorepo" },
    ]),
  }),
  Object.freeze({
    id: "mechanics",
    label: "Mechanic count & novelty",
    max: 3,
    levels: Object.freeze([
      { score: 0, label: "1 core verb, familiar loop" },
      { score: 1, label: "2–4 mechanics or focused novel variant" },
      { score: 2, label: "5–7 interacting mechanics or complete break" },
      { score: 3, label: "8+ interconnected systems, deep simulation, or hostile homage" },
    ]),
  }),
  Object.freeze({
    id: "assets",
    label: "Asset needs (2D/3D, characters, custom models)",
    max: 3,
    levels: Object.freeze([
      { score: 0, label: "Simple 2D shapes, procedural primitives, or minimal kit" },
      { score: 1, label: "Custom 2D sprites/tiles or basic 3D props" },
      { score: 2, label: "3D world with stylized models, PBR, or viewmodels" },
      { score: 3, label: "Custom rigged characters, hero PBR/LoRA/TRELLIS.2 models, or bespoke animation" },
    ]),
  }),
  Object.freeze({
    id: "audio",
    label: "Audio needs",
    max: 2,
    levels: Object.freeze([
      { score: 0, label: "Minimal adaptive synth / jsfxr feedback" },
      { score: 1, label: "Track-seeded adaptive MusicSeed soundtrack + musical SFX" },
      { score: 2, label: "Full 4-pillar stack (Tone.js + ACE-Step + jsfxr + Kokoro voice/lip-sync)" },
    ]),
  }),
  Object.freeze({
    id: "multiplayer",
    label: "Multiplayer",
    max: 3,
    levels: Object.freeze([
      { score: 0, label: "Single-player only" },
      { score: 1, label: "Local pass-and-play or shared-screen" },
      { score: 2, label: "Peer/co-op session or simple lobby" },
      { score: 3, label: "Authoritative online multiplayer (Colyseus / netcode / matchmaking)" },
    ]),
  }),
  Object.freeze({
    id: "campaign",
    label: "Campaign length",
    max: 2,
    levels: Object.freeze([
      { score: 0, label: "Endless, score-attack, or single short session (<10 min)" },
      { score: 1, label: "Short handcrafted campaign or multi-stage run (10–60 min)" },
      { score: 2, label: "Long multi-chapter campaign, quests, saves, or meta-progression (>1 hr)" },
    ]),
  }),
  Object.freeze({
    id: "platforms",
    label: "Platform targets",
    max: 2,
    levels: Object.freeze([
      { score: 0, label: "Browser only (desktop + responsive mobile web)" },
      { score: 1, label: "Browser + one packaged target (Tauri desktop or Capacitor mobile)" },
      { score: 2, label: "Multi-platform (web + desktop + mobile/native engine)" },
    ]),
  }),
]);

const DIMENSION_MAX = Object.fromEntries(SCORING_TABLE.map((d) => [d.id, d.max]));

const MODE_ALIASES = new Map([
  ["fast-track", "fast-track"],
  ["fast track", "fast-track"],
  ["fast_track", "fast-track"],
  ["fasttrack", "fast-track"],
  ["fast", "fast-track"],
  ["staged", "staged"],
  ["stage", "staged"],
  ["ladder", "staged"],
  ["full-studio", "full-studio"],
  ["full studio", "full-studio"],
  ["full_studio", "full-studio"],
  ["fullstudio", "full-studio"],
  ["studio", "full-studio"],
  ["full", "full-studio"],
]);

/**
 * Normalize a build mode identifier or display label to its canonical ID.
 * Throws when unrecognized.
 */
export function normalizeMode(input) {
  if (typeof input !== "string") {
    throw new Error(`Invalid build mode: ${String(input)}. Expected one of: ${BUILD_MODES.join(", ")}`);
  }
  const normalized = MODE_ALIASES.get(input.trim().toLowerCase());
  if (!normalized) {
    throw new Error(`Unknown build mode ${JSON.stringify(input)}. Expected one of: ${BUILD_MODES.join(", ")}`);
  }
  return normalized;
}

function clampScore(dim, value) {
  const max = DIMENSION_MAX[dim];
  const n = Number(value);
  if (!Number.isFinite(n)) return 0;
  return Math.max(0, Math.min(max, Math.round(n)));
}

function extractMaxCount(text, regex) {
  let max = 0;
  for (const match of text.matchAll(regex)) {
    const n = Number(match[1]);
    if (Number.isFinite(n) && n > max) max = n;
  }
  return max;
}

/**
 * Extract heuristic dimension scores from a plain-text game pitch or brief.
 * Uses only neutral structural/scope signals — never assumes a canned concept.
 */
export function extractSignalsFromText(text = "") {
  const t = String(text).toLowerCase();
  const scores = {
    scope: 0,
    mechanics: 0,
    assets: 0,
    audio: 0,
    multiplayer: 0,
    campaign: 0,
    platforms: 0,
  };
  const reasons = [];

  // Explicit numeric signals (allow up to 2 modifier words, e.g. "6 card mechanics", "20 NPC characters")
  const mechanicCount = extractMaxCount(
    t,
    /\b(\d+)\s+(?:[a-z0-9-]+\s+){0,2}(?:mechanics?|verbs?|systems?)\b/g,
  );
  const entityCount = extractMaxCount(
    t,
    /\b(\d+)\s+(?:[a-z0-9-]+\s+){0,2}(?:npcs?|characters?|models?|vehicles?|enemies|bosses|creatures?|units?)\b/g,
  );
  const charCount = extractMaxCount(
    t,
    /\b(\d+)\s+(?:[a-z0-9-]+\s+){0,2}(?:npcs?|characters?|models?)\b/g,
  );
  const stageCount = extractMaxCount(
    t,
    /\b(\d+)\s+(?:[a-z0-9-]+\s+){0,2}(?:levels?|chapters?|stages?|acts?|biomes?|zones?|regions?|worlds?)\b/g,
  );

  // Scope
  if (/\b(monorepo|open[- ]world|sandbox|expansive|massive|mmorpg|multiple games|packages\/)\b/.test(t) || stageCount >= 10) {
    scores.scope = 3;
    reasons.push(stageCount >= 10 ? `${stageCount} levels/zones scope` : "open-world/sandbox/expansive scope");
  } else if (/\b(multi[- ]?biome|multiple (?:zones|biomes|regions|worlds)|hub world|rich progression)\b/.test(t) || stageCount >= 4) {
    scores.scope = 2;
    reasons.push(stageCount >= 4 ? `${stageCount} biomes/chapters scope` : "multi-biome scope");
  } else if (/\b(multi[- ]?level|several levels|few levels|procedural levels?|single[- ]player 3d|compact arena|medium|standard)\b/.test(t) || stageCount >= 2) {
    scores.scope = 1;
    reasons.push(/\bprocedural levels?\b/.test(t) ? "procedural levels scope" : "focused multi-level scope");
  } else if (/\b(single[- ]screen|one[- ]screen|tiny|arcade|jam|weekend|spike|micro)\b/.test(t)) {
    scores.scope = 0;
    reasons.push("compact single-loop scope");
  }

  // Mechanics & novelty — combine explicit count, qualitative cues, and distinct system families
  let mechCountScore = 0;
  if (mechanicCount >= 8) {
    mechCountScore = 3;
    reasons.push(`${mechanicCount} mechanics/systems`);
  } else if (mechanicCount >= 5) {
    mechCountScore = 2;
    reasons.push(`${mechanicCount} mechanics/systems`);
  } else if (mechanicCount >= 2) {
    mechCountScore = 1;
    reasons.push(`${mechanicCount} mechanics/systems`);
  } else if (mechanicCount === 1 || /\b(one[- ]verb|single[- ]verb|1[- ]verb|simple arcade)\b/.test(t)) {
    mechCountScore = 0;
    reasons.push("one-verb loop");
  }

  let mechCueScore = 0;
  if (/\b(many systems|deep simulation|interconnected systems|hostile homage|tech tree|ai squad|navmesh)\b/.test(t)) {
    mechCueScore = 3;
  } else if (/\b(complete break|crafting|inventory|dialogue|branching|physics|destruction|stealth|upgrade tree|deckbuilder|roguelike|roguelite)\b/.test(t)) {
    mechCueScore = 2;
  } else if (/\b(few mechanics|couple of mechanics|2[-–]4 mechanics|novel variant|unlocks?|environment (?:mg|manag)|weapons?|guns?|tools?|shooter|vehicles?)\b/.test(t)) {
    mechCueScore = 1;
  }

  const systemFamilies = [
    ["combat/shooter", /\b(shooter|shooting|combat|guns?|weapons?|fps|tps)\b/],
    ["vehicles", /\b(vehicles?|driving|racing|flying|pilot(?:ing)?|mounted)\b/],
    ["crafting/building/farming", /\b(crafting|base[- ]?build|building|farming|planting|harvest)\b/],
    ["inventory/economy", /\b(inventory|economy|trading|shop|loot)\b/],
    ["dialogue/npcs", /\b(dialogue|branching|quests?|npcs?)\b/],
    ["stealth/ai", /\b(stealth|ai squad|navmesh|patrol)\b/],
    ["deck/cards", /\b(deckbuilder|deck[- ]?build|cards?)\b/],
    ["procedural", /\b(procedural)\b/],
    ["open-world/sandbox", /\b(open[- ]world|sandbox)\b/],
    ["physics/destruction", /\b(physics|destruction|ragdoll)\b/],
    ["progression", /\b(upgrade tree|skill tree|tech tree|meta[- ]?progression|roguelike|roguelite)\b/],
  ].filter(([, re]) => re.test(t)).map(([name]) => name);

  let mechFamilyScore = 0;
  if (systemFamilies.length >= 4) mechFamilyScore = 3;
  else if (systemFamilies.length >= 2) mechFamilyScore = 2;
  else if (systemFamilies.length >= 1) mechFamilyScore = 1;

  scores.mechanics = Math.max(mechCountScore, mechCueScore, mechFamilyScore);
  if (systemFamilies.length >= 2) {
    reasons.push(`systems: ${systemFamilies.join(", ")}`);
  } else if (scores.mechanics >= 1 && mechanicCount === 0) {
    reasons.push(systemFamilies.length === 1 ? `system: ${systemFamilies[0]}` : "a few mechanics");
  }

  // Assets (2D/3D, characters, vehicles, custom models)
  const hasCustomModels = /\bcustom\s+(?:[a-z0-9-]+\s+){0,2}(?:models?|characters?|rigs?|animations?|meshes?|creatures?|vehicles?|assets?)\b/.test(t);
  const hasVehicles = /\bvehicles?\b/.test(t);
  const hasCharacters = /\b(npcs?|characters?)\b/.test(t);
  const isSimpleShapes = /\b(simple\s+2d\s+shapes?|primitives?|procedural\s+primitives?|minimal\s+kit|flat\s+boxes|grey\s?box)\b/.test(t);

  if (
    hasCustomModels
    || charCount >= 5
    || entityCount >= 10
    || (hasVehicles && hasCharacters)
    || /\b(rigged characters?|trellis\.?2?|lora|hy-?motion|kimodo|unirig|uhd|aaa|hero (?:pbr|models?|assets?)|sculpted hands|bespoke animation)\b/.test(t)
  ) {
    scores.assets = 3;
    const parts = [];
    if (hasCustomModels) parts.push("custom models/characters");
    if (entityCount >= 5) parts.push(`${entityCount}+ characters/vehicles/models`);
    else if (hasVehicles && hasCharacters) parts.push("vehicles + characters");
    reasons.push(parts.length > 0 ? parts.join(", ") : "custom characters/hero 3D assets");
  } else if (
    hasVehicles
    || hasCharacters
    || /\b(3d|three\.?js|viewmodel|first[- ]person|pbr|shader|ez-?tree|water|terrain|mesh2motion|vrm)\b/.test(t)
  ) {
    scores.assets = 2;
    reasons.push("3D/vehicle/character assets");
  } else if (
    !isSimpleShapes
    && /\b(custom (?:2d )?sprites?|sprites?|pixelorama|tiled|tilemap|spritesheet|rigby2d|hand[- ]drawn|deckbuilder|cards?)\b/.test(t)
  ) {
    scores.assets = 1;
    reasons.push("custom 2D art/UI");
  } else if (isSimpleShapes) {
    scores.assets = 0;
    reasons.push("simple 2D/minimal shapes");
  }

  // Audio (voice / TTS / dialogue audio / adaptive score)
  if (/\b(voice|voices|voiced|tts|text[- ]to[- ]speech|narration|narrated|dialogue\s+(?:audio|lines?)|lip[- ]?sync|kokoro|4[- ]pillar|ace[- ]step|orchestral|full\s+(?:soundtrack|score))\b/.test(t)) {
    scores.audio = 2;
    reasons.push("voice/TTS/full 4-pillar audio");
  } else if (/\b(adaptive\s+(?:soundtrack|music|score|audio)|musicseed|dynamic\s+(?:audio|music|score)|tone\.?js|stems|actionphraselooper|soundtrack|original\s+score)\b/.test(t)) {
    scores.audio = 1;
    reasons.push("adaptive soundtrack/score");
  } else if (/\b(jsfxr|minimal\s+(?:audio|sfx|synth)|chiptune|beeps?)\b/.test(t)) {
    scores.audio = 0;
    reasons.push("minimal synth/jsfxr audio");
  }

  // Multiplayer
  if (/\b(online|colyseus|authoritative|matchmaking|mmo|multiplayer|pvp|ranked|lobby)\b/.test(t)) {
    scores.multiplayer = 3;
    reasons.push("online multiplayer");
  } else if (/\b(co-?op|lan|networked|peer)\b/.test(t)) {
    scores.multiplayer = 2;
    reasons.push("co-op/networked play");
  } else if (/\b(local (?:multiplayer|2p|two[- ]player)|pass[- ]and[- ]play|split[- ]?screen|shared[- ]screen)\b/.test(t)) {
    scores.multiplayer = 1;
    reasons.push("local multiplayer");
  }

  // Campaign length (campaign/story/levels/chapters/stages)
  const hasCampaignWord = /\b(campaign|story)\b/.test(t);
  const hasLongCampaign = /\b((?:large|long|full|multi[- ]?chapter|story|open[- ]world)\s+campaign|multi[- ]?chapter|meta[- ]progression|save system|quests?|hours? long)\b/.test(t)
    || (hasCampaignWord && /\b(open[- ]world|sandbox|multiplayer|chapters?)\b/.test(t))
    || stageCount >= 8;
  if (hasLongCampaign) {
    scores.campaign = 2;
    reasons.push("full/multi-chapter campaign");
  } else if (hasCampaignWord || /\b(levels?|chapters?|stages?|acts?|progression|boss(?:es)?)\b/.test(t) || stageCount >= 2) {
    scores.campaign = 1;
    reasons.push("multi-level/stage campaign");
  }

  // Platform targets — strip responsive browser qualifiers so "browser only (desktop + mobile web)" stays 0
  const platText = t
    .replace(/\b(?:desktop|mobile)\s+(?:and|&|\+)\s+(?:responsive\s+)?mobile\s+web\b/g, "browser web")
    .replace(/\b(?:desktop|mobile)\s+web\b/g, "browser web")
    .replace(/\bresponsive\s+mobile\b/g, "browser web");

  const platformGroups = [
    ["desktop", /\b(desktop|pc|windows|macos|mac|linux|steam|electron|tauri)\b/],
    ["mobile", /\b(mobile|ios|android|phone|tablet|capacitor)\b/],
    ["console", /\b(console|switch|xbox|playstation|ps5)\b/],
    ["vr", /\b(vr|xr|quest|visionos)\b/],
    ["native", /\b(godot|bevy|unity|unreal|native)\b/],
  ].filter(([, re]) => re.test(platText)).map(([name]) => name);

  if (/\b(multi[- ]?platform|cross[- ]?platform)\b/.test(t) || platformGroups.length >= 2) {
    scores.platforms = 2;
    reasons.push(platformGroups.length >= 2 ? `multi-platform (${platformGroups.join(" + ")})` : "multi-platform targets");
  } else if (platformGroups.length === 1) {
    scores.platforms = 1;
    reasons.push(`packaged platform (${platformGroups[0]})`);
  } else if (/\b(browser|web)\b/.test(t)) {
    scores.platforms = 0;
    reasons.push("browser-only target");
  }

  return { scores, detectedReasons: reasons };
}

/**
 * Classify a game's complexity and recommend a build mode.
 * Accepts either explicit numeric dimension scores, free text (`text`), or both
 * (explicit scores override extracted text signals).
 */
export function classifyBuildMode(input = {}) {
  const fromText = typeof input === "string"
    ? extractSignalsFromText(input)
    : extractSignalsFromText(input.text ?? "");

  const explicit = typeof input === "string" ? {} : input;
  const breakdown = {};
  let total = 0;
  let explicitCount = 0;

  for (const dim of SCORING_TABLE) {
    const hasExplicit = Object.prototype.hasOwnProperty.call(explicit, dim.id) && explicit[dim.id] !== undefined;
    if (hasExplicit) explicitCount += 1;
    const raw = hasExplicit ? explicit[dim.id] : fromText.scores[dim.id];
    const value = clampScore(dim.id, raw);
    breakdown[dim.id] = value;
    total += value;
  }

  const textSignalCount = fromText.detectedReasons.length;
  let confidence = "high";
  if (explicitCount >= 4) {
    confidence = "high";
  } else if (explicitCount >= 2) {
    confidence = "medium";
  } else if (explicitCount === 1) {
    confidence = textSignalCount >= 3 ? "high" : "medium";
  } else if (textSignalCount <= 1) {
    confidence = "low";
  } else if (textSignalCount === 2) {
    confidence = "medium";
  }
  const needsModeConfirmation = confidence === "low";

  let build_mode;
  if (total <= THRESHOLDS.fastTrackMax) {
    build_mode = "fast-track";
  } else if (total <= THRESHOLDS.stagedMax) {
    build_mode = "staged";
  } else {
    build_mode = "full-studio";
  }

  const drivers = SCORING_TABLE
    .filter((d) => breakdown[d.id] > 0)
    .sort((a, b) => breakdown[b.id] - breakdown[a.id])
    .slice(0, 3)
    .map((d) => `${d.id}=${breakdown[d.id]}/${d.max}`);

  const meta = MODE_METADATA[build_mode];
  const driverText = drivers.length > 0 ? drivers.join(", ") : "minimal single-loop scope";
  const confidenceSuffix = needsModeConfirmation
    ? " — low confidence (few signals detected); ask the user to confirm build mode via multiple-choice before defaulting"
    : "";
  const mode_reason = `Complexity score ${total}/${THRESHOLDS.maxTotal} (${meta.scoreRange} → ${meta.label}; top drivers: ${driverText})${confidenceSuffix}.`;

  const escalationHints = [];
  if (build_mode === "fast-track" && breakdown.multiplayer >= 2) {
    escalationHints.push("Multiplayer detected on a low total score — consider escalating to Staged or Full Studio if netcode/lobby scope grows.");
  }
  if (build_mode === "fast-track" && breakdown.assets >= 3) {
    escalationHints.push("Custom rigged/hero 3D assets detected — consider escalating to Staged so lookdev/rigging checks stay gated.");
  }
  if (build_mode === "staged" && (breakdown.multiplayer >= 3 || (breakdown.assets >= 3 && breakdown.campaign >= 2))) {
    escalationHints.push("High system/asset coupling detected — consider escalating to Full Studio for parallel art/audio/systems/QA lanes.");
  }

  const alternatives = BUILD_MODES.filter((m) => m !== build_mode).map((m) => MODE_METADATA[m]);

  return {
    build_mode,
    label: meta.label,
    total,
    maxTotal: THRESHOLDS.maxTotal,
    thresholds: { ...THRESHOLDS },
    breakdown,
    mode_reason,
    confidence,
    needsModeConfirmation,
    signalCount: textSignalCount,
    detectedReasons: fromText.detectedReasons,
    escalationHints,
    releaseGates: [...SHARED_RELEASE_GATES],
    availableModes: BUILD_MODES.map((m) => ({
      id: m,
      label: MODE_METADATA[m].label,
      scoreRange: MODE_METADATA[m].scoreRange,
      agents: MODE_METADATA[m].agents,
      switchCommand: MODE_METADATA[m].switchCommand,
    })),
    modeOptions: [
      { id: build_mode, label: `${meta.label} (Recommended)`, recommended: true },
      ...alternatives.map((alt) => ({ id: alt.id, label: alt.label, recommended: false })),
    ],
    mode_switch_history: [],
  };
}

/**
 * Record an escalation or de-escalation between build modes with reason and timestamp.
 */
export function recordModeSwitch({
  fromMode,
  toMode,
  reason,
  trigger = "user-request",
  history = [],
  timestamp = new Date().toISOString(),
}) {
  const from = normalizeMode(fromMode);
  const to = normalizeMode(toMode);
  if (from === to) {
    throw new Error(`Mode switch is a no-op: already in ${MODE_METADATA[to].label} (${to})`);
  }
  const cleanReason = typeof reason === "string" ? reason.trim() : "";
  if (!cleanReason) {
    throw new Error("Mode switch requires a non-empty reason");
  }
  const direction = MODE_RANK[to] > MODE_RANK[from] ? "escalate" : "de-escalate";
  const entry = {
    timestamp,
    from,
    to,
    direction,
    trigger: String(trigger || "user-request").trim(),
    reason: cleanReason,
  };
  const nextHistory = [...(Array.isArray(history) ? history : []), entry];
  return {
    build_mode: to,
    label: MODE_METADATA[to].label,
    direction,
    mode_reason: `${direction === "escalate" ? "Escalated" : "De-escalated"} from ${MODE_METADATA[from].label} to ${MODE_METADATA[to].label}: ${cleanReason}`,
    entry,
    mode_switch_history: nextHistory,
  };
}

/**
 * Format a concise visibility note shown at inception/orchestration start and transitions.
 */
export function formatModeNote(state, { step = null } = {}) {
  const modeId = normalizeMode(state.build_mode);
  const meta = MODE_METADATA[modeId];
  const others = BUILD_MODES.filter((m) => m !== modeId).map((m) => `'${MODE_METADATA[m].switchCommand}'`);
  const header = step ? `Build mode (${step}):` : "Build mode:";
  const lines = [
    `${header} **${meta.label}** (available: Fast Track | Staged | Full Studio)`,
    `Why: ${state.mode_reason}`,
    `Switch anytime: say ${others.join(" or ")}.`,
  ];
  if (state.needsModeConfirmation || state.confidence === "low") {
    const options = Array.isArray(state.modeOptions)
      ? state.modeOptions
      : [
          { id: modeId, label: `${meta.label} (Recommended)`, recommended: true },
          ...BUILD_MODES.filter((m) => m !== modeId).map((m) => ({
            id: m,
            label: MODE_METADATA[m].label,
            recommended: false,
          })),
        ];
    lines.push(
      `Low confidence: few complexity signals detected (${state.signalCount ?? 0}). Confirm build mode with the user instead of silently defaulting:`,
    );
    options.forEach((opt, i) => lines.push(`  ${i + 1}. ${opt.label}`));
    lines.push(`  ${options.length + 1}. Other (free text)`);
  }
  if (Array.isArray(state.escalationHints) && state.escalationHints.length > 0) {
    lines.push(`Note: ${state.escalationHints[0]}`);
  }
  if (Array.isArray(state.mode_switch_history) && state.mode_switch_history.length > 0) {
    const last = state.mode_switch_history[state.mode_switch_history.length - 1];
    lines.push(`Last switch (${last.direction}): ${MODE_METADATA[last.from].label} → ${MODE_METADATA[last.to].label} (${last.reason}).`);
  }
  return lines.join("\n");
}

export function formatScoringTableMarkdown() {
  const lines = [
    "| Dimension | 0 pts | 1 pt | 2 pts | 3 pts |",
    "| --- | --- | --- | --- | --- |",
  ];
  for (const dim of SCORING_TABLE) {
    const cells = [0, 1, 2, 3].map((s) => dim.levels.find((l) => l.score === s)?.label ?? "—");
    lines.push(`| **${dim.label}** (max ${dim.max}) | ${cells.join(" | ")} |`);
  }
  lines.push("");
  lines.push(
    `Thresholds (total / ${THRESHOLDS.maxTotal}): **0–${THRESHOLDS.fastTrackMax}** → Fast Track · **${THRESHOLDS.fastTrackMax + 1}–${THRESHOLDS.stagedMax}** → Staged · **${THRESHOLDS.stagedMax + 1}–${THRESHOLDS.maxTotal}** → Full Studio.`,
  );
  return lines.join("\n");
}

function parseCliArgs(argv) {
  const opts = {
    json: false,
    table: false,
    switchMode: false,
    scores: {},
    textParts: [],
    from: null,
    to: null,
    reason: "",
    trigger: "user-request",
    historyFile: null,
    step: null,
  };
  const dimIds = new Set(SCORING_TABLE.map((d) => d.id));

  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === "--json") opts.json = true;
    else if (arg === "--table") opts.table = true;
    else if (arg === "--switch") opts.switchMode = true;
    else if (arg === "--text" || arg === "--brief") opts.textParts.push(argv[++i] ?? "");
    else if (arg === "--from") opts.from = argv[++i] ?? "";
    else if (arg === "--to") opts.to = argv[++i] ?? "";
    else if (arg === "--reason") opts.reason = argv[++i] ?? "";
    else if (arg === "--trigger") opts.trigger = argv[++i] ?? "user-request";
    else if (arg === "--history-file") opts.historyFile = argv[++i] ?? "";
    else if (arg === "--step") opts.step = argv[++i] ?? "";
    else if (arg.startsWith("--") && dimIds.has(arg.slice(2))) {
      opts.scores[arg.slice(2)] = Number(argv[++i]);
    } else if (arg === "--help" || arg === "-h") {
      opts.help = true;
    } else {
      throw new Error(`Unknown argument: ${arg}`);
    }
  }
  return opts;
}

function runCli() {
  const opts = parseCliArgs(process.argv.slice(2));
  if (opts.help) {
    console.log(
      "Usage: node scripts/classify-build-mode.mjs [--text <brief>] [--scope 0-3] [--mechanics 0-3] [--assets 0-3] [--audio 0-2] [--multiplayer 0-3] [--campaign 0-2] [--platforms 0-2] [--json] [--table]\n" +
        "       node scripts/classify-build-mode.mjs --switch --from <mode> --to <mode> --reason <text> [--trigger <src>] [--history-file <path>] [--json]",
    );
    return;
  }
  if (opts.table) {
    console.log(formatScoringTableMarkdown());
    return;
  }
  if (opts.switchMode) {
    const existingHistory = opts.historyFile && existsSync(opts.historyFile)
      ? JSON.parse(readFileSync(opts.historyFile, "utf8"))
      : [];
    const result = recordModeSwitch({
      fromMode: opts.from,
      toMode: opts.to,
      reason: opts.reason,
      trigger: opts.trigger,
      history: existingHistory,
    });
    if (opts.historyFile) {
      writeFileSync(opts.historyFile, `${JSON.stringify(result.mode_switch_history, null, 2)}\n`);
    }
    if (opts.json) console.log(JSON.stringify(result, null, 2));
    else console.log(formatModeNote(result, { step: opts.step }));
    return;
  }
  const result = classifyBuildMode({
    text: opts.textParts.join(" "),
    ...opts.scores,
  });
  if (opts.json) console.log(JSON.stringify(result, null, 2));
  else console.log(formatModeNote(result, { step: opts.step }));
}

const isMain = process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href;
if (isMain) {
  try {
    runCli();
  } catch (err) {
    console.error(`classify-build-mode: ${err.message}`);
    process.exit(2);
  }
}
