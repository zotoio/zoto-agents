/**
 * Built-in OpenAI-compatible chat adapter (works with Ollama /v1 and cloud OpenAI).
 * Zero npm deps — raw fetch. Secrets only via env / config (never CLI --api-key).
 */
import { resolveLlmConfig } from "./llm-config.mjs";

/**
 * @param {object} [opts]
 * @param {ReturnType<typeof resolveLlmConfig>} [opts.config]
 * @param {typeof fetch} [opts.fetchImpl]
 */
export function createLlmAdapter(opts = {}) {
  const config = opts.config || resolveLlmConfig();
  const fetchImpl = opts.fetchImpl || globalThis.fetch;

  /**
   * @param {object} req
   * @param {string} req.model
   * @param {Array<{ role: string, content: string }>} req.messages
   * @param {number} [req.maxTokens]
   * @param {number} [req.temperature]
   * @param {boolean} [req.json]
   */
  async function chat(req) {
    if (config.provider === "off") {
      const err = new Error("LLM provider is off");
      err.code = "LLM_OFF";
      throw err;
    }
    const url = `${config.baseURL}/chat/completions`;
    const body = {
      model: req.model,
      messages: req.messages,
      temperature: req.temperature ?? 0.2,
      max_tokens: req.maxTokens ?? 1024,
    };
    if (req.json) {
      body.response_format = { type: "json_object" };
    }

    const headers = {
      "Content-Type": "application/json",
      Accept: "application/json",
    };
    if (config.apiKey) headers.Authorization = `Bearer ${config.apiKey}`;

    const response = await fetchImpl(url, {
      method: "POST",
      headers,
      body: JSON.stringify(body),
    });
    const text = await response.text();
    let parsed;
    try {
      parsed = text ? JSON.parse(text) : {};
    } catch {
      parsed = { raw: text.slice(0, 800) };
    }
    if (!response.ok) {
      const err = new Error(`LLM HTTP ${response.status} at ${config.baseURL}`);
      err.status = response.status;
      err.body = parsed;
      err.code = "LLM_HTTP";
      throw err;
    }

    const content = parsed.choices?.[0]?.message?.content ?? "";
    const usage = normalizeUsage(parsed.usage);
    return {
      content: typeof content === "string" ? content : JSON.stringify(content),
      model: parsed.model || req.model,
      usage,
      provider: config.provider,
      raw: parsed,
    };
  }

  /**
   * Ask for a JSON object; retry once with parse error if needed.
   * @param {object} req
   */
  async function chatJson(req) {
    const first = await chat({ ...req, json: true });
    try {
      return { ...first, json: parseJsonObject(first.content) };
    } catch (parseErr) {
      const retry = await chat({
        ...req,
        json: true,
        messages: [
          ...req.messages,
          { role: "assistant", content: first.content },
          {
            role: "user",
            content: `Your previous reply was not valid JSON (${parseErr.message}). Reply with a single JSON object only.`,
          },
        ],
      });
      return {
        ...retry,
        usage: sumUsage(first.usage, retry.usage),
        json: parseJsonObject(retry.content),
      };
    }
  }

  return {
    config,
    chat,
    chatJson,
  };
}

function normalizeUsage(usage) {
  if (!usage || typeof usage !== "object") {
    return { input_tokens: 0, output_tokens: 0 };
  }
  return {
    input_tokens: Number(usage.prompt_tokens ?? usage.input_tokens ?? 0) || 0,
    output_tokens: Number(usage.completion_tokens ?? usage.output_tokens ?? 0) || 0,
  };
}

function sumUsage(a, b) {
  return {
    input_tokens: (a?.input_tokens || 0) + (b?.input_tokens || 0),
    output_tokens: (a?.output_tokens || 0) + (b?.output_tokens || 0),
  };
}

function parseJsonObject(text) {
  const raw = String(text || "").trim();
  try {
    const v = JSON.parse(raw);
    if (v && typeof v === "object" && !Array.isArray(v)) return v;
  } catch {
    // fall through to fence extract
  }
  const m = raw.match(/\{[\s\S]*\}/);
  if (!m) throw new Error("no JSON object in model reply");
  const v = JSON.parse(m[0]);
  if (!v || typeof v !== "object" || Array.isArray(v)) throw new Error("JSON root must be object");
  return v;
}
