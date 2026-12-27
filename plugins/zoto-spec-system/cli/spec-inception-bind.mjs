#!/usr/bin/env tsx
import { createRequire as __specCreateRequire } from "module"; const require = __specCreateRequire(import.meta.url);
import {
  INCEPTION_HANDOFF_API
} from "./chunk-X6B6PE6M.mjs";
import "./chunk-DK63AAAM.mjs";

// src/inception-spec-binding.ts
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "fs";
import { dirname, join, relative, resolve } from "path";
var INCEPTION_SPEC_BINDING_API = "spec-inception-spec-binding/v1";
var INCEPTION_SPEC_BINDING_BASENAME = "inception.spec-binding.json";
function specBindingRelativePath(specDirectory) {
  const normalized = specDirectory.replace(/\\/g, "/").replace(/\/$/, "");
  return `${normalized}/.zoto/spec-system/${INCEPTION_SPEC_BINDING_BASENAME}`;
}
function specBindingAbsolutePath(repoRoot, specDirectory) {
  return join(repoRoot, ...specBindingRelativePath(specDirectory).split("/"));
}
function normalizeRepoRel(repoRoot, absOrRel) {
  const abs = resolve(repoRoot, absOrRel);
  return relative(repoRoot, abs).replace(/\\/g, "/");
}
function buildSpecBinding(repoRoot, specDirectory, handoffPath, handoff) {
  return {
    apiVersion: INCEPTION_SPEC_BINDING_API,
    templateId: handoff.templateId,
    handoffApiVersion: INCEPTION_HANDOFF_API,
    handoffPath: normalizeRepoRel(repoRoot, handoffPath),
    specDirectory: normalizeRepoRel(repoRoot, specDirectory),
    boundAt: (/* @__PURE__ */ new Date()).toISOString(),
    planApproved: handoff.planApproved,
    executionEnabled: handoff.executionEnabled,
    briefArtifact: handoff.briefArtifact,
    planArtifact: handoff.planArtifact,
    tier: handoff.tier,
    createGuidance: handoff.createGuidance,
    executeGuidance: handoff.executeGuidance,
    capturedSummary: handoff.capturedSummary
  };
}
function writeSpecBinding(repoRoot, specDirectory, handoffPath, handoff) {
  const binding = buildSpecBinding(repoRoot, specDirectory, handoffPath, handoff);
  const bindingPath = specBindingAbsolutePath(repoRoot, specDirectory);
  mkdirSync(dirname(bindingPath), { recursive: true });
  writeFileSync(bindingPath, `${JSON.stringify(binding, null, 2)}
`, "utf-8");
  return { bindingPath, binding };
}
function loadHandoffJson(handoffAbsPath) {
  if (!existsSync(handoffAbsPath)) return null;
  try {
    const raw = readFileSync(handoffAbsPath, "utf-8");
    const parsed = JSON.parse(raw);
    const handoff = parsed.handoff ?? parsed;
    if (handoff?.apiVersion !== INCEPTION_HANDOFF_API) return null;
    return handoff;
  } catch {
    return null;
  }
}
function bindHandoffToSpec(repoRoot, specDirectory, handoffPath) {
  const handoffAbs = resolve(repoRoot, handoffPath);
  const handoff = loadHandoffJson(handoffAbs);
  if (!handoff) {
    return { ok: false, error: `Cannot read inception handoff at ${handoffPath}` };
  }
  if (!handoff.planApproved) {
    return { ok: false, error: "Handoff planApproved is false; approve the inception plan before binding." };
  }
  const { binding } = writeSpecBinding(repoRoot, specDirectory, handoffPath, handoff);
  const updated = {
    ...handoff,
    handoffScope: "spec_directory_bound",
    boundSpecDirectory: binding.specDirectory,
    boundAt: binding.boundAt
  };
  writeFileSync(handoffAbs, `${JSON.stringify({ ok: true, handoff: updated }, null, 2)}
`, "utf-8");
  return { ok: true, binding, handoff: updated };
}

// scripts/spec-inception-bind.ts
function main() {
  const handoffIdx = process.argv.indexOf("--handoff");
  const specIdx = process.argv.indexOf("--spec-dir");
  const repoIdx = process.argv.indexOf("--repo-root");
  if (handoffIdx < 0 || specIdx < 0) {
    console.error(
      "Usage: spec-inception-bind --handoff <handoff.json> --spec-dir <specs/feature-dir> [--repo-root <repo>]"
    );
    process.exit(2);
  }
  const repoRoot = repoIdx >= 0 ? process.argv[repoIdx + 1] : process.cwd();
  const handoffPath = process.argv[handoffIdx + 1];
  const specDirectory = process.argv[specIdx + 1];
  const result = bindHandoffToSpec(repoRoot, specDirectory, handoffPath);
  if (!result.ok) {
    console.error(JSON.stringify({ ok: false, error: result.error }, null, 2));
    process.exit(1);
  }
  console.log(
    JSON.stringify(
      {
        ok: true,
        specDirectory: result.binding.specDirectory,
        bindingPath: result.binding.specDirectory + "/.zoto/spec-system/inception.spec-binding.json",
        templateId: result.binding.templateId,
        executionEnabled: result.binding.executionEnabled
      },
      null,
      2
    )
  );
}
main();
