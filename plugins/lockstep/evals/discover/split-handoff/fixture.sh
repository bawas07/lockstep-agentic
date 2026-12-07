#!/usr/bin/env bash
set -euo pipefail
mkdir -p src
cat > package.json <<'JSON'
{ "name": "fixture-discover", "version": "1.0.0", "scripts": { "test": "node --test" } }
JSON
cat > src/app.js <<'JS'
export const app = "cli";
JS
cat > README.md <<'MD'
# fixture-discover
MD
mkdir -p .lockstep/issues/open
cat > .lockstep/config.json <<'JSON'
{
  "schemaVersion": 1,
  "state": { "dir": ".lockstep", "commit": false },
  "components": [
    {
      "name": "app",
      "path": ".",
      "type": "cli",
      "tracker": { "kind": "local", "path": ".lockstep/issues", "commit": false },
      "checks": { "test": "node --test" },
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
Active issue: none
Component: app
Stage: intake
Status: partial
Fix loop: 0/3
Last evidence: none
Pending approval: none
Environment notes: none
Queue: none
Open questions: none
Exact next action: Run the discovery interview

MD
printf '.lockstep/\n' > .gitignore
git init -q
git branch -M main
git add -A
git -c user.name=fixture -c user.email=fixture@example.invalid commit -q -m "initial commit"

mkdir -p .lockstep
cat > .lockstep/DISCOVERY.md <<'MD'
# Discovery: habit CLI

## Goal
A small offline CLI that tracks habits.

## Components / users
- `app`: the CLI; single user.

## Constraints
- Must work offline.
- Store data in SQLite, not Postgres (owner correction).

## Non-goals
- Sync or a server.

## Risks
- Data migration is unplanned.

## Open questions
- Which platforms?

## Unknowns
- Packaging.

MD
