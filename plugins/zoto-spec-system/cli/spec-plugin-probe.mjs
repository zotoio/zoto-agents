#!/usr/bin/env tsx
import { createRequire as __specCreateRequire } from "module"; const require = __specCreateRequire(import.meta.url);
import {
  probeSpecPlugin
} from "./chunk-VFGHKRQN.mjs";
import "./chunk-DK63AAAM.mjs";

// scripts/spec-plugin-probe.ts
function main() {
  const reqIdx = process.argv.indexOf("--required");
  const required = reqIdx >= 0 ? process.argv[reqIdx + 1] : void 0;
  const repoIdx = process.argv.indexOf("--repo-root");
  const repoRoot = repoIdx >= 0 ? process.argv[repoIdx + 1] : void 0;
  const result = probeSpecPlugin(required, { repoRoot });
  console.log(JSON.stringify(result, null, 2));
  process.exit(result.status === "ok" ? 0 : 1);
}
main();
