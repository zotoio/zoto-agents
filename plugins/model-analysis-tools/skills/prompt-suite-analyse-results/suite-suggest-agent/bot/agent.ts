import { mkdirSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { defineAgent } from "@grok/agent-sdk";

const cwd = process.env.SUITE_SUGGEST_CWD || join(tmpdir(), "suite-suggest-agent");
mkdirSync(cwd, { recursive: true });

const modelId = process.env.SUITE_SUGGEST_MODEL || "grok-4.7";

export default defineAgent({
  model: { id: modelId },
  local: { cwd },
});
