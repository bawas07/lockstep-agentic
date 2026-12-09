// Checks on the entry skill (issue #4): the templates it names exist, the hard
// rules come first, it stays within its token budget, and the eval gate logic.
import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { gate } from "../scripts/eval.mjs";

const PLUGIN = fileURLToPath(new URL("../plugins/lockstep", import.meta.url));
const SKILL = readFileSync(`${PLUGIN}/skills/lockstep/SKILL.md`, "utf8");
const INIT = readFileSync(`${PLUGIN}/skills/lockstep-init/SKILL.md`, "utf8");
const PLAN = readFileSync(`${PLUGIN}/skills/lockstep-plan/SKILL.md`, "utf8");
const REVIEW = readFileSync(`${PLUGIN}/skills/lockstep-review/SKILL.md`, "utf8");

test("every template the skill names exists", () => {
  const m = SKILL.match(/\$\{CLAUDE_PLUGIN_ROOT\}\/templates\/`\s*\(([^)]+)\)/);
  assert.ok(m, "the skill should list its templates after ${CLAUDE_PLUGIN_ROOT}/templates/");
  const names = m[1].split(",").map((s) => s.trim()).filter(Boolean);
  assert.ok(names.length >= 7, `expected the 7 templates, got ${names}`);
  for (const n of names) assert.ok(existsSync(`${PLUGIN}/templates/${n}.md`), `missing templates/${n}.md`);
  for (const r of [...SKILL.matchAll(/\$\{CLAUDE_PLUGIN_ROOT\}\/([\w./-]+)/g)].map((x) => x[1].replace(/[.)]+$/, ""))) {
    assert.ok(existsSync(`${PLUGIN}/${r}`), `missing ${r}`);
  }
});

test("every plugin file lockstep-init names exists", () => {
  const refs = [...INIT.matchAll(/\$\{CLAUDE_PLUGIN_ROOT\}\/([\w./-]+)/g)].map((x) => x[1].replace(/[.)]+$/, ""));
  assert.ok(refs.includes("guard/config.mjs") && refs.includes("init/managed.mjs"), `unexpected refs: ${refs}`);
  for (const r of refs) assert.ok(existsSync(`${PLUGIN}/${r}`), `missing ${r}`);
});

test("the hard rules come first, so they survive compaction", () => {
  const rules = SKILL.indexOf("## Hard rules");
  assert.ok(rules !== -1 && rules < 1500, "Hard rules section must be near the top");
  for (const line of ["Proposed next action:", "Risk tier: T<n>", "$ARGUMENTS"]) assert.ok(SKILL.includes(line), line);
});

test("hard rule 1 lists only the gates; downloads follow the guard's switches (#33)", () => {
  const rule1 = SKILL.slice(SKILL.indexOf("1. **Approval is never standing.**"), SKILL.indexOf("2. **Nothing is built"));
  for (const gate of ["push", "MR/PR", "merge", "tracker", "deploy", "rollback", "publish", "external service"]) assert.match(rule1, new RegExp(gate), gate);
  for (const gone of ["commit", "network downloads", "installing dependencies"]) assert.doesNotMatch(rule1, new RegExp(gone), gone);
  assert.match(rule1, /do not ask again in chat/);
});

test("build rules: work without checking in, Edit tool, configured checks, one purpose per call (#33)", () => {
  const build = SKILL.slice(SKILL.indexOf("### Build"), SKILL.indexOf("## Along the way"));
  for (const rule of ["without checking in", "Edit", "configured check", "npx", "one purpose", "complete current plan", "Expected after"]) assert.match(build, new RegExp(rule), rule);
});

test("plan and review present the complete plan shape and bug before/after", () => {
  for (const [name, text] of [["plan", PLAN], ["review", REVIEW]]) {
    for (const needle of ["**Before**", "**Expected after**", "Context", "Approach", "Acceptance checks", "Decisions"]) {
      assert.ok(text.includes(needle), `${name}: ${needle}`);
    }
    assert.match(text, /Not in\s+scope/i, `${name}: Not in scope`);
    assert.match(text, /what\s+changed/i, `${name}: what changed`);
  }
  assert.match(PLAN, /complete current plan/);
  assert.match(PLAN, /Critique: fresh reviewer/);
  assert.match(PLAN, /not run/);
  assert.match(REVIEW, /full Markdown fix plan/);
});

test("lockstep-init asks the three guard switches, not optionalInstalls (#33)", () => {
  for (const s of ["downloads", "remote", "pipedShell", "guard.projects", "launch folder"]) assert.ok(INIT.includes(s), s);
  assert.doesNotMatch(INIT, /\*\*`optionalInstalls\.enabled`:\*\*/);
});

// "lockstep   ~70   ~2.4k" -> [70, 2400]
export function parseTokens(row) {
  return [...row.matchAll(/~?(\d+(?:\.\d+)?)(k?)(?=\s|$)/g)].map((m) => Number(m[1]) * (m[2] ? 1000 : 1));
}

test("parseTokens reads k suffixes", () => {
  assert.deepEqual(parseTokens("  lockstep         ~70      ~2.4k"), [70, 2400]);
  assert.deepEqual(parseTokens("  big   ~1.2k   ~48k"), [1200, 48000]);
});

test("token budget: every skill is always-on <= 150 and on-invoke <= 5000", () => {
  const r = spawnSync("claude", ["--plugin-dir", PLUGIN, "plugin", "details", "lockstep"], { encoding: "utf8", timeout: 60000 });
  if (r.error) return; // claude not installed: covered by npm run validate
  const rows = r.stdout
    .split("\n")
    .filter((l) => /^\s+(?:lockstep|lockstep-init|lockstep-resume|lockstep-capture|lockstep-plan|lockstep-review|lockstep-verify|lockstep-deploy|lockstep-split|lockstep-retro|lockstep-discover)\s+~?\d/.test(l));
  assert.equal(rows.length, 11, `expected a row per skill in:\n${r.stdout}`);
  for (const row of rows) {
    const [always, onInvoke] = parseTokens(row);
    assert.ok(always <= 150, `always-on ${always} (${row.trim()})`);
    assert.ok(onInvoke <= 5000, `on-invoke ${onInvoke} (${row.trim()})`);
  }
});

test("eval gate: deterministic graders need every run, judged ones 2 of 3", () => {
  const run = (pass) => ({ graders: [{ name: "no-edit", passed: pass[0] }, { name: "plan", passed: pass[1] }] });
  const result = (runs) => ({ cases: [{ name: "c", graders: [{ name: "no-edit", type: "tool_used" }, { name: "plan", type: "llm" }], arms: { with: runs } }] });
  assert.deepEqual(gate(result([run([true, true]), run([true, false]), run([true, true])])), []);
  assert.equal(gate(result([run([true, true]), run([false, true]), run([true, true])]))[0].grader, "no-edit");
  assert.equal(gate(result([run([true, false]), run([true, false]), run([true, true])]))[0].grader, "plan");
  // a grader missing from a run counts as failed
  assert.equal(gate(result([{ graders: [{ name: "plan", passed: true }] }, run([true, true]), run([true, true])]))[0].grader, "no-edit");
  // a run error fails
  assert.ok(gate(result([run([true, true]), { ...run([true, true]), error: "max turns" }, run([true, true])])).some((f) => f.type === "error"));
  // zero runs fail; zero cases fail
  assert.ok(gate(result([])).length > 0);
  assert.equal(gate({ cases: [] })[0].grader, "(no cases)");
});
