// Contract checks for lockstep-plan and the plan critic (issue #8): the agent
// is read-only and discovered from the default folder, the skill keeps the
// required sections and artifacts-only critique, and the eval group exists.
import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const PLUGIN = fileURLToPath(new URL("../plugins/lockstep", import.meta.url));
const AGENT = readFileSync(join(PLUGIN, "agents", "lockstep-critic.md"), "utf8");
const SKILL = readFileSync(join(PLUGIN, "skills", "lockstep-plan", "SKILL.md"), "utf8");
const ENTRY = readFileSync(join(PLUGIN, "skills", "lockstep", "SKILL.md"), "utf8");
const PLUGIN_JSON = JSON.parse(readFileSync(join(PLUGIN, ".claude-plugin", "plugin.json"), "utf8"));
const TEMPLATE = readFileSync(join(PLUGIN, "templates", "plan.md"), "utf8");
const HEADINGS_GRADER = readFileSync(join(PLUGIN, "evals", "plan", "plan-sections", "graders", "headings.md"), "utf8");

test("the critic is read-only and discovered from the default agents folder", () => {
  assert.match(AGENT, /^name: lockstep-critic$/m);
  assert.match(AGENT, /^tools: Read, Glob, Grep$/m);
  assert.equal(/\b(Write|Edit|Bash|MultiEdit|NotebookEdit)\b/.test(AGENT.split("---")[1]), false);
  assert.equal(Object.hasOwn(PLUGIN_JSON, "agents"), false, "do not list agents in plugin.json");
});

test("the critic gets artifacts only and returns must-fix / should-fix", () => {
  assert.match(AGENT, /artifact paths/i);
  assert.match(AGENT, /artifact paths[\s\S]*conversation/i);
  assert.match(AGENT, /## Must fix/);
  assert.match(AGENT, /## Should fix/);
  assert.match(AGENT, /never edit a file/i);
  assert.match(AGENT, /T1.*shorter/i);
});

test("the plan skill writes only the draft plan and covers every section", () => {
  for (const heading of ["Context", "Bug before/after", "Approach", "Critical files", "Scope", "Acceptance checks", "Verification", "Risks and rollback", "Decisions for you", "Stopping point"]) {
    assert.ok(SKILL.includes(heading), heading);
  }
  assert.match(SKILL, /\.lockstep\/plans\/<issue>-<slug>\.md/);
  assert.match(SKILL, /templates\/plan\.md/);
  assert.match(SKILL, /No source file is written/i);
  assert.match(SKILL, /complete current plan/i);
  assert.match(SKILL, /Critique: fresh reviewer/);
  assert.match(SKILL, /not run/);
  assert.match(SKILL, /T1 may be short/i);
});

test("the plan skill launches a fresh critic with artifact paths and never skips", () => {
  assert.match(SKILL, /subagent_type: "lockstep:lockstep-critic"/);
  assert.match(SKILL, /only artifact paths/i);
  assert.match(SKILL, /No\s+conversation/i);
  assert.match(SKILL, /do not\s+skip to approval/i);
  assert.match(SKILL, /Proposed next action:/);
  assert.match(SKILL, /The literal label must\s+appear nowhere else/);
  assert.match(SKILL, /the next-action line/);
  assert.match(SKILL, /no model from `review\.rank` qualifies/);
  assert.match(SKILL, /scope, approach, dependency or API change/i);
});

test("the entry skill routes plan work and refuses a skipped critique", () => {
  assert.match(ENTRY, /Use the `lockstep-plan` skill/);
  assert.match(ENTRY, /do not present the plan for approval with the critique skipped/);
});

test("the critic and the plan eval follow the template's section list", () => {
  const headings = [...TEMPLATE.matchAll(/^## (.+)$/gm)].map((m) => m[1]);
  for (const heading of headings) {
    assert.ok(AGENT.includes(heading), `critic is missing "${heading}"`);
    assert.ok(HEADINGS_GRADER.includes(`^## ${heading}$`), `plan grader is missing "${heading}"`);
  }
});

test("the plan eval group has the two cases", () => {
  const dir = join(PLUGIN, "evals", "plan");
  const cases = readdirSync(dir).filter((name) => existsSync(join(dir, name, "prompt.md"))).sort();
  assert.deepEqual(cases, ["plan-critic", "plan-sections"]);
});
