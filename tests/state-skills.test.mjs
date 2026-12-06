// Contract checks for lockstep-resume and lockstep-capture (issue #7): the
// skills exist, keep the rules their evals depend on, and are reachable from
// the entry skill and the SessionStart hook. Behaviour is covered by the state
// evals.
import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const PLUGIN = fileURLToPath(new URL("../plugins/lockstep", import.meta.url));
const RESUME = readFileSync(join(PLUGIN, "skills", "lockstep-resume", "SKILL.md"), "utf8");
const CAPTURE = readFileSync(join(PLUGIN, "skills", "lockstep-capture", "SKILL.md"), "utf8");
const ENTRY = readFileSync(join(PLUGIN, "skills", "lockstep", "SKILL.md"), "utf8");
const SESSION = readFileSync(join(PLUGIN, "hooks", "session-start.mjs"), "utf8");

test("resume reloads config, STATUS and git, and reconciles them", () => {
  for (const needle of [".lockstep/config.json", ".lockstep/STATUS.md", "Branch:", "git branch --show-current", "DECISIONS.md", "detached HEAD"]) {
    assert.ok(RESUME.includes(needle), needle);
  }
  assert.match(RESUME, /Write nothing/i);
  assert.match(RESUME, /conflict/i);
  assert.match(RESUME, /not checked \(hosted adapter not installed\)/);
  assert.match(RESUME, /Proposed next action:/);
  assert.match(RESUME, /pending approval/i);
  assert.match(RESUME, /exact next action/i);
  assert.match(RESUME, /fix loop/i);
  for (const field of ["Stage", "Status"]) assert.ok(RESUME.includes(field), field);
});

test("capture writes only state files and keeps the decision template", () => {
  assert.match(CAPTURE, /Writes only under `\.lockstep\/`/);
  assert.match(CAPTURE, /Never touch source files/);
  assert.match(CAPTURE, /templates\/decision\.md/);
  assert.match(CAPTURE, /D-<n>/);
  assert.match(CAPTURE, /YYYY-MM-DD/);
  for (const field of ["**Decision:**", "**Rejected alternatives:**", "**Why:**", "**Related:**"]) {
    assert.ok(CAPTURE.includes(field), field);
  }
  assert.match(CAPTURE, /highest existing `D-<n>` plus one/);
  assert.match(CAPTURE, /Append newest last/);
  assert.match(CAPTURE, /Preserve every existing entry/);
  assert.match(CAPTURE, /ask\s+for it and write nothing/i);
  assert.match(CAPTURE, /Open questions:/);
  assert.match(CAPTURE, /Preserve every other line/);
  assert.match(CAPTURE, /Before splitting discussion into issues/);
});

test("the entry skill routes an empty request to lockstep-resume", () => {
  const top = ENTRY.slice(0, 1200);
  assert.match(top, /`lockstep-resume`/);
  assert.match(top, /STATUS\.md/);
  assert.match(ENTRY, /lockstep-capture/);
});

test("SessionStart loads lockstep-resume on resume, compact, clear and fork", () => {
  assert.match(SESSION, /\["resume", "compact", "fork", "clear"\]/);
  assert.match(SESSION, /load the `lockstep-resume` skill/);
});

test("both skills exist and the state eval group has the five cases", () => {
  assert.ok(existsSync(join(PLUGIN, "skills", "lockstep-resume", "SKILL.md")));
  assert.ok(existsSync(join(PLUGIN, "skills", "lockstep-capture", "SKILL.md")));
  const dir = join(PLUGIN, "evals", "state");
  const cases = readdirSync(dir).filter((name) => existsSync(join(dir, name, "prompt.md"))).sort();
  assert.deepEqual(cases, ["automatic-capture", "capture-decision", "capture-open-question", "resume-conflict", "resume-review"]);
});
