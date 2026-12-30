import assert from "node:assert/strict";
import { describe, it } from "node:test";
import mask from "./mask.mjs";

describe("question-prompt-txt (pack)", () => {
  it("extracts ids from mixed separators", () => {
    assert.equal(
      mask.extractPromptId("C:/w/prompt-suites/output/out-x/C09-P10/prompt.txt"),
      "C09-P10",
    );
    assert.equal(mask.match("/repo/prompt-suites/output/out-x/C01-P01/prompt.md"), false);
  });
});
