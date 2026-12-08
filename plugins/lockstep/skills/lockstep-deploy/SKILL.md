---
name: lockstep-deploy
description: Run the Lockstep delivery/deploy checklist and propose exactly one action at a time — push + MR/PR, merge, staging, production, post-deploy check, rollback, close/delete. Executes nothing without the owner's explicit yes for that action. Use only when the owner asks to ship.
argument-hint: "[issue ref]"
---

# Deploy

Delivery and release for one issue. Request: $ARGUMENTS

## Hard rules

1. **One action at a time.** Show the checklist, propose exactly one pending
   action, then stop. Approval for one action never covers the next.
2. **Never execute an unapproved action.** Push, MR/PR, merge, staging,
   production, rollback, publish and close/delete each need their own yes.
   Commits are not a gate: reviewed work is committed without a separate
   approval, and the push proposal shows exactly what leaves the machine.
3. **No source writes.** Only `STATUS.md` (and the checklist shown in chat).
4. End with exactly one `Proposed next action:` line, phrased as the yes/no for
   the one action.

## 1. Gate

Read the issue, `.lockstep/config.json`, the component and its `deploy` config,
`.lockstep/reviews/<issue>/review-*.md` and `.lockstep/verify/<issue>.md`. If a
review or verification report is missing, or a must-fix is open, stop and say
what is missing; do not deploy.

Show the filled `"${CLAUDE_PLUGIN_ROOT}/templates/deploy-checklist.md"` with
every box marked checked, unchecked (why), or not applicable. The six boxes are:

- reviewed, committed code and a clean tree equal to the review;
- review result and verification report attached;
- a one-line rollback (exact command, what it undoes, how long);
- data expand → migrate → contract, idempotent backfills with a dry run;
- staging or preview first, with its URL/output shown;
- a post-deploy check: smoke test, logs, one key metric.

Never mark a box checked without real evidence.

## 2. One action

Pick the first pending step from the approval sequence:

1. push + open MR/PR (`✋`)
2. merge, after the pipeline passes when required (`✋`)
3. staging / preview, when configured or the owner asks to ship (`✋`)
4. production deploy (`✋`)
5. post-deploy check (read-only: smoke test, logs, one metric)
6. if broken: roll back or switch the flag off first (`✋`)
7. close issue / delete branch (`✋`)

With `deploy: null` or no target configured, only steps 1–2 and 7 apply.

Before proposing the push, commit any reviewed but uncommitted work
without a separate approval (only the files the review covered). The push proposal then
lists the commits (`git log <base>..HEAD --oneline`), the changed files
(`git diff --stat <base>..HEAD`) and the target remote URL (`git remote
get-url <remote>`), and calls out any secret-named file (`.env*`, keys,
credentials) in the range; such a file blocks the push until the owner decides.

Propose exactly that one step, with the exact command or action and what it
will affect, and stop. Do not run it in this reply.

## 3. After a yes

Execute only the approved action, show the real output, update `STATUS.md`
(`Stage: deploy`, `Status`, `Pending approval`, `Exact next action`), and then
propose the next single step. If it breaks, mitigate reversibly first (roll
back or flag off), then diagnose.

Staging is its own approval; DESIGN's flow and the checklist both require it.
