import { defineRegexPromptMask } from "../prompt-mask-interface.mjs";

/** Legacy flat layout: prompt-suites/output/out-<run>/<id>.response.jsonl */
export const PATTERN =
  /[/\\]prompt-suites[/\\]output[/\\]out-[^/\\]+[/\\]([^/\\]+)\.response\.jsonl$/;

export default defineRegexPromptMask({
  id: "legacy-response-jsonl",
  description: "Pre per-question-dir *.response.jsonl writes in a run directory",
  pattern: PATTERN,
  examples: {
    accept: [
      {
        path: "/repo/prompt-suites/output/out-mini-20260812-120000/C01-P01.response.jsonl",
        id: "C01-P01",
      },
    ],
    reject: [
      "/repo/README.md",
      "/repo/prompt-suites/output/out-mini-20260812-120000/C01-P01/prompt.txt",
      "/repo/prompt-suites/output/out-mini/C01-P01/scratch/hello.py",
    ],
  },
});
