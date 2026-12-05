---
name: lockstep-plan
description: Draft a Lockstep plan with every required section, get a fresh read-only critic's findings, revise it, and stop for the owner's approval. Use when starting an issue, asking for a plan, or before any build.
argument-hint: "[issue ref or task]"
---

# Plan

Draft the plan, critique it with a fresh agent, revise it, then stop for the
owner. Request: $ARGUMENTS

## Hard rules

1. **No source file is written.** The only write is the draft plan under
   `.lockstep/plans/`. Nothing is built before the owner approves.
2. **Every plan gets a fresh critique.** Pass artifact paths, never this
   conversation. If no eligible critic is available, ask the owner to arrange
   it; do not present the plan for approval with the critique skipped.
3. A later change to scope, approach, dependency or API contract goes back to
   the owner.
4. End with exactly one `Proposed next action:` line.

## 1. Load

- The issue (tracker `read`), its comments and the component from
  `.lockstep/config.json`. If there is no `.lockstep/` folder, ask the owner to
  run `lockstep-init` first and stop.
- Repository instructions, `docs/` design notes, and the files the issue
  touches. The newest similar change (`git log`) when useful.
- The tier: use the issue's, or assign one with the entry skill's table. Note
  if the touch points exceed twice what you probed.

## 2. Draft

Write `.lockstep/plans/<issue>-<slug>.md` (for a local issue, the issue file
stem, e.g. `0008-plan-critic.md`). Use
`"${CLAUDE_PLUGIN_ROOT}/templates/plan.md"` and fill every section:

- Outcome; Risk tier; Work (files or areas, in order); Scope; Non-goals.
- Acceptance checks as a table: behaviour → command or reproducible procedure →
  expected result.
- Verification; Risks; Rollback; Design choices for the owner (a short list
  with a recommendation, or `none`); Stopping point.
- T1 may be short. T2/T3 carry every section in full.
- The Stopping point is a sentence. Never put a `Proposed next action:` line
  inside the plan file; that line belongs only in the final chat message.

This draft write is state, not building: no approval is needed for it.

## 3. Critique

Launch a fresh `Agent` with
`subagent_type: "lockstep:lockstep-critic"`. Use a strong model and high effort
from `.lockstep/config.json` `review` (`minEffort`, `forbidden`, `rank`). Give it
**only artifact paths**: the plan path, the issue path or reference, the tier,
and the file paths the plan touches. No conversation, no author's explanation,
no earlier critique.

If the Agent tool cannot set a model or no available model qualifies, say so and
end with a proposed next action asking the owner to arrange the critique. Do not
skip to approval.

## 4. Revise

Verify each finding against the real file or section before acting. Apply the
must-fix findings to the plan; apply or list the should-fix ones. Take real
design forks to the owner as a short recommendation list. In chat, show the
plan path and a concise summary; do not paste the plan body (the file is the
artifact). Then stop.

The final message contains exactly one `Proposed next action:` line (approving
the plan). Do not repeat a line with that label from the plan or the critique. For T2/T3, posting the plan to
the issue is a tracker write and needs its own yes after that approval.

## After approval

Only then does the build start. A scope, approach, dependency or API change
during the build goes back to the owner.
