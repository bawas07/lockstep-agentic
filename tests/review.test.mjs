// Contract checks for lockstep-review and the reviewer agent (issue #9): the
// reviewer is read-only and discovered from the default folder, the skill keeps
// the artifacts-only brief/diff/report flow, and the eval group exists.
import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const PLUGIN = fileURLToPath(new URL("../plugins/lockstep", import.meta.url));
const AGENT = readFileSync(join(PLUGIN, "agents", "lockstep-reviewer.md"), "utf8");
const SKILL = readFileSync(join(PLUGIN, "skills", "lockstep-review", "SKILL.md"), "utf8");
const PLAYBOOK = readFileSync(join(PLUGIN, "skills", "lockstep", "SKILL.md"), "utf8");
const PLUGIN_JSON = JSON.parse(readFileSync(join(PLUGIN, ".claude-plugin", "plugin.json"), "utf8"));
const PACKAGE = JSON.parse(readFileSync(new URL("../package.json", import.meta.url), "utf8"));

test("the reviewer is read-only and comes from the default agents folder", () => {
  assert.match(AGENT, /^name: lockstep-reviewer$/m);
  assert.match(AGENT, /^tools: Read, Glob, Grep$/m);
  assert.equal(Object.hasOwn(PLUGIN_JSON, "agents"), false);
  assert.match(PACKAGE.scripts.validate, /Agents/);
  assert.match(PACKAGE.scripts.validate, /lockstep-critic/);
  assert.match(PACKAGE.scripts.validate, /lockstep-reviewer/);
});

test("the reviewer returns must-fix/should-fix findings with file:line", () => {
  assert.match(AGENT, /## Findings/);
  assert.match(AGENT, /must-fix/);
  assert.match(AGENT, /should-fix/);
  assert.match(AGENT, /file:line/);
  assert.match(AGENT, /artifact\s+paths/i);
  assert.match(AGENT, /Read-only: never edit/i);
});

test("the review skill writes brief, diff and report under .lockstep/reviews", () => {
  assert.match(SKILL, /\.lockstep\/reviews\/<issue>\//);
  assert.match(SKILL, /review-<n>-diff\.patch/);
  assert.match(SKILL, /review-<n>-brief\.md/);
  assert.match(SKILL, /review-<n>\.md/);
  assert.match(SKILL, /templates\/review-report\.md/);
  assert.match(SKILL, /Never copy\s+conversation/i);
  assert.match(SKILL, /Only state files under/i);
});

test("the review skill launches a fresh read-only reviewer with artifacts only", () => {
  assert.match(SKILL, /subagent_type: "lockstep:lockstep-reviewer"/);
  assert.match(SKILL, /brief, diff and file paths only/);
  assert.match(SKILL, /Fresh subagent/);
  assert.match(SKILL, /T3: two fresh reviewers/);
  assert.match(SKILL, /effort: model default \(not settable\)/);
  assert.match(SKILL, /limits\.max_fix_loops/);
  assert.match(SKILL, /Proposed next action:/);
});

test("the entry skill names lockstep-review", () => {
  assert.match(PLAYBOOK, /lockstep-review/);
});

test("the review eval group has the seeded-bug case", () => {
  const dir = join(PLUGIN, "evals", "review");
  const cases = readdirSync(dir).filter((name) => existsSync(join(dir, name, "prompt.md"))).sort();
  assert.deepEqual(cases, ["review-seeded-bug"]);
});
