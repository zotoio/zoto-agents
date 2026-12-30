#!/usr/bin/env node
/**
 * Plays a running game the way people break it: a bot round, an idle round, a key-mash round and a
 * phone-sized round, then measures restart time, frame times and leaks across restarts.
 *
 * The game must expose window.__GAME_TEST_HOOKS__ with getDiagnostics() returning { state, ... } where
 * state is "active" during play. Optional hooks: playBot(name), restart(), setState("lose"). Missing hooks are reported
 * as "not measured", never as a pass.
 *
 * Usage: node playtest_rounds.mjs --url http://127.0.0.1:5188 [--out artifacts/playtest] [--seconds 12]
 * Exit codes: 0 every measured check passed, 1 a check failed, 2 bad usage.
 *
 * Round design adapted from seeconever/game-studio (MIT).
 */
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { createRequire } from "node:module";
import path from "node:path";

const LOOPBACK = new Set(["127.0.0.1", "localhost", "[::1]"]);
const SOFTWARE_GPU = /swiftshader|llvmpipe|software|basic render/i;
const MASH_KEYS = ["ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown", "Space", "KeyA", "KeyD", "Enter"];

function usageError(message) {
  console.error(`playtest_rounds.mjs error: ${message}`);
  process.exit(2);
}

const HELP = `Usage: node playtest_rounds.mjs --url <loopback-url> [--out <dir>] [--seconds <n>]

Plays bot, idle, key-mash and phone-sized rounds on a running local build, then measures restart time,
frame times and leaks across restarts. The game must expose window.__GAME_TEST_HOOKS__.getDiagnostics().
Missing hooks are reported as "not measured", never as a pass.

Options:
  --url <url>       local build to test (127.0.0.1, localhost or [::1] only; default http://127.0.0.1:5188)
  --out <dir>       folder for the report and screenshots (default artifacts/playtest)
  --seconds <n>     length of each round, 2 to 600 (default 12)
  -h, --help        show this help

Environment variables: none.
Exit codes: 0 every measured check passed, 1 a check failed, 2 bad usage.`;

function parseArgs(argv) {
  if (argv.includes("--help") || argv.includes("-h")) {
    console.log(HELP);
    process.exit(0);
  }
  const args = { url: "http://127.0.0.1:5188", out: "artifacts/playtest", seconds: 12 };
  for (let i = 0; i < argv.length; i++) {
    const key = argv[i];
    if (!["--url", "--out", "--seconds"].includes(key)) usageError(`unknown option ${key}`);
    const value = argv[++i];
    if (!value) usageError(`missing value for ${key}`);
    args[key.slice(2)] = key === "--seconds" ? Number(value) : value;
  }
  if (!(args.seconds >= 2 && args.seconds <= 600)) usageError("--seconds must be from 2 to 600");
  let url;
  try {
    url = new URL(args.url);
  } catch {
    usageError("--url is not a valid URL");
  }
  if (!["http:", "https:"].includes(url.protocol)) usageError("--url must use http:// or https://");
  if (!LOOPBACK.has(url.hostname)) usageError("--url must be a local address; playtest your own build only");
  return args;
}

function loadPlaywright() {
  for (const name of ["playwright", "@playwright/test"]) {
    try {
      return createRequire(path.join(process.cwd(), "package.json"))(name);
    } catch {
      continue;
    }
  }
  return usageError("playwright is not installed here. Run: pnpm add -D playwright && pnpm exec playwright install chromium");
}

const percentile = (sorted, p) => sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * p))];

