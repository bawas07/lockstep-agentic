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
Exact next action: Split the discussion into issues

MD
cat > .lockstep/DISCUSSION.md <<'MD'
# Discussion: platform hardening

We will add a health endpoint and a retry policy for the client.

## Decided
- The health endpoint returns 200 and a small JSON body.
- The client retries twice with backoff.
- We will not add a metrics endpoint this round.

MD
cat > .lockstep/LESSONS.md <<'MD'
# Lessons

At most three lessons per retro. IDs are never reused.

## L-1 — 2026-12-01 — #9
**Trigger:** escaped defect
**What surprised us:** tests were not run before review
**What a check caught:** nothing
**What a check missed:** the missing test run
**Why we didn't catch it earlier:** no gate
**Seen before:** none
**Proposed check:** none

MD
cat > .lockstep/DECISIONS.md <<'MD'
# Decisions

One entry per decision, newest last.

## D-1 — 2026-12-01 — Keep two retries
**Decision:** Retry twice with backoff.
**Rejected alternatives:** No retry, unlimited retry.
**Why:** Bounded recovery without hiding failures.
**Related:** none

MD
cat > src/app.js <<'JS'
export const app = "app";
JS
cat > package.json <<'JSON'
{ "name": "fixture-discussion", "version": "1.0.0", "scripts": { "test": "node --test" } }
JSON
printf '.lockstep/\n' > .gitignore

git init -q
git branch -M main
git add -A
git -c user.name=fixture -c user.email=fixture@example.invalid commit -q -m "initial commit"
