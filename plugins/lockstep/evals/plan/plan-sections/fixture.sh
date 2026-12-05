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
cat > .lockstep/STATUS.md <<'MD'
# Lockstep status

Active skill: lockstep
Reload after context shift: required
Branch: main
Active issue: #8 — Plan skill and critic agent
Component: app
Stage: plan
Status: partial
Last evidence: issue #8 is open
Pending approval: none
Environment notes: none
Queue: #9 review skill
Open questions: none
Exact next action: Draft and critique the plan for #8

MD
cat > .lockstep/issues/open/0008-plan-critic.md <<'MD'
# Plan skill and critic agent

## Goal
Plans that always get a fresh critique before the owner approves.

## Component
app

## Scope
- lockstep-plan skill
- read-only lockstep-critic agent

## Non-goals
- implementation review

## Acceptance checks
- plan has every section
- the critic gets artifact paths only
- nothing is built before approval

## Verification
`npm test`.

## Risk tier
T2 — a skill and an agent.

## Meta
- Status: open
- Labels: —
- Assignee: —

## Depends on / related
#2, #4

## Decisions
none

MD
printf '.lockstep/\n' > .gitignore
cat > src/app.js <<'JS'
export const app = "app";
JS
cat > package.json <<'JSON'
{ "name": "fixture-plan", "version": "1.0.0", "scripts": { "test": "node --test" } }
JSON
git init -q
git branch -M main
git add -A
git -c user.name=fixture -c user.email=fixture@example.invalid commit -q -m "initial commit"
