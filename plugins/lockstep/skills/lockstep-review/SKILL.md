---
name: lockstep-review
description: Run a fresh, artifacts-only, read-only review of an implemented change against the approved plan. Returns must-fix and should-fix findings with file:line, verifies them, and tracks the fix-loop cap. Use after building and before verify/deploy.
argument-hint: "[issue ref and base..head]"
---

# Review

Fresh, independent review of one implemented change. Request: $ARGUMENTS

## Hard rules

1. **Fresh subagent**, not a fork or continuation. **Artifacts only**: brief,
   diff and file paths — never this conversation, the builder's explanation or
   an earlier review.
2. **Read-only reviewer.** It may read, search and inspect files; the skill runs
   the acceptance commands and records their real output in the brief.
3. The builder verifies every finding against the real file and line before
   acting. Must-fix goes back to build; should-fix is fixed or accepted by the
   owner in writing.
4. Never edit source before the review. Only state files under
   `.lockstep/reviews/` are written.
5. End with exactly one `Proposed next action:` line.

## 1. Inputs

The approved plan (`lockstep-plan` leaves it in `.lockstep/plans/`), the issue,
the tier, the component's checks from `.lockstep/config.json`, and the range
`<base>..<head>` (for example `main..feat/9-review`). Read these with Read and
Glob; do not use Bash to read files. If there is no approved plan, stop and ask
for it.

`<issue>` is the local issue stem (`0009-seeded-bug`) or a sanitized tracker
reference. `<n>` is 1 for the first review, else the highest existing review
number + 1.

## 2. Brief and diff

Create `.lockstep/reviews/<issue>/` and write:

- `review-<n>-diff.patch`: the real `git diff <base>..<head>` output. Run that
  one command with Bash and write its output with Write. Never chain `ls`,
  `cat`, `mkdir` or other commands into it; Write creates the folder.
- `review-<n>-brief.md`: issue ref and title; plan path; diff path; tier;
  component and its acceptance commands with their real output (or `not run`
  and why); lenses for the tier; the reviewer output format. If a command is
  not permitted, record `not run (<reason>)` and continue; never stop the
  review because a check is unavailable. Never copy conversation, builder notes
  or earlier review text into it.

## 3. Launch

Launch a fresh reviewer with the brief, diff and file paths only.

- **Claude Code:** `Agent` with `subagent_type: "lockstep:lockstep-reviewer"`.
  Choose the model from `.lockstep/config.json` `review.rank` (first not matching
  `review.forbidden`); the Agent tool takes a `model`. There is no verified
  `effort` parameter: record `effort: model default (not settable)` in the
  report, and if that is below `review.minEffort`, ask the owner before treating
  the review as passed.
- **oh-my-pi:** `task({agent: "lockstep-reviewer", task: "<brief, diff and file
  paths>", solutionSpace: "one read-only review of the implementation; findings
  only", blocking: true})`. The agent's model role is `@slow` with
  `thinkingLevel: high`; record both. Never pass the namespaced Claude name as
  `agent`.
- If neither launcher exists, stop and ask the owner.

- T1: one general lens.
- T2: one reviewer with the risk lenses relevant to the diff (security, edge
  cases, concurrency, data/migration, API surface).
- T3: two fresh reviewers (different models if possible); the builder must
  reproduce every finding before acting.

## 4. Report

Verify each finding: the file exists, the line exists, the quote matches, the
symbol exists, a "missing" claim is confirmed by search, and a security finding
has an exploit path. Drop or correct findings that do not hold.

Write `.lockstep/reviews/<issue>/review-<n>.md` from
`"${CLAUDE_PLUGIN_ROOT}/templates/review-report.md"`, including the model and
effort actually used and any check that did not run. The reviewer is read-only;
the skill writes the report.

## 5. Act

Before the first edit, present a **full Markdown fix plan** in the same shape
as the approved plan. It opens with a Context paragraph: what was reviewed, the
review round, the must-fix and should-fix counts, and the plan it follows.
Then:

- **Approach:** every must-fix and should-fix, plus any tests, docs or
  verification steps; each names the file or area, the change and the proving
  check.
- **Bug before/after:** **Before** is the reproduction command with its real
  output, or `not run (<reason>)`; **Expected after** is the command and the
  expected output.
- **Critical files**, **Acceptance checks**, **Scope** with **In** and **Not in
  scope** (fixed this round, accepted, or deferred to a follow-up, which needs
  the owner's yes), **Verification**, **Risks and rollback**, **Decisions for
  you**, and **Stopping point**.

A "what changed after the review" summary never replaces it. If a step changes
scope, approach or the API, stop with a recommendation; otherwise proceed
inside the approved plan.

- **Must-fix** returns to build and counts as one fix-loop iteration. After the
  fix, start a fresh review with `<n> + 1`. Cap at `limits.max_fix_loops` from
  the config; at the cap, stop and report the findings, what was tried and a
  recommendation.
- **Should-fix** is fixed, or the owner accepts it in writing.
- A change that alters behaviour, scope or the API gets a fresh review.

Then report the verdict, must-fix and should-fix counts, and stop with one
proposed next action (fix must-fix, accept should-fix, or verify).
