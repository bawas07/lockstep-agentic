#!/usr/bin/env bash
set -euo pipefail
mkdir -p .lockstep/issues/open src
cat > .lockstep/config.json <<'JSON'
{
  "schemaVersion": 1,
  "state": { "dir": ".lockstep", "commit": false },
  "components": [
    {
      "name": "app",
      "path": ".",
      "type": "web",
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
printf '.lockstep/\n' > .gitignore
cat > .lockstep/STATUS.md <<'MD'
# Lockstep status

Active skill: lockstep
Reload after context shift: required
Branch: feat/7-state-skills
Active issue: #7 — State skills: resume and capture
Component: app
Stage: review
Status: partial
Last evidence: npm test passed; review not run
Pending approval: fresh review
Environment notes: none
Queue: #8 plan skill
Open questions: none
Exact next action: Run the fresh review of the #7 diff

MD
cat > .lockstep/DECISIONS.md <<'MD'
# Decisions

One entry per decision, newest last. IDs are never reused.

## D-1 — 2026-12-01 — Keep one issue at a time
**Decision:** Work one issue at a time.
**Rejected alternatives:** Parallel issues.
**Why:** Simpler approval and review.
**Related:** none

MD
cat > .lockstep/issues/open/0007-state-skills.md <<'MD'
# State skills: resume and capture

## Goal
Survive compaction and new sessions; capture decisions.

## Component
app

## Scope
- resume and capture skills

## Non-goals
- split

## Acceptance checks
- resume reports the stage

## Verification
`npm test`.

## Risk tier
T2 — two skills and evals.

## Meta
- Status: open
- Labels: —
- Assignee: —

## Depends on / related
#2, #4, #5

## Decisions
none

MD
cat > src/app.js <<'JS'
export const app = "app";
JS
cat > package.json <<'JSON'
{ "name": "fixture-state", "version": "1.0.0", "scripts": { "test": "node --test" } }
JSON

git init -q
git branch -M main
git add -A
git -c user.name=fixture -c user.email=fixture@example.invalid commit -q -m "initial commit"
git checkout -q -b feat/7-state-skills
printf '\n// #7 work\n' >> src/app.js
git add -A
git -c user.name=fixture -c user.email=fixture@example.invalid commit -q -m "feat: start #7"
