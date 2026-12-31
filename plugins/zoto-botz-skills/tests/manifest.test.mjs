import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";

const root = join(import.meta.dirname, "..");
const json = p => JSON.parse(readFileSync(join(root, p), "utf8"));

test("mcp.json points at the hosted OAuth endpoint with no static credentials", () => {
  for (const file of ["mcp.json", ".mcp.json"]) {
    const servers = json(file).mcpServers;
    assert.deepEqual(Object.keys(servers), ["botz"]);
    assert.equal(servers.botz.url, "https://mcp.botz.ai/mcp");
    const raw = readFileSync(join(root, file), "utf8");
    assert.doesNotMatch(raw, /headers|Authorization|Bearer|\$\{env:/i);
  }
});

test("manifests agree on name and version", () => {
  const cursor = json(".cursor-plugin/plugin.json");
  assert.equal(cursor.version, "0.8.0");
  for (const p of [".claude-plugin/plugin.json", "plugin.json", "package.json"]) {
    assert.equal(json(p).version, cursor.version, p);
  }
  assert.equal(json(".claude-plugin/plugin.json").name, cursor.name);
  assert.equal(json("plugin.json").name, cursor.name);
  assert.equal(json("package.json").name, "@zoto-agents/zoto-botz-skills");
  assert.equal(cursor.mcp, "./mcp.json");
  assert.equal(cursor.skills, "./skills/");
  assert.equal(cursor.commands, "./commands/");
  assert.equal(cursor.hooks, "./hooks/hooks.json");
  assert.equal(cursor.agents, "./agents/");
  assert.ok(existsSync(join(root, cursor.hooks)), "Cursor hooks path exists");
  assert.ok(existsSync(join(root, cursor.agents)), "Cursor agents path exists");
});

test("optimisation-loop plugin surfaces exist on disk", () => {
  assert.ok(existsSync(join(root, "hooks/hooks.json")), "hooks/hooks.json exists");
  assert.ok(existsSync(join(root, "commands/z-botz-optimize.md")), "commands/z-botz-optimize.md exists");
  assert.ok(existsSync(join(root, "skills/botz-optimize-skills/SKILL.md")), "skills/botz-optimize-skills/SKILL.md exists");
  assert.ok(existsSync(join(root, "agents/skill-optimizer-agent.md")), "agents/skill-optimizer-agent.md exists");
});

test("chained-workflows reference documents full lifecycle, canary A/B testing, and 24h quotas", () => {
  const refPath = join(root, "skills/botz-mcp/references/chained-workflows.md");
  assert.ok(existsSync(refPath), "chained-workflows.md exists");
  const ref = readFileSync(refPath, "utf8");
  assert.match(ref, /search.*select.*use.*feedback/i);
  assert.match(ref, /skill_evolve/);
  assert.match(ref, /skill_fork/);
  assert.match(ref, /skill_request/);
  assert.match(ref, /@canary/);
  assert.match(ref, /@live/);
  assert.match(ref, /sampling\/createMessage/);
  assert.match(ref, /skill_promote/);
  assert.match(ref, /generation_quota_24h_exceeded/);

  const skill = readFileSync(join(root, "skills/botz-mcp/SKILL.md"), "utf8");
  assert.match(skill, /references\/chained-workflows\.md/);
  assert.match(skill, /version: 10/);
  assert.match(skill, /botz:\/\/\{org\}\/\{catalogue\}\/skill/);
});

test("plugin README documents local-only capture default", () => {
  const readme = readFileSync(join(root, "README.md"), "utf8");
  assert.match(readme, /Skill optimisation loop/);
  const sectionIdx = readme.search(/Skill optimisation loop/);
  assert.ok(sectionIdx >= 0, "optimisation-loop section is present");
  const section = readme.slice(sectionIdx);
  const captureIdx = section.search(/Default capture is local only/i);
  assert.ok(captureIdx >= 0, "optimisation-loop section states default local-only capture");
  const window = section.slice(Math.max(0, captureIdx - 40), captureIdx + 220);
  assert.match(window, /local/i);
  assert.match(window, /default/i);
  assert.match(window, /logs/i);
});
