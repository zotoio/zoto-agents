/**
 * Resolve LLM feed / design provider config from env + CLI overrides.
 * Conventions aligned with Andrew’s OpenAI-compatible / Ollama setups
 * (botz-mcp-swarm, humane-mesh): configurable base URL, optional key, provider:model.
 *
 * Env (first match wins per field):
 *   D20_LLM_PROVIDER | SKILL_CHAIN_LLM_PROVIDER  → ollama | openai | off
 *   D20_LLM_BASE_URL | OPENAI_BASE_URL | OLLAMA_HOST
 *   D20_LLM_API_KEY | OPENAI_API_KEY
 *   D20_LLM_MODEL | D20_LLM_FEED_MODEL           → cheap feed model
 *   D20_LLM_DESIGN_MODEL                         → high-end original design (short)
 *   D20_LLM_FEED_CACHE | SKILL_CHAIN_FEED_CACHE  → replay cache path
 */

export const DEFAULT_OLLAMA_BASE = "http://127.0.0.1:11434/v1";
export const DEFAULT_OPENAI_BASE = "https://api.openai.com/v1";
export const DEFAULT_FEED_MODEL_OLLAMA = "gemma2:9b";
export const DEFAULT_FEED_MODEL_OPENAI = "gpt-4.1-mini";
export const DEFAULT_DESIGN_MODEL = "claude-opus-4";

/**
 * @param {object} [overrides]
 * @param {string} [overrides.provider]
 * @param {string} [overrides.baseURL]
 * @param {string} [overrides.apiKey]
 * @param {string} [overrides.feedModel]
 * @param {string} [overrides.designModel]
 * @param {string} [overrides.cachePath]
 * @param {string} [overrides.mode]  auto | llm | deterministic
 * @param {NodeJS.ProcessEnv} [overrides.env]
 */
export function resolveLlmConfig(overrides = {}) {
  const env = overrides.env || process.env;
  const explicitProvider = (
    overrides.provider ||
    env.D20_LLM_PROVIDER ||
    env.SKILL_CHAIN_LLM_PROVIDER ||
    ""
  )
    .trim()
    .toLowerCase();

  let mode = (overrides.mode || env.D20_LLM_FEED_MODE || "auto").toLowerCase();
  if (mode === "ollama" || mode === "openai") {
    // CLI convenience: --feed ollama|openai implies llm mode + provider
  } else if (!["auto", "llm", "deterministic"].includes(mode)) {
    mode = "auto";
  }

  let provider = explicitProvider;
  if (mode === "ollama" || mode === "openai") {
    provider = mode;
    mode = "llm";
  }
  if (!provider || provider === "auto") {
    if (env.OPENAI_API_KEY || env.D20_LLM_API_KEY) provider = "openai";
    else if (env.OLLAMA_HOST || env.D20_LLM_BASE_URL || env.OPENAI_BASE_URL) {
      const base = env.D20_LLM_BASE_URL || env.OPENAI_BASE_URL || env.OLLAMA_HOST || "";
      provider = /11434|ollama/i.test(base) ? "ollama" : "openai";
    } else if (mode === "llm") {
      provider = "ollama"; // local-first when user explicitly asks for llm
    } else {
      provider = "off"; // auto with no credentials → deterministic fallback
    }
  }
  if (provider === "off" || provider === "none" || provider === "deterministic") {
    provider = "off";
  }

  const baseURL = normalizeBaseUrl(
    overrides.baseURL ||
      env.D20_LLM_BASE_URL ||
      env.OPENAI_BASE_URL ||
      (provider === "ollama" ? env.OLLAMA_HOST || DEFAULT_OLLAMA_BASE : DEFAULT_OPENAI_BASE),
    provider === "off" ? "ollama" : provider,
  );

  const apiKey =
    overrides.apiKey ||
    env.D20_LLM_API_KEY ||
    env.OPENAI_API_KEY ||
    (provider === "ollama" ? "ollama" : "");

  const feedModel =
    overrides.feedModel ||
    env.D20_LLM_FEED_MODEL ||
    env.D20_LLM_MODEL ||
    (provider === "openai" ? DEFAULT_FEED_MODEL_OPENAI : DEFAULT_FEED_MODEL_OLLAMA);

  const designModel =
    overrides.designModel || env.D20_LLM_DESIGN_MODEL || DEFAULT_DESIGN_MODEL;

  const cachePath =
    overrides.cachePath || env.D20_LLM_FEED_CACHE || env.SKILL_CHAIN_FEED_CACHE || "";

  const liveReady = provider !== "off" && Boolean(baseURL) && (mode === "llm" || mode === "auto");

  return {
    provider,
    baseURL,
    apiKey,
    feedModel,
    designModel,
    cachePath,
    mode: provider === "off" && mode === "auto" ? "deterministic" : mode,
    configured: liveReady,
    liveReady,
  };
}

function normalizeBaseUrl(raw, provider) {
  let u = String(raw || "").trim().replace(/\/+$/, "");
  if (!u) return provider === "ollama" ? DEFAULT_OLLAMA_BASE : DEFAULT_OPENAI_BASE;
  // OLLAMA_HOST often lacks /v1; OpenAI-compatible chat needs it.
  if (!/\/v1$/i.test(u)) u = `${u}/v1`;
  return u;
}
