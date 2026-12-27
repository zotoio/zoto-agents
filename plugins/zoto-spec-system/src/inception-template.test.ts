import { describe, expect, it } from "vitest";
import { join } from "node:path";
import { loadInceptionTemplateFile, validateInceptionTemplate } from "./inception-template.js";

const fixtureDir = join(import.meta.dirname, "..", "templates", "inception");

describe("inception template validation", () => {
  it("accepts the shipped example template", () => {
    const result = loadInceptionTemplateFile(join(fixtureDir, "example-minimal.template.yml"));
    expect(result.ok).toBe(true);
    expect(result.template?.id).toBe("example-minimal");
  });

  it("rejects documents with the wrong apiVersion", () => {
    const result = validateInceptionTemplate({
      apiVersion: "v0",
      id: "x",
      displayName: "x",
      description: "x",
      minSpecSystemVersion: "0.9.0",
      complexity: {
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
          title: "S",
          questions: [{ id: "q1", prompt: "P?", mapsTo: "goal", askWhen: "missing" }],
        },
      ],
      plan: {
        handoffCommand: "/z-spec-create",
        briefArtifact: "a.md",
        planArtifact: "b.md",
      },
    });
    expect(result.ok).toBe(false);
    expect(result.issues.length).toBeGreaterThan(0);
  });
});