async function openRound(browser, args, phone) {
  const context = await browser.newContext({
    viewport: phone ? { width: 390, height: 844 } : { width: 1280, height: 720 },
    deviceScaleFactor: phone ? 2 : 1,
    hasTouch: phone,
    isMobile: phone,
  });
  const page = await context.newPage();
  const errors = [];
  page.on("console", (m) => m.type() === "error" && errors.push(m.text()));
  page.on("pageerror", (e) => errors.push(String(e)));
  page.on("requestfailed", (r) => errors.push(`${r.url()} ${r.failure()?.errorText ?? "failed"}`));
  await page.goto(args.url, { waitUntil: "load", timeout: 30000 });
  await page.waitForTimeout(500);
  const hasHooks = await page.evaluate(() => typeof window.__GAME_TEST_HOOKS__?.getDiagnostics === "function");
  if (!hasHooks) throw new Error("the page does not expose window.__GAME_TEST_HOOKS__.getDiagnostics()");
  return { context, page, errors };
}

const diagnostics = (page) => page.evaluate(() => window.__GAME_TEST_HOOKS__.getDiagnostics());

async function measureFrames(page, seconds) {
  const frames = await page.evaluate(
    (ms) =>
      new Promise((resolve) => {
        const out = [];
        const begin = performance.now();
        let last = begin;
        const tick = (now) => {
          out.push(now - last);
          last = now;
          if (now - begin < ms) requestAnimationFrame(tick);
          else resolve(out.slice(1));
        };
        requestAnimationFrame(tick);
      }),
    seconds * 1000
  );
  frames.sort((a, b) => a - b);
  return { p50: Number(percentile(frames, 0.5).toFixed(1)), p95: Number(percentile(frames, 0.95).toFixed(1)) };
}

/** Returns the next press number, so a second call continues the sequence instead of repeating it. */
async function mash(page, seconds, first = 0) {
  const end = Date.now() + seconds * 1000;
  let i = first;
  while (Date.now() < end) {
    // Restart keys only now and then, or the round would never get past the first seconds.
    const key = i % 150 === 149 ? "KeyR" : MASH_KEYS[(i * 5 + (i >> 2)) % MASH_KEYS.length];
    await page.keyboard.down(key);
    await page.waitForTimeout(20 + ((i * 37) % 60));
    if (i % 3 !== 0) await page.keyboard.up(key);
    i++;
  }
  for (const key of [...MASH_KEYS, "KeyR"]) await page.keyboard.up(key);
  return i;
}

