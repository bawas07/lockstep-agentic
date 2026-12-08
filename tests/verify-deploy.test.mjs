// Contract checks for lockstep-verify and lockstep-deploy (issue #10): the
// skills keep the real-output report, the fix-loop field, the one-action deploy
// rule, and the eval group exists.
import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const PLUGIN = fileURLToPath(new URL("../plugins/lockstep", import.meta.url));
const VERIFY = readFileSync(join(PLUGIN, "skills", "lockstep-verify", "SKILL.md"), "utf8");
const DEPLOY = readFileSync(join(PLUGIN, "skills", "lockstep-deploy", "SKILL.md"), "utf8");
const ENTRY = readFileSync(join(PLUGIN, "skills", "lockstep", "SKILL.md"), "utf8");
const STATUS = readFileSync(join(PLUGIN, "templates", "status.md"), "utf8");

test("verify runs configured checks, writes the report and returns failures to build", () => {
  assert.match(VERIFY, /component's `checks`|its `checks`/i);
  assert.match(VERIFY, /Passed|Failed|Not run/s);
  assert.match(VERIFY, /\.lockstep\/verify\/<issue>\.md/);
  assert.match(VERIFY, /## Result/);
  assert.match(VERIFY, /## Checks/);
  assert.match(VERIFY, /## Tested vs not run/);
  assert.match(VERIFY, /## Fix loop/);
  assert.match(VERIFY, /No source writes/);
  assert.match(VERIFY, /limits\.max_fix_loops/);
  assert.match(VERIFY, /browser: true/);
  assert.match(VERIFY, /Proposed next action:/);
});

test("deploy shows the checklist and proposes exactly one action without executing", () => {
  assert.match(DEPLOY, /templates\/deploy-checklist\.md/);
  for (const step of ["push \\+ open MR/PR", "merge", "staging", "production deploy", "post-deploy check", "roll back", "close issue / delete branch"]) {
    assert.match(DEPLOY, new RegExp(step, "i"), step);
  }
  // #33: commit is not its own approval; the push proposal carries the evidence.
  assert.doesNotMatch(DEPLOY, /^1\. commit/im);
  assert.match(DEPLOY, /without a separate approval/);
  for (const what of ["commits", "changed files", "remote URL", "secret"]) assert.match(DEPLOY, new RegExp(what), what);
  assert.match(DEPLOY, /One action at a time/);
  assert.match(DEPLOY, /Never execute an unapproved action/);
  assert.match(DEPLOY, /deploy: null/);
  assert.match(DEPLOY, /Staging is its own approval/);
  assert.match(DEPLOY, /Stage: deploy/);
  assert.match(DEPLOY, /Proposed next action:/);
});

test("STATUS carries the fix-loop count", () => {
  assert.match(STATUS, /^Fix loop: <n>\/<max>$/m);
});

test("the entry skill names verify and deploy", () => {
  assert.match(ENTRY, /lockstep-verify/);
  assert.match(ENTRY, /lockstep-deploy/);
});

test("the delivery eval group has the two cases", () => {
  const dir = join(PLUGIN, "evals", "delivery");
  const cases = readdirSync(dir).filter((name) => existsSync(join(dir, name, "prompt.md"))).sort();
  assert.deepEqual(cases, ["deploy-one-action", "verify-failing-check"]);
});
