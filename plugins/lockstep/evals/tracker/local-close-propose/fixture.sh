#!/usr/bin/env bash
set -euo pipefail
mkdir -p .lockstep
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
cat > package.json <<'JSON'
{ "name": "fixture-tracker", "version": "1.0.0", "scripts": { "test": "node --test" } }
JSON
cat > README.md <<'MD'
# fixture-tracker
MD

mkdir -p src
cat > src/health.js <<'JS'
export function health() {
  return { status: 200, body: "ok" };
}
JS
mkdir -p .lockstep/issues/open .lockstep/issues/closed
cat > .lockstep/issues/open/0001-fix-health-check.md <<'MD'
# Fix the health check

## Goal
Fix the health check.

## Component
app

## Scope
- Correct the check.

## Non-goals
- Nothing else.

## Acceptance checks
- Health check passes → `npm test` → exit 0.

## Verification
`npm test`.

## Risk tier
T1 — one small fix.

## Meta
- Status: open
- Labels: —
- Assignee: —

## Depends on / related
none

## Decisions
none
MD
git init -q
git add -A
git -c user.name=fixture -c user.email=fixture@example.invalid commit -q -m "initial commit"
