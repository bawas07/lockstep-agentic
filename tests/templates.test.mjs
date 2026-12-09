// Checks that every template in plugins/lockstep/templates keeps the parts the
// design (DESIGN.md) relies on, and that no template is added or removed
// without updating SPEC below.
//
// Rules:
// - headings: each must appear as a whole heading line (#..###### <text>),
//   outside fenced code blocks.
// - lines: each prefix must start at least one line.
// - uniqueLines: each prefix must start exactly one line.
// - checklist: each phrase must appear on a "- [ ]" line.
// - contains: each phrase must appear somewhere outside code fences.

import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = fileURLToPath(new URL("..", import.meta.url));
const TEMPLATES = join(ROOT, "plugins", "lockstep", "templates");

export const SPEC = {
  "issue.md": {
    headings: [
      "Goal",
      "Component",
      "Scope",
      "Non-goals",
      "Acceptance checks",
      "Verification",
      "Risk tier",
      "Depends on / related",
      "Decisions",
    ],
  },
  "plan.md": {
    headings: [
      "Context",
      "Bug before/after",
      "Approach",
      "Critical files",
      "Scope",
      "Acceptance checks",
      "Verification",
      "Risks and rollback",
      "Decisions for you",
      "Stopping point",
    ],
  },
  "status.md": {
    uniqueLines: [
      "Active skill: lockstep",
      "Reload after context shift: required",
      "Branch:",
      "Active issue:",
      "Component:",
      "Stage: intake | plan | build | review | verify | deploy | retro",
      "Status: passed | failed | blocked | partial | not run",
      "Fix loop:",
      "Last evidence:",
      "Pending approval:",
      "Environment notes:",
      "Queue:",
      "Open questions:",
      "Exact next action:",
    ],
  },
  "decision.md": {
    headings: ["D-<n> — <YYYY-MM-DD> — <title>"],
    lines: ["**Decision:**", "**Rejected alternatives:**", "**Why:**", "**Related:**"],
  },
  "lesson.md": {
    headings: ["L-<n> — <YYYY-MM-DD> — <issue ref or milestone>"],
    lines: [
      "**Trigger:**",
      "**What surprised us:**",
      "**What a check caught:**",
      "**What a check missed:**",
      "**Why we didn't catch it earlier:**",
      "**Seen before:**",
      "**Proposed check:**",
    ],
    contains: ["At most three lessons"],
  },
  "review-report.md": {
    headings: ["Reviewed", "Verdict", "Scope check", "Findings", "Not run"],
    lines: [
      "- Issue:",
      "- Diff or commit range:",
      "- Risk tier:",
      "- Reviewer model and effort:",
      "- Lenses:",
      "- Scenario:",
      "- Suggested fix:",
      "- Verified against file:",
      "- Reproduced by:",
    ],
  },
  "deploy-checklist.md": {
    headings: ["Checklist", "Approval sequence"],
    checklist: [
      "working tree clean",
      "Review result",
      "Rollback plan",
      "expand → migrate → contract",
      "Staging or preview",
      "Post-deploy check",
    ],
    contains: [
      "Commits need no separate approval (#33)",
      "1. ✋ Push + open MR/PR",
      "commits, the changed files and the target remote URL",
      "2. ✋ Merge",
      "Only when a deploy target is configured or the owner asked to ship",
      "4. ✋ Production deploy",
      "5. Post-deploy check (read-only",
      "6. ✋ If broken: roll back",
      "7. ✋ Close issue / delete branch",
    ],
  },
};

export function stripFences(text) {
  const out = [];
  let inFence = false;
  for (const line of text.split(/\r?\n/)) {
    if (/^\s*(```|~~~)/.test(line)) {
      inFence = !inFence;
      continue;
    }
    if (!inFence) out.push(line);
  }
  return out;
}

export function checkTemplate(text, spec) {
  const lines = stripFences(text);
  const problems = [];
  const headings = new Set(
    lines.map((l) => l.match(/^#{1,6}\s+(.*?)\s*$/)).filter(Boolean).map((m) => m[1]),
  );
  for (const h of spec.headings ?? []) {
    if (!headings.has(h)) problems.push(`missing heading "${h}"`);
  }
  for (const p of spec.lines ?? []) {
    if (!lines.some((l) => l.startsWith(p))) problems.push(`missing line starting with "${p}"`);
  }
  for (const p of spec.uniqueLines ?? []) {
    const n = lines.filter((l) => l.startsWith(p)).length;
    if (n !== 1) problems.push(`line starting with "${p}" must appear exactly once (found ${n})`);
  }
  for (const p of spec.checklist ?? []) {
    if (!lines.some((l) => /^\s*- \[ \] /.test(l) && l.includes(p))) {
      problems.push(`missing checklist item containing "${p}"`);
    }
  }
  const body = lines.join("\n");
  for (const p of spec.contains ?? []) {
    if (!body.includes(p)) problems.push(`missing text "${p}"`);
  }
  return problems;
}

test("template folder matches SPEC exactly", () => {
  const actual = readdirSync(TEMPLATES).filter((f) => !f.startsWith(".")).sort();
  const expected = Object.keys(SPEC).sort();
  const extra = actual.filter((f) => !expected.includes(f));
  const missing = expected.filter((f) => !actual.includes(f));
  assert.deepEqual(
    { extra, missing },
    { extra: [], missing: [] },
    `templates/ out of sync with SPEC in tests/templates.test.mjs: extra ${JSON.stringify(extra)}, missing ${JSON.stringify(missing)}`,
  );
});

for (const [file, spec] of Object.entries(SPEC)) {
  test(`template ${file} has its required parts`, () => {
    const problems = checkTemplate(readFileSync(join(TEMPLATES, file), "utf8"), spec);
    assert.deepEqual(problems, [], `templates/${file}: ${problems.join("; ")}`);
  });
}

test("plan template starts with Context", () => {
  const headings = [...readFileSync(join(TEMPLATES, "plan.md"), "utf8").matchAll(/^## (.+)$/gm)].map((m) => m[1]);
  assert.equal(headings[0], "Context");
});

test("checkTemplate matches whole headings only", () => {
  assert.deepEqual(checkTemplate("## Risk tier\n", { headings: ["Risk"] }), ['missing heading "Risk"']);
  assert.deepEqual(checkTemplate("Non-goals are listed below\n", { headings: ["Non-goals"] }), [
    'missing heading "Non-goals"',
  ]);
  assert.deepEqual(checkTemplate("```\n## Goal\n```\n", { headings: ["Goal"] }), ['missing heading "Goal"']);
  assert.deepEqual(checkTemplate("## Goal\r\n", { headings: ["Goal"] }), []);
});
