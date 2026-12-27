import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join, relative, resolve } from "node:path";
import type { InceptionHandoffRecord } from "./inception-handoff.js";
import { INCEPTION_HANDOFF_API } from "./inception-handoff.js";

export const INCEPTION_SPEC_BINDING_API = "spec-inception-spec-binding/v1";

/** Written inside each engineering spec directory; execution reads only this file. */
export const INCEPTION_SPEC_BINDING_BASENAME = "inception.spec-binding.json";

export interface InceptionSpecBinding {
  apiVersion: typeof INCEPTION_SPEC_BINDING_API;
  templateId: string;
  handoffApiVersion: typeof INCEPTION_HANDOFF_API;
  /** Repo-relative path to the workspace handoff JSON at bind time. */
  handoffPath: string;
  /** Repo-relative specs directory folder for this spec (POSIX-style). */
  specDirectory: string;
  boundAt: string;
  planApproved: boolean;
  executionEnabled: boolean;
  briefArtifact: string;
  planArtifact: string;
  tier: InceptionHandoffRecord["tier"];
  createGuidance: InceptionHandoffRecord["createGuidance"];
  executeGuidance: InceptionHandoffRecord["executeGuidance"];
  capturedSummary: InceptionHandoffRecord["capturedSummary"];
}

export function specBindingRelativePath(specDirectory: string): string {
  const normalized = specDirectory.replace(/\\/g, "/").replace(/\/$/, "");
  return `${normalized}/.zoto/spec-system/${INCEPTION_SPEC_BINDING_BASENAME}`;
}

export function specBindingAbsolutePath(repoRoot: string, specDirectory: string): string {
  return join(repoRoot, ...specBindingRelativePath(specDirectory).split("/"));
}

function normalizeRepoRel(repoRoot: string, absOrRel: string): string {
  const abs = resolve(repoRoot, absOrRel);
  return relative(repoRoot, abs).replace(/\\/g, "/");
}

export function buildSpecBinding(
  repoRoot: string,
  specDirectory: string,
  handoffPath: string,
  handoff: InceptionHandoffRecord,
): InceptionSpecBinding {
  return {
    apiVersion: INCEPTION_SPEC_BINDING_API,
    templateId: handoff.templateId,
    handoffApiVersion: INCEPTION_HANDOFF_API,
    handoffPath: normalizeRepoRel(repoRoot, handoffPath),
    specDirectory: normalizeRepoRel(repoRoot, specDirectory),
    boundAt: new Date().toISOString(),
    planApproved: handoff.planApproved,
    executionEnabled: handoff.executionEnabled,
    briefArtifact: handoff.briefArtifact,
    planArtifact: handoff.planArtifact,
    tier: handoff.tier,
    createGuidance: handoff.createGuidance,
    executeGuidance: handoff.executeGuidance,
    capturedSummary: handoff.capturedSummary,
  };
}

export function writeSpecBinding(
  repoRoot: string,
  specDirectory: string,
  handoffPath: string,
  handoff: InceptionHandoffRecord,
): { bindingPath: string; binding: InceptionSpecBinding } {
  const binding = buildSpecBinding(repoRoot, specDirectory, handoffPath, handoff);
  const bindingPath = specBindingAbsolutePath(repoRoot, specDirectory);
  mkdirSync(dirname(bindingPath), { recursive: true });
  writeFileSync(bindingPath, `${JSON.stringify(binding, null, 2)}\n`, "utf-8");
  return { bindingPath, binding };
}

export function readSpecBinding(
  repoRoot: string,
  specDirectory: string,
): InceptionSpecBinding | null {
  const path = specBindingAbsolutePath(repoRoot, specDirectory);
  if (!existsSync(path)) return null;
  try {
    const raw = readFileSync(path, "utf-8");
    const data = JSON.parse(raw) as InceptionSpecBinding;
    if (data?.apiVersion !== INCEPTION_SPEC_BINDING_API) return null;
    return data;
  } catch {
    return null;
  }
}

export function loadHandoffJson(handoffAbsPath: string): InceptionHandoffRecord | null {
  if (!existsSync(handoffAbsPath)) return null;
  try {
    const raw = readFileSync(handoffAbsPath, "utf-8");
    const parsed = JSON.parse(raw) as { handoff?: InceptionHandoffRecord };
    const handoff = parsed.handoff ?? (parsed as unknown as InceptionHandoffRecord);
    if (handoff?.apiVersion !== INCEPTION_HANDOFF_API) return null;
    return handoff;
  } catch {
    return null;
  }
}

export function bindHandoffToSpec(
  repoRoot: string,
  specDirectory: string,
  handoffPath: string,
): { ok: true; binding: InceptionSpecBinding; handoff: InceptionHandoffRecord } | { ok: false; error: string } {
  const handoffAbs = resolve(repoRoot, handoffPath);
  const handoff = loadHandoffJson(handoffAbs);
  if (!handoff) {
    return { ok: false, error: `Cannot read inception handoff at ${handoffPath}` };
  }
  if (!handoff.planApproved) {
    return { ok: false, error: "Handoff planApproved is false; approve the inception plan before binding." };
  }
  const { binding } = writeSpecBinding(repoRoot, specDirectory, handoffPath, handoff);
  const updated: InceptionHandoffRecord = {
    ...handoff,
    handoffScope: "spec_directory_bound",
    boundSpecDirectory: binding.specDirectory,
    boundAt: binding.boundAt,
  };
  writeFileSync(handoffAbs, `${JSON.stringify({ ok: true, handoff: updated }, null, 2)}\n`, "utf-8");
  return { ok: true, binding, handoff: updated };
}