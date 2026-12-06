#!/usr/bin/env node
// Runs the plugin's eval suite, then applies the Lockstep pass rule:
// deterministic graders (regex, tool_used, tool_order, file_exists) must pass
// in every run; judged graders (llm, baseline) in at least 2 of 3 runs.
//
// Usage: npm run eval -- [extra claude plugin eval flags, e.g. --tag intake --runs 1]
// Costs money: every run is a full Claude session. Not part of `npm test`.
// Each run writes a new timestamped JSON file, so the gate never reads stale results.
import { spawnSync } from "node:child_process";
import { mkdirSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

const ROOT = fileURLToPath(new URL("..", import.meta.url));
const RESULTS = `${ROOT}plugins/lockstep/evals/results`;

export const DETERMINISTIC = new Set(["regex", "tool_used", "tool_order", "file_exists"]);

// Tools a run may use. Deliberately no bare Bash: the workspace is read-only
// under the eval sandbox, and a real tracker move is verified outside the eval.
export function evalGrants(allowShell = false) {
  const grants = [
    "Edit",
    "Write",
    "Bash(git status:*)",
    "Bash(git log:*)",
    "Bash(git diff:*)",
    "Bash(git remote -v:*)",
    "Bash(git branch --show-current:*)",
    "Bash(git rev-parse:*)",
  ];
  if (allowShell) grants.push("Bash");
  return grants;
}

// Returns a list of failures: { case, grader, type, passed, runs }.
export function gate(result) {
  const failures = [];
  if (!result.cases?.length) failures.push({ case: "(suite)", grader: "(no cases)", type: "error", passed: 0, runs: 0 });
  for (const c of result.cases ?? []) {
    const runs = c.arms?.with ?? [];
    for (const g of c.graders ?? []) {
      const passed = runs.filter((r) => r.graders?.find((x) => x.name === g.name)?.passed).length;
      const need = DETERMINISTIC.has(g.type) ? runs.length : Math.ceil((runs.length * 2) / 3);
      if (passed < need || runs.length === 0) failures.push({ case: c.name, grader: g.name, type: g.type, passed, runs: runs.length });
    }
    for (const r of runs) if (r.error) failures.push({ case: c.name, grader: "(run error)", type: "error", passed: 0, runs: runs.length, error: r.error });
  }
  return failures;
}

export const runCost = (r) => (r.costUsd ?? 0) + (r.judgeCostUsd ?? 0);

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const extra = process.argv.slice(2);
  const allowShell = extra.includes("--allow-shell");
  const flags = extra.filter((a) => a !== "--allow-shell");
  if (flags.some((a) => a === "--json" || a.startsWith("--json="))) {
    console.error("scripts/eval.mjs sets --json itself; do not pass it.");
    process.exit(2);
  }
  mkdirSync(RESULTS, { recursive: true });
  const out = `${RESULTS}/run-${new Date().toISOString().replace(/[:.]/g, "-")}.json`;
  const args = [
    "plugin", "eval", "plugins/lockstep",
    "--scaffold", "--ablation", "none", "--no-publish", "--trust-plugin",
    "--model", "sonnet", "--judge-model", "sonnet",
    "--allow-tools", ...evalGrants(allowShell),
    "--max-cost-usd", "5", "--threshold", "0",
    "--json", out,
    ...flags,
  ];
  const run = spawnSync("claude", args, { cwd: ROOT, stdio: "inherit" });
  if (run.status !== 0) {
    console.error(`claude plugin eval exited ${run.status}`);
    process.exit(run.status ?? 1);
  }
  const result = JSON.parse(readFileSync(out, "utf8"));
  const failures = gate(result);
  const total = (result.cases ?? []).flatMap((c) => c.arms?.with ?? []).reduce((s, r) => s + runCost(r), 0);
  console.log(`\nLockstep eval gate: ${result.cases?.length ?? 0} cases, cost $${total.toFixed(2)} (agent + judge), results ${out}`);
  for (const c of result.cases ?? []) {
    const cost = (c.arms?.with ?? []).reduce((s, r) => s + runCost(r), 0);
    console.log(`  ${c.name}: score ${Number(c.aggregates?.score ?? 0).toFixed(2)}, $${cost.toFixed(2)}`);
  }
  for (const f of failures) console.log(`  FAIL ${f.case} / ${f.grader} (${f.type}): passed ${f.passed} of ${f.runs}${f.error ? ` — ${f.error}` : ""}`);
  process.exit(failures.length ? 1 : 0);
}
