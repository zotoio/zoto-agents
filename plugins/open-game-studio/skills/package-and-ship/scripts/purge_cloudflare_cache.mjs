#!/usr/bin/env node
const HELP = `Usage: node purge_cloudflare_cache.mjs (--urls <url,url> | --everything) [--apply]

Purge the Cloudflare cache for one zone. Without --apply it prints the request and makes no network call.

Options:
  --urls <list>   Comma-separated http(s) URLs to purge
  --everything    Purge the whole zone
  --apply         Send the request (only after the user approved it)
  -h, --help      Show this help

Env vars:
  CLOUDFLARE_API_TOKEN  Token with Cache Purge permission. Required with --apply. Never printed.
  CLOUDFLARE_ZONE_ID    Zone to purge. Required with --apply.

Exit codes: 0 plan printed or purge succeeded, 1 the API or network call failed, 2 bad usage.`;

function fail(message, code = 2) {
  console.error(`purge_cloudflare_cache.mjs: ${message}`);
  process.exit(code);
}

function parseArgs(argv) {
  const args = { urls: null, everything: false, apply: false };
  for (let i = 0; i < argv.length; i++) {
    const key = argv[i];
    if (key === "-h" || key === "--help") {
      console.log(HELP);
      process.exit(0);
    } else if (key === "--everything") args.everything = true;
    else if (key === "--apply") args.apply = true;
    else if (key === "--urls") {
      const value = argv[++i];
      if (!value || value.startsWith("--")) fail("missing value for --urls");
      args.urls = value.split(",").map((u) => u.trim()).filter(Boolean);
    } else fail(`unknown option (see --help): ${key.split("=")[0]}`);
  }
  if (args.everything === (args.urls !== null)) fail("pass exactly one of --urls or --everything");
  if (args.urls !== null) {
    if (args.urls.length === 0) fail("--urls is empty");
    for (const url of args.urls) {
      if (!URL.canParse(url) || !["http:", "https:"].includes(new URL(url).protocol)) fail(`not an http(s) URL: ${url}`);
    }
  }
  return args;
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  const token = (process.env.CLOUDFLARE_API_TOKEN ?? "").trim();
  const zone = (process.env.CLOUDFLARE_ZONE_ID ?? "").trim();
  if (zone && !/^[A-Za-z0-9]+$/.test(zone)) fail("CLOUDFLARE_ZONE_ID must be letters and digits only");

  const endpoint = `https://api.cloudflare.com/client/v4/zones/${zone || "<CLOUDFLARE_ZONE_ID>"}/purge_cache`;
  const body = JSON.stringify(args.everything ? { purge_everything: true } : { files: args.urls });

  if (!args.apply) {
    console.log("PLAN (no network call; add --apply after user approval)");
    console.log(`POST ${endpoint}`);
    console.log("Authorization: Bearer <CLOUDFLARE_API_TOKEN>");
    console.log("Content-Type: application/json");
    console.log(body);
    const unset = [!token && "CLOUDFLARE_API_TOKEN", !zone && "CLOUDFLARE_ZONE_ID"].filter(Boolean);
    if (unset.length) console.log(`Not set yet: ${unset.join(", ")}`);
    return;
  }

  if (!token) fail("CLOUDFLARE_API_TOKEN is not set");
  if (!zone) fail("CLOUDFLARE_ZONE_ID is not set");

  // Header validation errors quote the header value, so every message is scrubbed.
  const scrub = (text) => String(text).replaceAll(token, "[REDACTED]");
  let response;
  let result;
  try {
    response = await fetch(endpoint, {
      method: "POST",
      headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
      body,
      redirect: "error",
      signal: AbortSignal.timeout(30000),
    });
    result = await response.json();
  } catch (err) {
    const status = response ? ` (HTTP ${response.status})` : "";
    fail(scrub(`request failed${status}: ${err.cause?.message ?? err.message}`), 1);
  }

  if (result?.success !== true) {
    const errors = (result?.errors ?? []).map((e) => `${e.code}: ${e.message}`).join("; ");
    fail(scrub(`Cloudflare API error (HTTP ${response.status}): ${errors || "success was false"}`), 1);
  }
  console.log(args.everything ? "Purged: everything in the zone" : `Purged ${args.urls.length} URL(s)`);
}

main().catch((err) => fail(err.name, 1));