async function restartChecks(page) {
  return page.evaluate(async () => {
    const hooks = window.__GAME_TEST_HOOKS__;
    if (typeof hooks.restart !== "function") return null;
    const frame = () => new Promise((r) => requestAnimationFrame(r));
    const state = () => hooks.getDiagnostics().state;
    const restart = async () => {
      const begin = performance.now();
      await hooks.restart();
      do await frame();
      while (state() !== "active" && performance.now() - begin < 1000);
      await frame();
      return { ms: Math.round(performance.now() - begin), active: state() === "active" };
    };

    // Start from a lost game when possible: restarting one that is still running would hide a dead retry.
    if (typeof hooks.setState === "function") await hooks.setState("lose");
    await frame();
    const from = state();
    const first = await restart();
    const before = hooks.getDiagnostics();
    let active = first.active;
    for (let i = 0; i < 10 && active; i++) active = (await restart()).active;
    const after = hooks.getDiagnostics();
    const count = (d) => (typeof d.geometries === "number" ? d.geometries + (d.textures ?? 0) : null);
    return { restartMs: first.ms, from, active, state: after.state, resourcesBefore: count(before), resourcesAfter: count(after) };
  });
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  const { chromium } = loadPlaywright();
  const outDir = path.resolve(args.out);
  await mkdir(outDir, { recursive: true });
  // Headless Chromium on Linux picks its software renderer even when a GPU is present. --enable-gpu turns
  // the real one on, and still falls back to software on a machine without one.
  const browser = await chromium.launch({ args: ["--enable-gpu", "--ignore-gpu-blocklist"] });

  const report = { url: args.url, gpu: "unknown", frameTimeTrusted: false, rounds: [], checks: [] };
  const shots = [];
  const check = (id, pass, detail) => report.checks.push({ id, status: pass === null ? "not measured" : pass ? "pass" : "fail", detail });

  try {
    for (const name of ["bot", "idle", "mash", "phone"]) {
      const { context, page, errors } = await openRound(browser, args, name === "phone");
      const round = { name };
      if (report.gpu === "unknown") {
        report.gpu = await page.evaluate(() => {
          const gl = document.createElement("canvas").getContext("webgl2");
          const info = gl?.getExtension("WEBGL_debug_renderer_info");
          return info ? gl.getParameter(info.UNMASKED_RENDERER_WEBGL) : "unknown";
        });
        report.frameTimeTrusted = report.gpu !== "unknown" && !SOFTWARE_GPU.test(report.gpu);
      }
      if (name === "bot" || name === "phone") {
        round.botUsed = await page.evaluate(() => {
          const hooks = window.__GAME_TEST_HOOKS__;
          if (typeof hooks.playBot !== "function") return false;
          hooks.playBot("careful");
          return true;
        });
      }
      const middle = path.join(outDir, `${name}-middle.png`);
      let presses = 0;
      if (name === "mash") presses = await mash(page, args.seconds / 2);
      else round.frameMs = await measureFrames(page, args.seconds / 2);
      await page.screenshot({ path: middle });
      if (name === "mash") round.presses = await mash(page, args.seconds / 2, presses);
      else await page.waitForTimeout(args.seconds * 500);
      const end = path.join(outDir, `${name}-end.png`);
      await page.screenshot({ path: end });
      shots.push({ name: `${name} middle`, path: middle }, { name: `${name} end`, path: end });
      round.diagnostics = await diagnostics(page);
      round.errors = errors;
      check(`${name}: no errors`, errors.length === 0, errors[0] ?? "");

      if (name === "bot") {
        const restart = await restartChecks(page);
        check(
          "restart returns to play under 1 s",
          restart && restart.active && restart.restartMs < 1000,
          !restart ? "no restart() hook" : restart.active ? `${restart.restartMs} ms from "${restart.from}"` : `still "${restart.state}"`
        );
        const known = restart && restart.resourcesBefore !== null;
        check(
          "no GPU leak over 10 restarts",
          known ? restart.resourcesAfter <= restart.resourcesBefore : null,
          known ? `${restart.resourcesBefore} -> ${restart.resourcesAfter}` : "diagnostics has no geometries count"
        );
        check(
          "p95 frame under 20 ms",
          report.frameTimeTrusted ? round.frameMs.p95 < 20 : null,
          report.frameTimeTrusted ? `${round.frameMs.p95} ms` : `software GPU (${report.gpu}); measure on a real one`
        );
      }
      report.rounds.push(round);
      await context.close();
    }

    const cells = await Promise.all(
      shots.map(async (s) => `<figure><img src="data:image/png;base64,${(await readFile(s.path)).toString("base64")}"><figcaption>${s.name}</figcaption></figure>`)
    );
    const sheet = await browser.newPage({ viewport: { width: 1280, height: 760 } });
    await sheet.setContent(
      `<style>body{margin:8px;background:#111;color:#eee;font:14px sans-serif;display:grid;grid-template-columns:repeat(4,1fr);gap:8px}figure{margin:0}img{width:100%;height:330px;object-fit:contain;background:#000}</style>${cells.join("")}`
    );
    report.contactSheet = path.join(outDir, "contact-sheet.png");
    await sheet.screenshot({ path: report.contactSheet });
  } finally {
    await browser.close();
  }

  report.pass = report.checks.every((c) => c.status !== "fail");
  await writeFile(path.join(outDir, "report.json"), JSON.stringify(report, null, 2) + "\n");
  console.log(`GPU: ${report.gpu}`);
  for (const c of report.checks) console.log(`${c.status.toUpperCase().padEnd(12)}  ${c.id}${c.detail ? ` (${c.detail})` : ""}`);
  console.log(`Contact sheet: ${report.contactSheet}`);
  process.exit(report.pass ? 0 : 1);
}

main().catch((err) => {
  console.error(`playtest_rounds.mjs error: ${err.message}`);
  process.exit(1);
});
