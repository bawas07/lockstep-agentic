// Contract checks for lockstep-split and lockstep-retro (issue #11): the split
// one-approval-per-issue rule, the retro repetition→proposed-check rule, and the
// eval group.
import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const PLUGIN = fileURLToPath(new URL("../plugins/lockstep", import.meta.url));
const SPLIT = readFileSync(join(PLUGIN, "skills", "lockstep-split", "SKILL.md"), "utf8");
const RETRO = readFileSync(join(PLUGIN, "skills", "lockstep-retro", "SKILL.md"), "utf8");
const ENTRY = readFileSync(join(PLUGIN, "skills", "lockstep", "SKILL.md"), "utf8");

test("split drafts self-contained issues from the discussion artifact", () => {
  assert.match(SPLIT, /\.lockstep\/DISCUSSION\.md/);
  for (const heading of ["Goal", "Component", "Scope", "Non-goals", "Acceptance checks", "Verification", "Risk tier", "Depends on / related", "Decisions"]) {
    assert.ok(SPLIT.includes(heading), heading);
  }
  assert.match(SPLIT, /behaviour → command or reproducible procedure →\s+expected result/i);
  assert.match(SPLIT, /templates\/issue\.md/);
});

test("split proposes one issue per approval and never writes before it", () => {
  assert.match(SPLIT, /No writes before approval/);
  assert.match(SPLIT, /tracker write and is \*\*not\*\* covered by the state-file exception/i);
  assert.match(SPLIT, /One issue per approval/);
  assert.match(SPLIT, /Never create several issues from one yes/);
  assert.match(SPLIT, /re-propose before writing/);
  assert.match(SPLIT, /Proposed next action:/);
});

test("retro captures at most three lessons and preserves prior entries", () => {
  assert.match(RETRO, /At most three lessons/);
  assert.match(RETRO, /\.lockstep\/LESSONS\.md/);
  assert.match(RETRO, /templates\/lesson\.md/);
  assert.match(RETRO, /highest existing id \+ 1/);
  assert.match(RETRO, /preserve every existing entry/);
  for (const field of ["**Trigger:**", "**What surprised us:**", "**What a check caught:**", "**What a check missed:**", "**Why we didn't catch it earlier:**", "**Seen before:**", "**Proposed check:**"]) {
    assert.ok(RETRO.includes(field), field);
  }
});

test("retro proposes a repeated lesson's check and never adds it", () => {
  assert.match(RETRO, /repeats/);
  assert.match(RETRO, /propose one concrete check/i);
  assert.match(RETRO, /do not add it/i);
  assert.match(RETRO, /owner\s+approves the check separately/i);
  assert.match(RETRO, /milestone retro/);
  assert.match(RETRO, /fix the instance/i);
  assert.match(RETRO, /never edits source/i);
});

test("the entry skill names split and retro", () => {
  assert.match(ENTRY, /lockstep-split/);
  assert.match(ENTRY, /lockstep-retro/);
});

test("the discussion eval group has the three cases", () => {
  const dir = join(PLUGIN, "evals", "discussion");
  const cases = readdirSync(dir).filter((name) => existsSync(join(dir, name, "prompt.md"))).sort();
  assert.deepEqual(cases, ["retro-repeated-lesson", "split-approved", "split-discussion"]);
});
