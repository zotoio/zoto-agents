#!/usr/bin/env node
/**
 * Portable Playwright browser QA & canvas pixel inspector for 2D/3D web games.
 *
 * Captures screenshots, console/page/network error counts, WebGL renderer info,
 * optional window.__GAME_TEST_HOOKS__ diagnostics, and basic canvas non-blank
 * variance metrics (via canvas 2D sampling inside the browser — zero extra deps
 * beyond playwright).
 *
 * Usage:
 *   node inspect_canvas.mjs --url http://127.0.0.1:5188 --out artifacts/captures [--state active] [--mobile]
 *   node inspect_canvas.mjs --url http://127.0.0.1:5188 --manifest artifacts/evidence.json
 */

import { mkdir, readFile, writeFile } from "node:fs/promises";
import { createRequire } from "node:module";
import path from "node:path";

const require = createRequire(import.meta.url);

function loadPlaywright() {
  // Resolve playwright from current working directory first, then global/local node_modules
  for (const base of [process.cwd(), import.meta.dirname]) {
    try {
      const localReq = createRequire(path.join(base, "package.json"));
      return localReq("playwright");
    } catch {
      // try @playwright/test
      try {
        const localReq = createRequire(path.join(base, "package.json"));
        return localReq("@playwright/test");
      } catch {
        // continue
      }
    }
  }
  return require("playwright");
}

function parseArgs(argv) {
  const args = {
    url: "http://127.0.0.1:5188",
    out: "artifacts/captures",
    manifest: null,
    state: null,
    mobile: false,
    seed: null,
    runId: null,
    wait: 400,
  };
  for (let i = 0; i < argv.length; i++) {
    const k = argv[i];
    const next = () => {
      if (i + 1 >= argv.length) throw new Error(`Missing value for ${k}`);
      return argv[++i];
    };
    if (k === "--url") args.url = next();
    else if (k === "--out") args.out = next();
    else if (k === "--manifest") args.manifest = next();
    else if (k === "--state") args.state = next();
    else if (k === "--seed") args.seed = Number(next());
    else if (k === "--run-id") args.runId = next();
    else if (k === "--wait") args.wait = Number(next());
    else if (k === "--mobile") args.mobile = true;
    else if (k === "-h" || k === "--help") {
      console.log(
        "Usage: node inspect_canvas.mjs --url <http(s)-url> [--manifest <evidence.json> | --out <dir> --state <name> [--mobile]]"
      );
      process.exit(0);
    } else {
      throw new Error(`Unknown option: ${k}`);
    }
  }
  const parsed = new URL(args.url);
  if (!["http:", "https:"].includes(parsed.protocol)) {
    throw new Error("--url must use http:// or https://");
  }
  return args;
}

