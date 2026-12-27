import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import YAML from "yaml";
import type { InceptionTemplate } from "./inception-template.js";
import { buildInterviewPlan, inferComplexityTier } from "./inception-interview.js";

const exampleTemplate = YAML.parse(
  readFileSync(
    join(import.meta.dirname, "..", "templates", "inception", "example-minimal.template.yml"),
    "utf-8",
  ),
) as InceptionTemplate;

describe("adaptive inception interviewing", () => {
  it("classifies a one-liner as simple", () => {
    const { tier } = inferComplexityTier("Ship a tiny CLI helper", exampleTemplate);
    expect(tier).toBe("simple");
  });

  it("bumps tier on monorepo signals", () => {
    const { tier, reasons } = inferComplexityTier(
      "Refactor our monorepo services and kubernetes deploy",
      exampleTemplate,
    );
    expect(tier).toBe("complex");
    expect(reasons).toContain("signal:multi_service");
  });

  it("asks fewer questions when the brief already covers goal", () => {
    const detailed =
      "We will build a payment retry worker that ships idempotent webhooks and refactors the billing monorepo.";
    const sparse = "something vague";
    const detailedPlan = buildInterviewPlan(detailed, exampleTemplate);
    const sparsePlan = buildInterviewPlan(sparse, exampleTemplate);
    expect(detailedPlan.questions.length).toBeLessThanOrEqual(sparsePlan.questions.length);
    expect(detailedPlan.coverage.find((c) => c.fieldId === "goal")?.covered).toBe(true);
  });
});