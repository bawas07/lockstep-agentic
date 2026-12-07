// Contract checks for lockstep-discover (issue #28): the interview rounds, the
// init encouragement, the summary and the split handoff, plus the eval group.
import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const PLUGIN = fileURLToPath(new URL("../plugins/lockstep", import.meta.url));
const SKILL = readFileSync(join(PLUGIN, "skills", "lockstep-discover", "SKILL.md"), "utf8");
const SPLIT = readFileSync(join(PLUGIN, "skills", "lockstep-split", "SKILL.md"), "utf8");
const ENTRY = readFileSync(join(PLUGIN, "skills", "lockstep", "SKILL.md"), "utf8");
const DESIGN = readFileSync(new URL("../DESIGN.md", import.meta.url), "utf8");

test("discover asks 1-3 questions per round and inspects between rounds", () => {
  assert.match(SKILL, /One to three questions per round/);
  assert.match(SKILL, /Inspect the repository between rounds/);
  assert.match(SKILL, /No issue drafts and no tracker writes/);
});

test("discover encourages init without blocking the interview", () => {
  assert.match(SKILL, /not initialised with Lockstep/);
  assert.match(SKILL, /lockstep-init/);
  assert.match(SKILL, /Do not block the interview on init/i);
  assert.match(SKILL, /gate before saving the summary/i);
});

test("the summary is correctable and saved after confirmation", () => {
  for (const section of ["Goal", "Components / users", "Constraints", "Non-goals", "Risks", "Open questions", "Unknowns"]) {
    assert.ok(SKILL.includes(section), section);
  }
  assert.match(SKILL, /\.lockstep\/DISCOVERY\.md/);
  assert.match(SKILL, /confirmed/i);
  assert.match(SKILL, /hand off to `lockstep-split`/i);
});

test("split accepts the discovery path and the entry skill routes discovery", () => {
  assert.match(SPLIT, /DISCOVERY\.md/);
  assert.match(ENTRY, /lockstep-discover/);
  assert.match(DESIGN, /lockstep-discover/);
});

test("the discovery eval group has the three cases", () => {
  const dir = join(PLUGIN, "evals", "discover");
  const cases = readdirSync(dir).filter((name) => existsSync(join(dir, name, "prompt.md"))).sort();
  assert.deepEqual(cases, ["corrected-summary", "first-round", "split-handoff"]);
});
