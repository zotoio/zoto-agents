#!/usr/bin/env node
import { existsSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const pluginDir = dirname(dirname(fileURLToPath(import.meta.url)));
const skillsDir = join(pluginDir, "skills");
const commandsDir = join(pluginDir, "commands");

function skillNames() {
  return readdirSync(skillsDir, { withFileTypes: true })
    .filter((d) => d.isDirectory() && existsSync(join(skillsDir, d.name, "SKILL.md")))
    .map((d) => d.name)
    .sort();
}

function commandMd(name, description) {
  const z = `z-${name}`;
  const desc = (description || `Run the ${name} skill.`).replace(/"/g, '\\"').slice(0, 200);
  return `---
name: ${z}
description: "${desc}"
---

# ${z}

Shortcut for the \`${name}\` skill in this plugin.

## Usage

\`\`\`
/${z}
/${z} <request>
\`\`\`

## Instructions

Load and follow the \`${name}\` skill (\`skills/${name}/SKILL.md\` in this plugin). Treat any text after the command as the user's request to that skill; with no text, start the skill from its first step. Follow the skill's steps and safety rules as written, and do not add behaviour the skill does not describe.

## Related

- Skill: \`${name}\`
`;
}

function commandEval(name) {
  return {
    target_id: `command:z-${name}`,
    cases: [
      {
        id: 1,
        prompt: `/z-${name}`,
        assertions: [
          `The assistant follows the \`${name}\` skill's instructions for the request`,
          "The assistant does not invent steps the skill does not describe",
        ],
        expected_output: `The command hands the request to the \`${name}\` skill, which runs as if invoked directly.`,
      },
      {
        id: 2,
        prompt: `/z-${name} with a concrete follow-up request`,
        assertions: [
          `The assistant passes the text after \`/z-${name}\` to the \`${name}\` skill as the user's request`,
          "The assistant does not perform actions the skill does not describe",
        ],
        expected_output: `The arguments reach the skill unchanged and the skill's own workflow and safety rules apply.`,
      },
    ],
  };
}

function readSkillDescription(name) {
  const raw = readFileSync(join(skillsDir, name, "SKILL.md"), "utf8");
  const m = raw.match(/^---\n[\s\S]*?\ndescription:\s*["']?([^"'\n]+)/);
  return m?.[1]?.trim();
}

const apply = process.argv.includes("--apply");
if (!apply) {
  const missing = skillNames().filter((name) => {
    return (
      !existsSync(join(commandsDir, `z-${name}.md`)) ||
      !existsSync(join(commandsDir, "evals", `z-${name}.json`))
    );
  });
  if (missing.length) {
    console.error(`ensure-skill-wrappers: missing z-* wrappers for: ${missing.join(", ")}`);
    process.exit(2);
  }
  console.log("ensure-skill-wrappers: OK");
  process.exit(0);
}

const created = [];
for (const name of skillNames()) {
  const zmd = join(commandsDir, `z-${name}.md`);
  const zeval = join(commandsDir, "evals", `z-${name}.json`);
  if (!existsSync(zmd)) {
    writeFileSync(zmd, commandMd(name, readSkillDescription(name)));
    created.push(`z-${name}.md`);
  }
  if (!existsSync(zeval)) {
    writeFileSync(zeval, `${JSON.stringify(commandEval(name), null, 2)}\n`);
    created.push(`z-${name}.json`);
  }
}
console.log(created.length ? `ensure-skill-wrappers: created ${created.join(", ")}` : "ensure-skill-wrappers: OK");