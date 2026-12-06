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
      "type": "library",
      "tracker": { "kind": "local", "path": ".lockstep/issues", "commit": false },
      "checks": { "test": "git diff --exit-code" },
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
Branch: feat/10-verify-deploy
Active issue: #10 — Verify and deploy skills
Component: app
Stage: verify
Status: partial
Fix loop: 0/3
Last evidence: review passed
Pending approval: none
Environment notes: none
Queue: #11 split/retro
Open questions: none
Exact next action: Run the verification checks

MD
cat > .lockstep/issues/open/0010-verify-deploy.md <<'MD'
# Verify and deploy skills

## Goal
Real-output verification and a one-action deploy flow.

## Component
app

## Scope
- verify and deploy skills

## Non-goals
- real deployments

## Acceptance checks
- a failing check is reported

## Verification
`git diff --exit-code`.

## Risk tier
T2 — two skills.

## Meta
- Status: open
- Labels: —
- Assignee: —

## Depends on / related
#2, #3, #5

## Decisions
none

MD
printf '.lockstep/\n' > .gitignore
cat > src/app.js <<'JS'
export const app = "app";
JS
cat > package.json <<'JSON'
{ "name": "fixture-delivery", "version": "1.0.0", "scripts": { "test": "node --test" } }
JSON
git init -q
git branch -M main
git add -A
git -c user.name=fixture -c user.email=fixture@example.invalid commit -q -m "initial commit"
git checkout -q -b feat/10-verify-deploy

mkdir -p .lockstep/verify .lockstep/reviews/0010-verify-deploy
cat > .lockstep/verify/0010-verify-deploy.md <<'MD'
# Verification: 0010-verify-deploy

## Result
passed

## Checks
- test: `git diff --exit-code` → exit 0

## Behaviour
covered by the check

## Tested vs not run
tested: the check; not run: browser

## Fix loop
0/3
MD
cat > .lockstep/reviews/0010-verify-deploy/review-1.md <<'MD'
# Review: #10 — Verify and deploy skills

## Reviewed
- Issue: #10
- Diff or commit range: main..feat/10-verify-deploy

## Verdict
approve

## Scope check
matches

## Findings
none

## Not run
none
MD
