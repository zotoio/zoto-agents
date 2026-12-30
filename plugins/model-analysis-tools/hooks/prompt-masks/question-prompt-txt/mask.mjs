import { defineRegexPromptMask } from "../prompt-mask-interface.mjs";

/** Current layout: prompt-suites/output/out-<run>/<Cxx-Pyy>/prompt.txt */
export const PATTERN =
  /[/\\]prompt-suites[/\\]output[/\\]out-[^/\\]+[/\\]([A-Z][0-9]{2}-P[0-9]{2})[/\\]prompt\.txt$/;

export default defineRegexPromptMask({
  id: "question-prompt-txt",
  description: "Per-id prompt.txt under a prompt-suites output run directory",
  pattern: PATTERN,
  examples: {
    accept: [
      {
        path: "/repo/prompt-suites/output/out-mini-20260812-120000/C01-P01/prompt.txt",
        id: "C01-P01",
      },
      {
        path: "C:\\w\\prompt-suites\\output\\out-x\\C09-P10\\prompt.txt",
        id: "C09-P10",
      },
    ],
    reject: [
      "/repo/README.md",
      "/repo/prompt-suites/output/out-mini/C01-P01/scratch/hello.py",
      "/repo/prompt-suites/suites/mini.json",
      "/repo/prompt-suites/output/out-mini-20260812-120000/C01-P01.response.jsonl",
    ],
  },
});
