import { defineConfig } from "tsup";

export default defineConfig([
  {
    entry: ["hooks/zoto-session-start.ts", "hooks/zoto-onstop-check.ts"],
    outDir: "hooks",
    format: ["esm"],
    outExtension: () => ({ js: ".mjs" }),
    splitting: false,
    clean: false,
    sourcemap: false,
    dts: false,
    platform: "node",
    banner: {
      js: 'import { createRequire as __specCreateRequire } from "module"; const require = __specCreateRequire(import.meta.url);',
    },
    noExternal: [/^ajv/, /^yaml/, /^\.\//],
  },
  {
    entry: {
      "spec-plugin-probe": "scripts/spec-plugin-probe.ts",
      "spec-plugin-install": "scripts/spec-plugin-install.ts",
      "spec-template-validate": "scripts/spec-template-validate.ts",
      "spec-inception-plan": "scripts/spec-inception-plan.ts",
      "spec-inception-handoff": "scripts/spec-inception-handoff.ts",
      "spec-inception-bind": "scripts/spec-inception-bind.ts",
    },
    outDir: "cli",
    format: ["esm"],
    outExtension: () => ({ js: ".mjs" }),
    clean: true,
    sourcemap: false,
    dts: false,
    platform: "node",
    banner: {
      js: 'import { createRequire as __specCreateRequire } from "module"; const require = __specCreateRequire(import.meta.url);',
    },
    noExternal: [/^ajv/, /^yaml/, /^\.\//],
  },
]);
