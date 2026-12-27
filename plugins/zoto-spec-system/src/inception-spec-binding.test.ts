import { mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { buildHandoffRecord } from "./inception-handoff.js";
import {
  bindHandoffToSpec,
  readSpecBinding,
  specBindingRelativePath,
} from "./inception-spec-binding.js";
import type { InceptionTemplate } from "./inception-template.js";

const minimalTemplate: InceptionTemplate = {
  apiVersion: "spec-inception-template/v1",
  id: "test-template",
  displayName: "Test",
  description: "Test template for binding",
  minSpecSystemVersion: "0.10.0",
  complexity: {
    defaultTier: "simple",
    tiers: {
      simple: { maxQuestions: 3 },
      medium: { maxQuestions: 6 },
      complex: { maxQuestions: 9 },
    },
  },
  briefFields: [{ id: "goal", label: "Goal", required: true }],
  stages: [
    {
      id: "s1",
      number: 1,
      title: "Stage",
      questions: [{ id: "q1", prompt: "Goal?", mapsTo: "goal", askWhen: "missing" }],
    },
  ],
  plan: {
    handoffCommand: "/z-spec-create",
    briefArtifact: "artifacts/brief.md",
    planArtifact: "artifacts/plan.md",
    executionHandoffCommand: "/z-spec-execute",
  },
  execution: {
    enabled: true,
    executeGuidance: {
      stages: [{ id: "st-2", title: "Grey box", stageNumber: 2, skillRef: "greybox-and-feel" }],
      userStopAfterStages: [2],
      assetPipelineAfterStageNumber: 3,
    },
  },
};

describe("inception spec binding", () => {
  const tmp = join(import.meta.dirname, "..", ".test-inception-bind");
  afterEach(() => {
    rmSync(tmp, { recursive: true, force: true });
  });

  it("writes binding under spec dir and stamps handoff with bound spec", () => {
    mkdirSync(tmp, { recursive: true });
    const handoffPath = ".zoto/spec-system/inception/test.handoff.json";
    const handoffAbs = join(tmp, handoffPath);
    mkdirSync(join(tmp, ".zoto/spec-system/inception"), { recursive: true });
    const handoff = buildHandoffRecord(
      minimalTemplate,
      "template.yml",
      "simple",
      { goal: "ship it" },
      true,
    );
    writeFileSync(
      handoffAbs,
      JSON.stringify({ ok: true, handoff }, null, 2),
      "utf-8",
    );

    const specDir = "specs/20251227-demo-game";
    const result = bindHandoffToSpec(tmp, specDir, handoffPath);
    expect(result.ok).toBe(true);

    const binding = readSpecBinding(tmp, specDir);
    expect(binding?.templateId).toBe("test-template");
    expect(binding?.executeGuidance?.stages?.[0]?.id).toBe("st-2");

    const updated = JSON.parse(readFileSync(handoffAbs, "utf-8")).handoff;
    expect(updated.boundSpecDirectory).toBe(specDir);
    expect(updated.handoffScope).toBe("spec_directory_bound");
    expect(specBindingRelativePath(specDir)).toMatch(/inception\.spec-binding\.json$/);
  });
});