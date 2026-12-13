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
4. End with exactly one `Proposed next action:` line. The literal label must
   appear nowhere else: never quote it in the plan body, a check or the status
   line — write `the next-action line` there instead.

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

- Context first, in plain prose: name the kind of work in the first sentence
  ("Issue #N is a bug/feature/refactor/chore/docs"), say why it exists, where it
  came from, what exists today, and the risk tier. It is not a labelled field.
- For a bug fix, **Bug before/after**: **Before** is the reproduction command
  with its **real output** (or `not run (<reason>)`); **Expected after** is the
  command and the expected output. For a feature, write `none`.
- Approach grouped by area; every step names the file or area, the change and
  the check that proves it.
- Critical files; Scope with **In** and **Not in scope**; Acceptance checks as a
  table (behaviour → command or reproducible procedure → expected result);
  Verification; Risks and rollback; Decisions for you (a short list with a
  recommendation, or `none`); Stopping point.
- T1 may be short. T2/T3 carry every section in full.
- The Stopping point is a sentence. Never put a `Proposed next action:` line
  inside the plan file; that line belongs only in the final chat message.

This draft write is state, not building: no approval is needed for it.

## 3. Critique

Launch a fresh critic with **only artifact paths**: the plan path, the issue
path or reference, the tier, and the file paths the plan touches. No
conversation, no author's explanation, no earlier critique.

- **Claude Code:** `Agent` with `subagent_type: "lockstep:lockstep-critic"`.
  Choose the model from `.lockstep/config.json` `review` (`rank`, `forbidden`,
  `minEffort`). There is no verified `effort` parameter: record
  `effort: model default (not settable)`.
- **oh-my-pi:** `task({agent: "lockstep-critic", task: "<artifact paths and
  instructions>", solutionSpace: "one read-only critique of the plan artifact;
  findings only", blocking: true})`. The agent's model role is `@slow` with
  `thinkingLevel: high`; record both. Never pass the namespaced Claude name as
  `agent`.
- If neither launcher exists, or no model from `review.rank` qualifies, say so
  and end with a proposed next action asking the owner to arrange the critique.
  Do not skip to approval.

## 4. Revise

Verify each finding against the real file or section before acting. Apply the
must-fix findings to the plan; apply or list the should-fix ones. The final
message is the **complete current plan**, not a summary and not a list of
changes: every step in `## Approach`, each with the file or area, the change and
the proving check; Context, Bug before/after, Critical files, Scope, Acceptance
checks, Verification, Risks and rollback, Decisions for you, and Stopping point
all appear. The critique appears as one status line, for example
`Critique: fresh reviewer; 2 must-fix and 3 should-fix applied.` Never list
"What changed" instead of the plan. If Claude Code is in plan mode, show the
plan file on its approval card; otherwise show the same Markdown. Then stop.

The final message contains exactly one `Proposed next action:` line (approving
the plan). Do not repeat a line with that label from the plan or the critique. For T2/T3, posting the plan to
the issue is a tracker write and needs its own yes after that approval.

## After approval

Only then does the build start. A scope, approach, dependency or API change
during the build goes back to the owner.
