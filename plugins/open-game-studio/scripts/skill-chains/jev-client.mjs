/**
 * Thin TypeSafe System One client for Jev (Noul / Choice / Score / Box + image assets).
 * Fixture-first by default. Live calls need TYPESAFE_API_KEY (or JEV_API_KEY) in env —
 * never CLI flags. Request shapes match https://docs.typesafe.ai/api and
 * zotoio/agent-sdk-jev-presentation server.mjs.
 *
 * No @typesafe-ai/sdk dependency: keeps Node >= 20 and avoids baking a live SDK into the plugin.
 */
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { newAssetRef } from "./hash.mjs";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
export const FIXTURES_DIR = path.join(__dirname, "fixtures");

export const TYPESAFE_API_BASE = "https://api.typesafe.ai";
export const SYSTEMONE_PATH = "/v1/systemone";
export const MODELS_PATH = "/v1/models";
export const JEV_LATEST = "jev-latest";
/** Box + images require Jev >= 1.14 (docs.typesafe.ai/images). */
export const JEV_VISION_PIN = "jev-1.14.0";

const KEY_ENV = ["TYPESAFE_API_KEY", "JEV_API_KEY"];

export function resolveApiKey(env = process.env) {
  for (const name of KEY_ENV) {
    const v = env[name];
    if (typeof v === "string" && v.trim()) return { name, value: v.trim() };
  }
  return null;
}

/**
 * @typedef {object} ImageAsset
 * @property {"image"} [type]
 * @property {"png"|"jpg"|"jpeg"} format
 * @property {string} data_base64
 */

/**
 * @typedef {object} SystemOneRequest
 * @property {string} [model]
 * @property {string|object|any[]} state
 * @property {Record<string, object>} questions
 * @property {Record<string, ImageAsset>} [assets]
 */

/**
 * @param {SystemOneRequest} request
 * @returns {{ usesImages: boolean, usesBox: boolean, headers: Record<string, string>, model: string }}
 */
export function prepareRequestMeta(request) {
  const usesBox = Object.values(request.questions || {}).some((q) => q?.type === "box");
  const usesImages = Boolean(request.assets && Object.keys(request.assets).length) || usesBox;
  const headers = {
    Authorization: "Bearer <redacted>",
    "Content-Type": "application/json",
    Accept: "application/json",
  };
  if (usesImages) headers["TypeSafe-Danger-Zone-Images"] = "true";
  let model = request.model || JEV_LATEST;
  if (usesImages && model === JEV_LATEST) model = JEV_VISION_PIN;
  return { usesImages, usesBox, headers, model };
}

/**
 * Attach base64 image assets using opaque UUID refs (docs.typesafe.ai/images).
 * @param {object} state
 * @param {Array<{ name: string, format: "png"|"jpg"|"jpeg", data_base64: string }>} images
 */
export function attachImageAssets(state, images = []) {
  const nextState = state && typeof state === "object" && !Array.isArray(state) ? { ...state } : { text: state };
  /** @type {Record<string, ImageAsset>} */
  const assets = {};
  for (const img of images) {
    const ref = newAssetRef(img.name);
    assets[ref] = { type: "image", format: img.format, data_base64: img.data_base64 };
    nextState[img.name] = ref;
  }
  return { state: nextState, assets };
}

function loadFixture(name) {
  const file = path.join(FIXTURES_DIR, name.endsWith(".json") ? name : `${name}.json`);
  return JSON.parse(readFileSync(file, "utf8"));
}

/**
 * @param {object} [opts]
 * @param {"fixture"|"live"} [opts.mode]
 * @param {string} [opts.fixture]
 * @param {typeof fetch} [opts.fetchImpl]
 * @param {string} [opts.baseURL]
 * @param {string} [opts.apiKey]
 * @param {(req: SystemOneRequest) => object | Promise<object>} [opts.fixtureResolver]
 */
export function createJevClient(opts = {}) {
  const mode = opts.mode || (opts.apiKey || resolveApiKey() ? "live" : "fixture");
  const fetchImpl = opts.fetchImpl || globalThis.fetch;
  const baseURL = (opts.baseURL || process.env.TYPESAFE_BASE_URL || TYPESAFE_API_BASE).replace(/\/+$/, "");

  async function systemOne(request, callOpts = {}) {
    const meta = prepareRequestMeta(request);
    const body = { ...request, model: callOpts.model || request.model || meta.model };

    if (mode === "fixture" || callOpts.forceFixture) {
      const fixtureName = callOpts.fixture || opts.fixture;
      if (opts.fixtureResolver) return opts.fixtureResolver(body);
      if (!fixtureName) {
        throw new Error("Fixture mode requires opts.fixture or callOpts.fixture (or fixtureResolver).");
      }
      const fixture = loadFixture(fixtureName);
      return {
        ...fixture,
        model: fixture.model || body.model,
        _meta: { mode: "fixture", fixture: fixtureName, usesImages: meta.usesImages, usesBox: meta.usesBox },
      };
    }

    const key = opts.apiKey || resolveApiKey()?.value;
    if (!key) {
      throw new Error("No API key. Set TYPESAFE_API_KEY (or JEV_API_KEY) or use fixture mode.");
    }

    const headers = {
      Authorization: `Bearer ${key}`,
      "Content-Type": "application/json",
      Accept: "application/json",
    };
    if (meta.usesImages) headers["TypeSafe-Danger-Zone-Images"] = "true";

    const response = await fetchImpl(`${baseURL}${SYSTEMONE_PATH}`, {
      method: "POST",
      headers,
      body: JSON.stringify(body),
    });
    const text = await response.text();
    let parsed;
    try {
      parsed = text ? JSON.parse(text) : undefined;
    } catch {
      parsed = { raw: text.slice(0, 500) };
    }
    if (!response.ok) {
      const err = new Error(`Jev HTTP ${response.status}`);
      err.status = response.status;
      err.body = parsed;
      throw err;
    }
    return {
      ...parsed,
      _meta: { mode: "live", usesImages: meta.usesImages, usesBox: meta.usesBox },
    };
  }

  return {
    mode,
    systemOne,
    prepareRequestMeta,
    attachImageAssets,
  };
}

export function estimateRequestTokens(payload) {
  return Math.ceil(JSON.stringify(payload).length / 4);
}
