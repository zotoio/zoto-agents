#!/usr/bin/env node
/**
 * Safely reports whether optional external asset/publish API keys are present
 * in the current process environment. Prints ONLY `KEY=SET` or `KEY=MISSING`.
 * Never prints secret values and never sources shell startup files.
 */

const KEYS = [
  "OPENAI_API_KEY",
  "D20_LLM_API_KEY",
  "GEMINI_API_KEY",
  "GOOGLE_API_KEY",
  "XAI_API_KEY",
  "TRIPO_API_KEY",
  "ELEVENLABS_API_KEY",
  "ACESTEP_API_KEY",
  "BUTLER_API_KEY",
  "TYPESAFE_API_KEY",
  "JEV_API_KEY",
];

for (const key of KEYS) {
  const value = process.env[key];
  const status = typeof value === "string" && value.trim().length > 0 ? "SET" : "MISSING";
  process.stdout.write(`${key}=${status}\n`);
}
