// omp critic/reviewer agents and dual-runtime launch wording (#62).
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const PLUGIN = fileURLToPath(new URL("../plugins/lockstep", import.meta.url));
const read = (path) => readFileSync(join(PLUGIN, path), "utf8");
const critic = read("omp/agents/lockstep-critic.md");
const reviewer = read("omp/agents/lockstep-reviewer.md");
const plan = read("skills/lockstep-plan/SKILL.md");
const review = read("skills/lockstep-review/SKILL.md");

for (const [name, body] of [["lockstep-critic", critic], ["lockstep-reviewer", reviewer]]) {
  test(`${name}: omp frontmatter is read-only and blocking`, () => {
    assert.match(body, new RegExp(`^name: ${name}$`, "m"));
    assert.match(body, /^description: .+$/m);
    const toolsBlock = body.match(/^tools:\n((?:  - .+\n)+)/m)?.[1] ?? "";
    const tools = [...toolsBlock.matchAll(/^  - (.+)$/gm)].map((match) => match[1]);
    assert.deepEqual(tools, ["read", "grep", "glob", "find"]);
    assert.match(body, /^model:\n  - "@slow"$/m);
    assert.match(body, /^thinkingLevel: high$/m);
    assert.match(body, /^blocking: true$/m);
  });
}

test("plan skill names both launchers and never passes the Claude name to omp", () => {
  assert.match(plan, /subagent_type: "lockstep:lockstep-critic"/);
  assert.match(plan, /agent: "lockstep-critic"/);
  assert.match(plan, /solutionSpace: /);
  assert.match(plan, /blocking: true/);
  assert.doesNotMatch(plan, /agent: "lockstep:lockstep-critic"/);
});

test("review skill names both launchers and never passes the Claude name to omp", () => {
  assert.match(review, /subagent_type: "lockstep:lockstep-reviewer"/);
  assert.match(review, /agent: "lockstep-reviewer"/);
  assert.match(review, /solutionSpace: /);
  assert.match(review, /blocking: true/);
  assert.doesNotMatch(review, /agent: "lockstep:lockstep-reviewer"/);
});
