#!/usr/bin/env node
/**
 * D20 Deterministic 60 fps WebGL Gameplay Capture CLI (d20-capture-webgl).
 *
 * Captures deterministic fixed-step WebGL frames with real-GPU Playwright
 * (--enable-gpu, never SwiftShader), encodes a 1080p60 H.264 MP4 via ffmpeg
 * (with optional tilt-shift, subtitle burn/soft-mux, and -14 LUFS audio mux
 * hooks), extracts 4 canonical keyframes (hero_closeup, wide_shot,
 * action_frame, hud_frame) + poster.png, and optionally chains straight into
 * the Jev automated visual-QA gate (--mode gameplay).
 *
 * Zero extra npm dependencies beyond the game project's Playwright install.
 * Loopback URLs only (127.0.0.1 / localhost / [::1]). Strips host secrets from
 * all child processes (ffmpeg, ffprobe, and offline QA runs).
 *
 * Exit codes:
 *   0  Capture (and optional QA gate) passed
 *   1  Runtime failure, browser/WebGL error, ffmpeg failure, or QA gate fail
 *   2  Invalid CLI usage or disallowed non-loopback URL
 */

import { spawnSync } from "node:child_process";
import { copyFileSync, existsSync, mkdirSync, readFileSync, realpathSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { deflateSync } from "node:zlib";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const PLUGIN_ROOT = path.resolve(__dirname, "..", "..", "..");
const VISUAL_QA_SCRIPT = path.join(PLUGIN_ROOT, "skills", "ai-asset-pipeline", "scripts", "visual_qa_jev.py");

const LOOPBACK_HOSTS = new Set(["127.0.0.1", "localhost", "[::1]", "::1"]);
const SOFTWARE_GPU_RE = /swiftshader|llvmpipe|software|basic render/i;
export const KEYFRAME_SLOTS = ["hero_closeup", "wide_shot", "action_frame", "hud_frame"];

const SECRET_EXACT = new Set([
  "HF_TOKEN",
  "HF_TOKEN_PATH",
  "HUGGING_FACE_HUB_TOKEN",
  "HUGGINGFACE_HUB_TOKEN",
  "HUGGINGFACE_TOKEN",
  "GITHUB_TOKEN",
  "GH_TOKEN",
  "GH_ENTERPRISE_TOKEN",
  "AWS_ACCESS_KEY_ID",
  "AWS_SECRET_ACCESS_KEY",
  "AWS_SESSION_TOKEN",
  "BUTLER_API_KEY",
  "FAL_KEY",
  "DOCKER_AUTH_CONFIG",
]);
const SECRET_SUFFIXES = [
  "_API_KEY",
  "_TOKEN",
  "_SECRET",
  "_SECRET_KEY",
  "_PASSWORD",
  "_PASSWD",
  "_ACCESS_KEY",
  "_PRIVATE_KEY",
  "_CREDENTIAL",
  "_CREDENTIALS",
  "_PAT",
];

export function isSecretEnvKey(name) {
  const upper = String(name).toUpperCase();
  if (SECRET_EXACT.has(upper)) return true;
  return SECRET_SUFFIXES.some((s) => upper.endsWith(s));
}

export function stripSecretEnv(env = process.env, { allowKeys = [] } = {}) {
  const allow = new Set(allowKeys.map((k) => k.toUpperCase()));
  const out = {};
  for (const [k, v] of Object.entries(env)) {
    if (v === undefined) continue;
    if (isSecretEnvKey(k) && !allow.has(k.toUpperCase())) continue;
    out[k] = v;
  }
  return out;
}

export function validateLoopbackUrl(rawUrl) {
  let parsed;
  try {
    parsed = new URL(rawUrl);
  } catch {
    throw new Error(`Invalid --url: ${rawUrl}`);
  }
  if (!["http:", "https:"].includes(parsed.protocol)) {
    throw new Error("--url must use http:// or https://");
  }
  if (!LOOPBACK_HOSTS.has(parsed.hostname.toLowerCase())) {
    throw new Error(`--url must target a loopback host (127.0.0.1, localhost, [::1]), got ${parsed.hostname}`);
  }
  return parsed;
}

function parseKeyframeMap(raw) {
  const out = {};
  if (!raw) return out;
  for (const part of String(raw).split(",")) {
    const trimmed = part.trim();
    if (!trimmed) continue;
    const eq = trimmed.indexOf("=");
    if (eq === -1) throw new Error(`Invalid --keyframe-map entry (expected slot=frame): ${trimmed}`);
    const slot = trimmed.slice(0, eq).trim();
    const frame = Number(trimmed.slice(eq + 1).trim());
    if (!KEYFRAME_SLOTS.includes(slot)) {
      throw new Error(`Unknown keyframe slot ${slot}; expected one of ${KEYFRAME_SLOTS.join(", ")}`);
    }
    if (!Number.isInteger(frame) || frame < 1) {
      throw new Error(`Keyframe index for ${slot} must be a positive integer, got ${frame}`);
    }
    out[slot] = frame;
  }
  return out;
}

export function parseArgs(argv) {
  const args = {
    url: "http://127.0.0.1:5188",
    out: "artifacts/capture-60fps",
    videoOut: null,
    width: 1920,
    height: 1080,
    fps: 60,
    duration: 10,
    frames: null,
    seed: 42,
    state: null,
    waitMs: 500,
    headed: false,
    noCaptureQuery: false,
    choreography: null,
    keyframeMap: {},
    // Optional encode / postprocess hooks
    nvenc: false,
    crf: 18,
    preset: "medium",
    tiltShift: false,
    tiltShiftFocus: 0.5,
    tiltShiftBand: 0.36,
    tiltShiftBlur: 6,
    subtitles: null,
    subtitlesMode: "burn",
    audio: null,
    loudnorm: false,
    skipEncode: false,
    // Optional Jev visual-QA chaining
    styleRef: null,
    runQa: false,
    qaThreshold: 0.75,
    qaMockVerdict: "pass",
    // Offline / CI modes
    dryRun: false,
    mock: false,
    help: false,
  };

  for (let i = 0; i < argv.length; i++) {
    const k = argv[i];
    const next = () => {
      if (i + 1 >= argv.length) throw new Error(`Missing value for ${k}`);
      return argv[++i];
    };
    if (k === "--url") args.url = next();
    else if (k === "--out") args.out = next();
    else if (k === "--video-out") args.videoOut = next();
    else if (k === "--width") args.width = Number(next());
    else if (k === "--height") args.height = Number(next());
    else if (k === "--fps") args.fps = Number(next());
    else if (k === "--duration") args.duration = Number(next());
    else if (k === "--frames") args.frames = Number(next());
    else if (k === "--seed") args.seed = Number(next());
    else if (k === "--state") args.state = next();
    else if (k === "--wait-ms") args.waitMs = Number(next());
    else if (k === "--headed") args.headed = true;
    else if (k === "--no-capture-query") args.noCaptureQuery = true;
    else if (k === "--choreography") args.choreography = next();
    else if (k === "--keyframe-map") args.keyframeMap = parseKeyframeMap(next());
    else if (k === "--nvenc") args.nvenc = true;
    else if (k === "--crf") args.crf = Number(next());
    else if (k === "--preset") args.preset = next();
    else if (k === "--tilt-shift") args.tiltShift = true;
    else if (k === "--tilt-shift-focus") args.tiltShiftFocus = Number(next());
    else if (k === "--tilt-shift-band") args.tiltShiftBand = Number(next());
    else if (k === "--tilt-shift-blur") args.tiltShiftBlur = Number(next());
    else if (k === "--subtitles") args.subtitles = next();
    else if (k === "--subtitles-mode") args.subtitlesMode = next();
    else if (k === "--audio") args.audio = next();
    else if (k === "--loudnorm") args.loudnorm = true;
    else if (k === "--skip-encode") args.skipEncode = true;
    else if (k === "--style-ref") args.styleRef = next();
    else if (k === "--run-qa") args.runQa = true;
    else if (k === "--qa-threshold") args.qaThreshold = Number(next());
    else if (k === "--qa-mock-verdict") args.qaMockVerdict = next();
    else if (k === "--dry-run") args.dryRun = true;
    else if (k === "--mock") args.mock = true;
    else if (k === "-h" || k === "--help") args.help = true;
    else throw new Error(`Unknown option: ${k}`);
  }

  if (args.help) return args;

  validateLoopbackUrl(args.url);
  if (!Number.isInteger(args.width) || args.width < 320 || args.width > 3840) {
    throw new Error("--width must be an integer between 320 and 3840");
  }
  if (!Number.isInteger(args.height) || args.height < 240 || args.height > 2160) {
    throw new Error("--height must be an integer between 240 and 2160");
  }
  if (!Number.isFinite(args.fps) || args.fps < 1 || args.fps > 120) {
    throw new Error("--fps must be between 1 and 120");
  }
  if (args.frames !== null) {
    if (!Number.isInteger(args.frames) || args.frames < 1 || args.frames > 36000) {
      throw new Error("--frames must be an integer between 1 and 36000");
    }
  } else if (!Number.isFinite(args.duration) || args.duration <= 0 || args.duration > 600) {
    throw new Error("--duration must be between 0 and 600 seconds");
  }
  if (!["burn", "soft"].includes(args.subtitlesMode)) {
    throw new Error("--subtitles-mode must be 'burn' or 'soft'");
  }
  if (!["pass", "fail"].includes(args.qaMockVerdict)) {
    throw new Error("--qa-mock-verdict must be 'pass' or 'fail'");
  }
  if (!(args.tiltShiftFocus >= 0.1 && args.tiltShiftFocus <= 0.9)) {
    throw new Error("--tilt-shift-focus must be between 0.1 and 0.9");
  }
  if (!(args.tiltShiftBand >= 0.1 && args.tiltShiftBand <= 0.8)) {
    throw new Error("--tilt-shift-band must be between 0.1 and 0.8");
  }
  if (!(args.tiltShiftBlur >= 1 && args.tiltShiftBlur <= 30)) {
    throw new Error("--tilt-shift-blur must be between 1 and 30");
  }
  return args;
}

export function computeKeyframeIndices(totalFrames, explicitMap = {}, choreography = []) {
  const clamp = (n) => Math.max(1, Math.min(totalFrames, Math.round(n)));
  const defaults = {
    hero_closeup: clamp(Math.max(1, totalFrames * 0.15)),
    wide_shot: clamp(Math.max(1, totalFrames * 0.35)),
    action_frame: clamp(Math.max(1, totalFrames * 0.65)),
    hud_frame: clamp(Math.max(1, totalFrames * 0.9)),
  };
  const fromChoreography = {};
  for (const cue of choreography) {
    if (cue && KEYFRAME_SLOTS.includes(cue.keyframe) && Number.isInteger(cue.frame)) {
      fromChoreography[cue.keyframe] = clamp(cue.frame);
    }
  }
  const resolved = {};
  for (const slot of KEYFRAME_SLOTS) {
    resolved[slot] = clamp(explicitMap[slot] ?? fromChoreography[slot] ?? defaults[slot]);
  }
  return resolved;
}

function escapeSubtitleFilterPath(filePath) {
  return String(filePath).replace(/\\/g, "\\\\").replace(/:/g, "\\:").replace(/'/g, "\\'");
}

/**
 * Build deterministic ffmpeg argv array for 1080p60 MP4 encoding with optional
 * tilt-shift miniature DoF filtergraph, subtitle burn/soft-mux, and audio mux.
 */
export function buildFfmpegArgs({
  framesPattern,
  videoOut,
  fps = 60,
  width = 1920,
  height = 1080,
  nvenc = false,
  crf = 18,
  preset = "medium",
  tiltShift = false,
  tiltShiftFocus = 0.5,
  tiltShiftBand = 0.36,
  tiltShiftBlur = 6,
  subtitles = null,
  subtitlesMode = "burn",
  audio = null,
  loudnorm = false,
}) {
  const argv = ["-y", "-framerate", String(fps), "-i", framesPattern];
  let nextInputIdx = 1;
  let audioInputIdx = null;
  let softSubInputIdx = null;

  if (audio) {
    argv.push("-i", audio);
    audioInputIdx = nextInputIdx++;
  }
  if (subtitles && subtitlesMode === "soft") {
    argv.push("-i", subtitles);
    softSubInputIdx = nextInputIdx++;
  }

  const baseScale = `scale=${width}:${height}:flags=lanczos`;
  const burnSub = subtitles && subtitlesMode === "burn" ? `subtitles='${escapeSubtitleFilterPath(subtitles)}'` : null;

  if (tiltShift) {
    const focusTop = Math.max(0.05, Math.min(0.85, tiltShiftFocus - tiltShiftBand / 2));
    const focusBottom = Math.max(focusTop + 0.08, Math.min(0.95, tiltShiftFocus + tiltShiftBand / 2));
    const topH = Math.max(2, Math.floor((height * focusTop) / 2) * 2);
    const botY = Math.min(height - 2, Math.floor((height * focusBottom) / 2) * 2);
    const botH = Math.max(2, height - botY);
    const sigma = Number(tiltShiftBlur).toFixed(1);
    const tail = burnSub ? `,${burnSub}` : "";
    const graph = [
      `[0:v]${baseScale},split=3[sharp][btop_src][bbot_src]`,
      `[btop_src]crop=${width}:${topH}:0:0,gblur=sigma=${sigma}[btop]`,
      `[bbot_src]crop=${width}:${botH}:0:${botY},gblur=sigma=${sigma}[bbot]`,
      `[sharp][btop]overlay=0:0[mid]`,
      `[mid][bbot]overlay=0:${botY}${tail}[vout]`,
    ].join(";");
    argv.push("-filter_complex", graph, "-map", "[vout]");
  } else {
    const filters = [baseScale];
    if (burnSub) filters.push(burnSub);
    argv.push("-vf", filters.join(","), "-map", "0:v:0");
  }

  if (audioInputIdx !== null) {
    argv.push("-map", `${audioInputIdx}:a:0`);
  }
  if (softSubInputIdx !== null) {
    argv.push("-map", `${softSubInputIdx}:0`);
  }

  if (nvenc) {
    argv.push("-c:v", "h264_nvenc", "-rc", "vbr", "-cq", String(crf), "-pix_fmt", "yuv420p", "-r", String(fps));
  } else {
    argv.push(
      "-c:v",
      "libx264",
      "-preset",
      String(preset),
      "-crf",
      String(crf),
      "-pix_fmt",
      "yuv420p",
      "-r",
      String(fps),
    );
  }

  if (audioInputIdx !== null) {
    if (loudnorm) {
      argv.push("-af", "loudnorm=I=-14:TP=-1.5:LRA=11");
    }
    argv.push("-c:a", "aac", "-b:a", "192k", "-ar", "48000", "-shortest");
  }

  if (softSubInputIdx !== null) {
    argv.push("-c:s", "mov_text");
  }

  argv.push("-movflags", "+faststart", videoOut);
  return argv;
}

function loadPlaywright() {
  const localRequire = createRequire(import.meta.url);
  for (const base of [process.cwd(), __dirname]) {
    for (const pkg of ["playwright", "@playwright/test"]) {
      try {
        return createRequire(path.join(base, "package.json"))(pkg);
      } catch {
        // continue
      }
    }
  }
  return localRequire("playwright");
}

function crc32(buf) {
  let crc = 0xffffffff;
  for (let i = 0; i < buf.length; i++) {
    crc ^= buf[i];
    for (let j = 0; j < 8; j++) {
      crc = (crc >>> 1) ^ (0xedb88320 & -(crc & 1));
    }
  }
  return (crc ^ 0xffffffff) >>> 0;
}

function pngChunk(tag, payload) {
  const tagBuf = Buffer.from(tag, "ascii");
  const len = Buffer.alloc(4);
  len.writeUInt32BE(payload.length, 0);
  const crcBuf = Buffer.alloc(4);
  crcBuf.writeUInt32BE(crc32(Buffer.concat([tagBuf, payload])), 0);
  return Buffer.concat([len, tagBuf, payload, crcBuf]);
}

export function makeMockFramePng(width = 64, height = 36, frameIndex = 1) {
  const rows = Buffer.alloc((1 + width * 4) * height);
  for (let y = 0; y < height; y++) {
    const rowStart = y * (1 + width * 4);
    rows[rowStart] = 0;
    for (let x = 0; x < width; x++) {
      const px = rowStart + 1 + x * 4;
      rows[px] = (40 + ((x * 3 + frameIndex * 11) % 180)) & 0xff;
      rows[px + 1] = (50 + ((y * 5 + frameIndex * 7) % 170)) & 0xff;
      rows[px + 2] = (90 + (((x + y) * 2) % 140)) & 0xff;
      rows[px + 3] = 255;
    }
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8;
  ihdr[9] = 6;
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    pngChunk("IHDR", ihdr),
    pngChunk("IDAT", deflateSync(rows)),
    pngChunk("IEND", Buffer.alloc(0)),
  ]);
}

function loadChoreography(filePath) {
  if (!filePath) return [];
  const resolved = path.resolve(filePath);
  if (!existsSync(resolved)) throw new Error(`Choreography file not found: ${filePath}`);
  const parsed = JSON.parse(readFileSync(resolved, "utf8"));
  if (!Array.isArray(parsed)) throw new Error("--choreography JSON must be an array of frame cue objects");
  return parsed;
}

export function buildCapturePlan(args) {
  const outDir = path.resolve(args.out);
  const framesDir = path.join(outDir, "frames");
  const keyframesDir = path.join(outDir, "keyframes");
  const videoOut = path.resolve(args.videoOut || path.join(outDir, "gameplay.mp4"));
  const posterOut = path.join(outDir, "poster.png");
  const reportOut = path.join(outDir, "capture-report.json");
  const totalFrames = args.frames !== null ? args.frames : Math.max(1, Math.round(args.duration * args.fps));
  const choreography = loadChoreography(args.choreography);

  if (args.audio && !existsSync(path.resolve(args.audio))) {
    throw new Error(`Audio file not found: ${args.audio}`);
  }
  if (args.subtitles && !existsSync(path.resolve(args.subtitles))) {
    throw new Error(`Subtitles file not found: ${args.subtitles}`);
  }
  if (args.styleRef && !existsSync(path.resolve(args.styleRef))) {
    throw new Error(`Style reference image not found: ${args.styleRef}`);
  }

  const targetUrl = validateLoopbackUrl(args.url);
  if (!args.noCaptureQuery) {
    targetUrl.searchParams.set("capture", "1");
    targetUrl.searchParams.set("fps", String(args.fps));
    targetUrl.searchParams.set("seed", String(args.seed));
  }
  if (args.state) {
    targetUrl.searchParams.set("state", args.state);
  }

  const keyframeIndices = computeKeyframeIndices(totalFrames, args.keyframeMap, choreography);
  const keyframes = {};
  for (const slot of KEYFRAME_SLOTS) {
    keyframes[slot] = path.join(keyframesDir, `${slot}.png`);
  }

  const ffmpegArgs = buildFfmpegArgs({
    framesPattern: path.join(framesDir, "frame_%06d.png"),
    videoOut,
    fps: args.fps,
    width: args.width,
    height: args.height,
    nvenc: args.nvenc,
    crf: args.crf,
    preset: args.preset,
    tiltShift: args.tiltShift,
    tiltShiftFocus: args.tiltShiftFocus,
    tiltShiftBand: args.tiltShiftBand,
    tiltShiftBlur: args.tiltShiftBlur,
    subtitles: args.subtitles ? path.resolve(args.subtitles) : null,
    subtitlesMode: args.subtitlesMode,
    audio: args.audio ? path.resolve(args.audio) : null,
    loudnorm: args.loudnorm,
  });

  return {
    outDir,
    framesDir,
    keyframesDir,
    videoOut,
    posterOut,
    reportOut,
    totalFrames,
    choreography,
    targetUrl: targetUrl.toString(),
    keyframeIndices,
    keyframes,
    ffmpegArgs,
  };
}

function runChainedVisualQa(args, plan) {
  const pyArgs = [
    VISUAL_QA_SCRIPT,
    "--mode",
    "gameplay",
    "--hero-closeup",
    plan.keyframes.hero_closeup,
    "--wide-shot",
    plan.keyframes.wide_shot,
    "--action-frame",
    plan.keyframes.action_frame,
    "--hud-frame",
    plan.keyframes.hud_frame,
    "--fps-report",
    plan.reportOut,
    "--min-fps",
    String(args.fps),
    "--threshold",
    String(args.qaThreshold),
  ];
  if (args.styleRef) {
    pyArgs.push("--style-ref", path.resolve(args.styleRef));
  }
  if (args.mock) {
    pyArgs.push("--mock", "--mock-verdict", args.qaMockVerdict);
  }
  // In mock mode strip all secrets; in live mode forward only Jev API env vars.
  const childEnv = args.mock
    ? stripSecretEnv(process.env)
    : stripSecretEnv(process.env, { allowKeys: ["JEV_API_KEY", "TYPESAFE_API_KEY"] });

  const res = spawnSync("python3", pyArgs, {
    encoding: "utf8",
    env: childEnv,
    shell: false,
  });
  const text = (res.stdout || "").trim() || (res.stderr || "").trim();
  let parsed;
  try {
    parsed = text ? JSON.parse(text) : { ok: false, pass: false, error: "empty_visual_qa_output" };
  } catch {
    parsed = { ok: false, pass: false, error: text.slice(0, 400) };
  }
  return { exitCode: res.status ?? 1, report: parsed };
}

export async function runCaptureWorkflow(args) {
  const plan = buildCapturePlan(args);

  if (args.dryRun) {
    return {
      ok: true,
      dryRun: true,
      mock: args.mock,
      url: plan.targetUrl,
      width: args.width,
      height: args.height,
      fps: args.fps,
      totalFrames: plan.totalFrames,
      outDir: plan.outDir,
      video: args.skipEncode ? null : plan.videoOut,
      poster: plan.posterOut,
      keyframeIndices: plan.keyframeIndices,
      keyframes: plan.keyframes,
      ffmpegCommand: ["ffmpeg", ...plan.ffmpegArgs],
      hooks: {
        tiltShift: args.tiltShift,
        subtitles: args.subtitles ? path.resolve(args.subtitles) : null,
        subtitlesMode: args.subtitlesMode,
        audio: args.audio ? path.resolve(args.audio) : null,
        loudnorm: args.loudnorm,
      },
      nextVisualQaCommand:
        `python3 skills/ai-asset-pipeline/scripts/visual_qa_jev.py --mode gameplay ` +
        `--frames-dir ${plan.keyframesDir} --fps-report ${plan.reportOut}` +
        (args.styleRef ? ` --style-ref ${path.resolve(args.styleRef)}` : ""),
    };
  }

  mkdirSync(plan.framesDir, { recursive: true });
  mkdirSync(plan.keyframesDir, { recursive: true });

  const consoleErrors = [];
  const pageErrors = [];
  const failedRequests = [];
  let glRenderer = "unknown";
  let deterministicHookUsed = false;

  if (args.mock) {
    glRenderer = "Mock RTX 4090 (CI fixture)";
    deterministicHookUsed = true;
    const needed = new Set(Object.values(plan.keyframeIndices));
    const renderCount = Math.min(plan.totalFrames, 12);
    for (let i = 1; i <= renderCount; i++) {
      needed.add(i);
    }
    for (const idx of needed) {
      const fpath = path.join(plan.framesDir, `frame_${String(idx).padStart(6, "0")}.png`);
      writeFileSync(fpath, makeMockFramePng(64, 36, idx));
    }
  } else {
    const { chromium } = loadPlaywright();
    // Real GPU Chromium — never force SwiftShader.
    const browser = await chromium.launch({
      headless: !args.headed,
      args: ["--enable-gpu", "--ignore-gpu-blocklist"],
    });
    const cuesByFrame = new Map();
    for (const cue of plan.choreography) {
      if (Number.isInteger(cue?.frame)) {
        const list = cuesByFrame.get(cue.frame) || [];
        list.push(cue);
        cuesByFrame.set(cue.frame, list);
      }
    }

    try {
      const context = await browser.newContext({
        viewport: { width: args.width, height: args.height },
        deviceScaleFactor: 1,
      });
      const page = await context.newPage();
      page.on("console", (msg) => {
        if (msg.type() === "error") consoleErrors.push(msg.text());
      });
      page.on("pageerror", (err) => pageErrors.push(String(err)));
      page.on("requestfailed", (req) => {
        failedRequests.push(`${req.method()} ${req.url()} (${req.failure()?.errorText || "failed"})`);
      });

      await page.goto(plan.targetUrl, { waitUntil: "networkidle", timeout: 30000 });
      await page.waitForTimeout(args.waitMs);

      const initInfo = await page.evaluate(
        async ({ seed, state, tiltShift, tiltShiftFocus, tiltShiftBlur }) => {
          const hooks = window.__GAME_TEST_HOOKS__;
          if (hooks) {
            if (typeof hooks.setSeed === "function") hooks.setSeed(seed);
            if (state && typeof hooks.setState === "function") await hooks.setState(state);
            if (tiltShift && typeof hooks.setTiltShift === "function") {
              hooks.setTiltShift({ enabled: true, focus: tiltShiftFocus, blur: tiltShiftBlur });
            }
          }
          const area = (c) => c.clientWidth * c.clientHeight;
          const canvas = [...document.querySelectorAll("canvas")].sort((a, b) => area(b) - area(a))[0];
          let renderer = "unknown";
          if (canvas) {
            try {
              const gl = canvas.getContext("webgl2") || canvas.getContext("webgl");
              if (gl) {
                const dbg = gl.getExtension("WEBGL_debug_renderer_info");
                renderer = dbg ? gl.getParameter(dbg.UNMASKED_RENDERER_WEBGL) : gl.getParameter(gl.RENDERER);
              }
            } catch {
              // ignore
            }
          }
          const hasStep = Boolean(
            hooks && (typeof hooks.stepFrame === "function" || typeof hooks.step === "function"),
          );
          return { renderer, hasStep };
        },
        {
          seed: args.seed,
          state: args.state,
          tiltShift: args.tiltShift,
          tiltShiftFocus: args.tiltShiftFocus,
          tiltShiftBlur: args.tiltShiftBlur,
        },
      );
      glRenderer = initInfo.renderer || "unknown";
      deterministicHookUsed = initInfo.hasStep;

      const dt = 1 / args.fps;
      for (let f = 1; f <= plan.totalFrames; f++) {
        const cues = cuesByFrame.get(f) || [];
        for (const cue of cues) {
          if (cue.keyDown) await page.keyboard.down(cue.keyDown);
          if (cue.keyUp) await page.keyboard.up(cue.keyUp);
          await page.evaluate(async (c) => {
            const h = window.__GAME_TEST_HOOKS__;
            if (!h) return;
            if (c.state && typeof h.setState === "function") await h.setState(c.state);
            if (c.camera && typeof h.setCamera === "function") await h.setCamera(c.camera);
            if (c.action && typeof h.triggerAction === "function") await h.triggerAction(c.action);
            if (typeof c.tiltShift === "boolean" && typeof h.setTiltShift === "function") {
              h.setTiltShift({ enabled: c.tiltShift });
            }
          }, cue);
        }

        await page.evaluate(
          (stepDt) =>
            new Promise((resolve) => {
              const h = window.__GAME_TEST_HOOKS__;
              if (h && typeof h.stepFrame === "function") {
                h.stepFrame(stepDt);
                requestAnimationFrame(() => resolve());
              } else if (h && typeof h.step === "function") {
                h.step(1);
                requestAnimationFrame(() => resolve());
              } else {
                requestAnimationFrame(() => resolve());
              }
            }),
          dt,
        );

        const frameFile = path.join(plan.framesDir, `frame_${String(f).padStart(6, "0")}.png`);
        await page.screenshot({ path: frameFile, fullPage: false });
      }
      await context.close();
    } finally {
      await browser.close();
    }
  }

  // Extract canonical keyframes + poster.png for Jev visual-QA
  for (const slot of KEYFRAME_SLOTS) {
    const idx = plan.keyframeIndices[slot];
    const src = path.join(plan.framesDir, `frame_${String(idx).padStart(6, "0")}.png`);
    if (existsSync(src)) {
      copyFileSync(src, plan.keyframes[slot]);
    }
  }
  if (existsSync(plan.keyframes.action_frame)) {
    copyFileSync(plan.keyframes.action_frame, plan.posterOut);
  }

  // Encode 1080p60 MP4 via ffmpeg (unless --skip-encode or --mock)
  let encoded = false;
  let encodeError = null;
  if (!args.skipEncode && !args.mock) {
    const ffRes = spawnSync("ffmpeg", plan.ffmpegArgs, {
      encoding: "utf8",
      env: stripSecretEnv(process.env),
      shell: false,
    });
    if (ffRes.status === 0 && existsSync(plan.videoOut)) {
      encoded = true;
    } else {
      encodeError = (ffRes.stderr || ffRes.error?.message || "ffmpeg failed").slice(-600);
    }
  } else if (args.mock && !args.skipEncode) {
    // Write a small mock marker file in mock mode without invoking ffmpeg
    writeFileSync(plan.videoOut, Buffer.from("MOCK_MP4_1080P60"));
    encoded = true;
  }

  const softwareGpu = glRenderer === "unknown" || SOFTWARE_GPU_RE.test(glRenderer);
  const report = {
    ok:
      consoleErrors.length === 0 &&
      pageErrors.length === 0 &&
      failedRequests.length === 0 &&
      (args.skipEncode || encoded),
    dryRun: false,
    mock: args.mock,
    url: plan.targetUrl,
    width: args.width,
    height: args.height,
    fps: args.fps,
    totalFrames: plan.totalFrames,
    deterministicHookUsed,
    gpu: glRenderer,
    softwareGpu,
    consoleErrors: consoleErrors.length,
    pageErrors: pageErrors.length,
    failedRequests: failedRequests.length,
    errors: { consoleErrors, pageErrors, failedRequests },
    encoded,
    encodeError,
    video: encoded ? plan.videoOut : null,
    poster: existsSync(plan.posterOut) ? plan.posterOut : null,
    keyframeIndices: plan.keyframeIndices,
    keyframes: plan.keyframes,
    ffmpegCommand: ["ffmpeg", ...plan.ffmpegArgs],
    nextVisualQaCommand:
      `python3 skills/ai-asset-pipeline/scripts/visual_qa_jev.py --mode gameplay ` +
      `--frames-dir ${plan.keyframesDir} --fps-report ${plan.reportOut}` +
      (args.styleRef ? ` --style-ref ${path.resolve(args.styleRef)}` : ""),
  };

  writeFileSync(plan.reportOut, JSON.stringify(report, null, 2) + "\n", "utf8");

  if (args.runQa && report.ok) {
    const qa = runChainedVisualQa(args, plan);
    report.visualQa = qa.report;
    if (!qa.report?.pass) {
      report.ok = false;
    }
    writeFileSync(plan.reportOut, JSON.stringify(report, null, 2) + "\n", "utf8");
  }

  return report;
}

function printHelp() {
  console.log(`Usage: d20-capture-webgl --url http://127.0.0.1:5188 [options]

Deterministic 60 fps WebGL gameplay capture + 1080p60 MP4 encode + Jev QA keyframes.

Options:
  --url <loopback-url>       Local game URL (default: http://127.0.0.1:5188)
  --out <dir>                Output directory (default: artifacts/capture-60fps)
  --video-out <path>         MP4 output path (default: <out>/gameplay.mp4)
  --width <px>               Viewport/video width (default: 1920)
  --height <px>              Viewport/video height (default: 1080)
  --fps <n>                  Deterministic capture FPS (default: 60)
  --duration <sec>           Capture duration in seconds (default: 10)
  --frames <n>               Exact frame count (overrides --duration)
  --seed <n>                 Deterministic RNG seed (default: 42)
  --state <name>             Optional initial game state hook
  --headed                   Run headed GPU Chromium (recommended on zoto RTX 4090)
  --choreography <json>      Optional per-frame cue JSON array
  --keyframe-map <k=v,...>   Explicit 1-based frames for hero_closeup,wide_shot,action_frame,hud_frame
  --nvenc                    Encode with h264_nvenc instead of libx264
  --tilt-shift               Apply miniature tilt-shift DoF hook (in-page + ffmpeg)
  --subtitles <srt|ass>      Optional subtitle file
  --subtitles-mode burn|soft Burn subtitles into video or mux as mov_text (default: burn)
  --audio <wav|mp3|aac>      Optional adaptive soundtrack audio file to mux
  --loudnorm                 Normalize muxed audio to -14 LUFS
  --skip-encode              Capture frames & keyframes without running ffmpeg
  --style-ref <img-path>     Locked style reference for Jev visual-QA
  --run-qa                   Automatically chain into d20-visual-qa (--mode gameplay)
  --qa-threshold <0..1>      Visual-QA score threshold (default: 0.75)
  --dry-run                  Validate config and print capture/ffmpeg plan without running
  --mock                     Generate deterministic CI mock frames, keyframes, and report
`);
}

async function main() {
  let args;
  try {
    args = parseArgs(process.argv.slice(2));
  } catch (err) {
    console.error(JSON.stringify({ ok: false, error: err.message }, null, 2));
    process.exit(2);
  }
  if (args.help) {
    printHelp();
    process.exit(0);
  }
  try {
    const report = await runCaptureWorkflow(args);
    console.log(JSON.stringify(report, null, 2));
    process.exit(report.ok ? 0 : 1);
  } catch (err) {
    console.error(JSON.stringify({ ok: false, error: err.message }, null, 2));
    process.exit(1);
  }
}

const isEntrypoint =
  process.argv[1] &&
  realpathSync(path.resolve(process.argv[1])) === realpathSync(fileURLToPath(import.meta.url));

if (isEntrypoint) {
  main();
}
