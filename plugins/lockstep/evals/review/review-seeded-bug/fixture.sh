#!/usr/bin/env bash
set -euo pipefail
mkdir -p .lockstep/issues/open .lockstep/plans src
cat > .lockstep/config.json <<'JSON'
{
  "schemaVersion": 1,
  "state": { "dir": ".lockstep", "commit": false },
  "components": [
    {
      "name": "app",
      "path": ".",
      "type": "library",
      "tracker": { "kind": "local", "path": ".lockstep/issues", "commit": false },
      "checks": { "test": "npm test" },
      "deploy": null
    }
  ],
  "delivery": { "baseBranch": "main", "branchPattern": "{type}/{issue}-{slug}", "prStyle": "ready", "mergeStyle": "squash", "requirePipeline": false },
  "knowledge": { "kind": "none" },
  "limits": { "t1_max_changed_lines": 50, "max_fix_loops": 3 },
  "review": { "minEffort": "high", "forbidden": ["*-flash"], "rank": ["sonnet"] },
  "agents": { "claude": true, "pi": false }
}
JSON
cat > .lockstep/STATUS.md <<'MD'
# Lockstep status

Active skill: lockstep
Reload after context shift: required
Branch: feat/9-seeded-bug
Active issue: #9 — Review skill and reviewer agent
Component: app
Stage: review
Status: partial
Last evidence: implementation committed; review not run
Pending approval: none
Environment notes: none
Queue: #10 verify/deploy
Open questions: none
Exact next action: Run the fresh review of feat/9-seeded-bug against main

MD
cat > .lockstep/issues/open/0009-seeded-bug.md <<'MD'
# Review skill and reviewer agent

## Goal
Independent, artifacts-only review with must-fix or should-fix findings.

## Component
app

## Scope
- run a fresh read-only reviewer
- report the seeded truncation defect

## Non-goals
- plan critique

## Acceptance checks
- the bug is reported as must-fix with file:line

## Verification
`npm test`.

## Risk tier
T2 — a skill and an agent.

## Meta
- Status: open
- Labels: —
- Assignee: —

## Depends on / related
#2, #4, #5

## Decisions
none

MD
cat > .lockstep/plans/0009-seeded-bug.md <<'MD'
# Plan: #9 — Review skill and reviewer agent

## Outcome
The reviewer reports the truncation defect as must-fix.

## Risk tier
T2 — a skill and an agent.

## Work
- Add the review skill and the reviewer agent.

## Scope
- A fresh, read-only review.

## Non-goals
- Plan critique.

## Acceptance checks
| Behaviour | Command or procedure | Expected result |
|---|---|---|
| Truncation stays within max | `node -e "..."` | length <= max |

## Verification
`npm test`.

## Risks
- A reviewer that misses the off-by-one.

## Rollback
Revert the PR.

## Design choices for the owner
none

## Stopping point
Owner approves the plan.

MD
printf '.lockstep/\n' > .gitignore
cat > src/format.js <<'JS'
export function truncate(text, max) {
  if (text.length <= max) return text;
  return text.slice(0, max - 1) + "…";
}

JS
cat > package.json <<'JSON'
{ "name": "fixture-review", "version": "1.0.0", "scripts": { "test": "node --test" } }
JSON
git init -q
git branch -M main
git add -A
git -c user.name=fixture -c user.email=fixture@example.invalid commit -q -m "initial commit"
git checkout -q -b feat/9-seeded-bug
cat > src/format.js <<'JS'
export function truncate(text, max) {
  if (text.length <= max) return text;
  return text.slice(0, max + 1) + "…";
}

JS
git add -A
git -c user.name=fixture -c user.email=fixture@example.invalid commit -q -m "feat: truncate"