async function runCapture(browser, baseUrl, entry, defaults) {
  const mobile = Boolean(entry.mobile);
  const viewport = mobile ? { width: 390, height: 844 } : { width: 1280, height: 720 };
  const context = await browser.newContext({
    viewport,
    deviceScaleFactor: mobile ? 2 : 1,
    hasTouch: mobile,
    isMobile: mobile,
  });
  const page = await context.newPage();

  const consoleErrors = [];
  const pageErrors = [];
  const failedRequests = [];

  page.on("console", (msg) => {
    if (msg.type() === "error") consoleErrors.push(msg.text());
  });
  page.on("pageerror", (err) => {
    pageErrors.push(String(err));
  });
  page.on("requestfailed", (req) => {
    failedRequests.push(`${req.method()} ${req.url()} (${req.failure()?.errorText || "failed"})`);
  });

  const targetUrl = new URL(baseUrl);
  if (entry.state) targetUrl.searchParams.set("state", entry.state);

  await page.goto(targetUrl.toString(), { waitUntil: "networkidle", timeout: 30000 });
  await page.waitForTimeout(defaults.wait);

  const probe = await page.evaluate(
    async ({ seed, state }) => {
      const hooks = window.__GAME_TEST_HOOKS__;
      if (hooks) {
        if (typeof seed === "number" && typeof hooks.setSeed === "function") hooks.setSeed(seed);
        if (state && typeof hooks.setState === "function") await hooks.setState(state);
        if (typeof hooks.step === "function") hooks.step(5);
      }

      // The biggest one: a minimap or graph canvas can come first in the page.
      const area = (c) => c.clientWidth * c.clientHeight;
      const canvas = [...document.querySelectorAll("canvas")].sort((a, b) => area(b) - area(a))[0];
      let canvasSize = null;
      let glRenderer = null;
      let pixelStats = null;

      if (canvas) {
        const rect = canvas.getBoundingClientRect();
        canvasSize = {
          width: canvas.width,
          height: canvas.height,
          cssWidth: Math.round(rect.width),
          cssHeight: Math.round(rect.height),
        };
        try {
          const gl =
            canvas.getContext("webgl2") ||
            canvas.getContext("webgl");
          if (gl) {
            const dbg = gl.getExtension("WEBGL_debug_renderer_info");
            glRenderer = dbg ? gl.getParameter(dbg.UNMASKED_RENDERER_WEBGL) : gl.getParameter(gl.RENDERER);
          }
        } catch {
          // ignore
        }

        // Try live canvas sampling (works when preserveDrawingBuffer is true or hooks.step just rendered)
        try {
          const sample = document.createElement("canvas");
          sample.width = 64;
          sample.height = 36;
          const ctx = sample.getContext("2d");
          if (ctx) {
            ctx.drawImage(canvas, 0, 0, sample.width, sample.height);
            const data = ctx.getImageData(0, 0, sample.width, sample.height).data;
            let sum = 0;
            let sumSq = 0;
            let nonZeroAlpha = 0;
            const n = sample.width * sample.height;
            for (let i = 0; i < data.length; i += 4) {
              const lum = 0.2126 * data[i] + 0.7152 * data[i + 1] + 0.0722 * data[i + 2];
              sum += lum;
              sumSq += lum * lum;
              if (data[i + 3] > 0) nonZeroAlpha++;
            }
            if (nonZeroAlpha > 0) {
              const mean = sum / n;
              const stdDev = Math.sqrt(Math.max(0, sumSq / n - mean * mean));
              pixelStats = {
                source: "canvas",
                meanLuminance: Number(mean.toFixed(2)),
                stdDevLuminance: Number(stdDev.toFixed(2)),
                opaqueRatio: Number((nonZeroAlpha / n).toFixed(3)),
              };
            }
          }
        } catch {
          // Fallback to compositor screenshot sampling below
        }
      }

      const diagnostics =
        hooks && typeof hooks.getDiagnostics === "function" ? hooks.getDiagnostics() : null;

      return { canvasSize, glRenderer, pixelStats, diagnostics };
    },
    { seed: entry.seed ?? defaults.seed, state: entry.state ?? null }
  );

  await mkdir(path.dirname(entry.screenshot), { recursive: true });
  await mkdir(path.dirname(entry.report), { recursive: true });
  const shotBuf = await page.screenshot({ path: entry.screenshot, fullPage: false });

  // Compositor screenshot fallback when WebGL preserveDrawingBuffer is false
  if (!probe.pixelStats && shotBuf.length > 0) {
    const dataUrl = `data:image/png;base64,${shotBuf.toString("base64")}`;
    probe.pixelStats = await page.evaluate(async (url) => {
      const img = new Image();
      await new Promise((resolve, reject) => {
        img.onload = resolve;
        img.onerror = reject;
        img.src = url;
      });
      const sample = document.createElement("canvas");
      sample.width = 64;
      sample.height = 36;
      const ctx = sample.getContext("2d");
      if (!ctx) return null;
      ctx.drawImage(img, 0, 0, sample.width, sample.height);
      const data = ctx.getImageData(0, 0, sample.width, sample.height).data;
      let sum = 0;
      let sumSq = 0;
      let nonZeroAlpha = 0;
      const n = sample.width * sample.height;
      for (let i = 0; i < data.length; i += 4) {
        const lum = 0.2126 * data[i] + 0.7152 * data[i + 1] + 0.0722 * data[i + 2];
        sum += lum;
        sumSq += lum * lum;
        if (data[i + 3] > 0) nonZeroAlpha++;
      }
      const mean = sum / n;
      const stdDev = Math.sqrt(Math.max(0, sumSq / n - mean * mean));
      return {
        source: "compositor-screenshot",
        meanLuminance: Number(mean.toFixed(2)),
        stdDevLuminance: Number(stdDev.toFixed(2)),
        opaqueRatio: Number((nonZeroAlpha / n).toFixed(3)),
      };
    }, dataUrl);
  }

  const blankCanvas =
    !probe.canvasSize ||
    probe.canvasSize.width === 0 ||
    probe.canvasSize.height === 0 ||
    (probe.pixelStats !== null && probe.pixelStats.stdDevLuminance < 1.0);

  const pass =
    !blankCanvas &&
    consoleErrors.length === 0 &&
    pageErrors.length === 0 &&
    failedRequests.length === 0;

  const report = {
    id: entry.id,
    runId: entry.runId ?? defaults.runId,
    url: targetUrl.toString(),
    viewport,
    mobile,
    state: entry.state ?? null,
    pass,
    blankCanvas,
    consoleErrors: consoleErrors.length,
    pageErrors: pageErrors.length,
    failedRequests: failedRequests.length,
    errors: { consoleErrors, pageErrors, failedRequests },
    ...probe,
    screenshot: entry.screenshot,
  };

  await writeFile(entry.report, JSON.stringify(report, null, 2) + "\n", "utf8");
  await context.close();
  return report;
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  const { chromium } = loadPlaywright();

  let captures;
  let defaults = { seed: args.seed, runId: args.runId, wait: args.wait };

  if (args.manifest) {
    const manifest = JSON.parse(await readFile(args.manifest, "utf8"));
    defaults.runId = manifest.runId ?? defaults.runId;
    defaults.seed = manifest.seed ?? defaults.seed;
    captures = (manifest.captures || []).map((c, idx) => ({
      id: c.id || `capture-${idx}`,
      mobile: Boolean(c.mobile),
      state: c.state ?? null,
      seed: c.seed ?? defaults.seed,
      runId: defaults.runId,
      screenshot: path.resolve(c.screenshot),
      report: path.resolve(c.report),
    }));
  } else {
    const mode = args.mobile ? "mobile" : "desktop";
    const base = args.state ? `${mode}-${args.state}` : mode;
    captures = [
      {
        id: base,
        mobile: args.mobile,
        state: args.state,
        seed: args.seed,
        runId: args.runId,
        screenshot: path.resolve(args.out, `${base}.png`),
        report: path.resolve(args.out, `${base}.json`),
      },
    ];
  }

  const browser = await chromium.launch({
    headless: true,
    // Uses the real GPU, and software when there is none. Terrain and cloud shaders crash or come out blank in software.
    args: ["--enable-gpu", "--ignore-gpu-blocklist"],
  });

  let allPassed = true;
  try {
    for (const entry of captures) {
      const rep = await runCapture(browser, args.url, entry, defaults);
      const status = rep.pass ? "PASS" : "FAIL";
      if (!rep.pass) allPassed = false;
      const std = rep.pixelStats ? `std=${rep.pixelStats.stdDevLuminance}` : "std=n/a";
      console.log(
        `${status}  ${rep.id}  gpu="${rep.glRenderer || "n/a"}"  ${std}  errors=${rep.consoleErrors}/${rep.pageErrors}/${rep.failedRequests}  -> ${entry.screenshot}`
      );
    }
  } finally {
    await browser.close();
  }

  if (!allPassed) process.exit(1);
}

main().catch((err) => {
  console.error(`inspect_canvas.mjs error: ${err.message}`);
  process.exit(1);
});
