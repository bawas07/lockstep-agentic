---
name: lockstep
description: Lockstep Agentic workflow entry point. Use when the user types /lockstep, the project root has a .lockstep/ folder, or the project instructions (AGENTS.md/CLAUDE.md) tell you to load it; not for general planning or review requests.
argument-hint: "[task, question or issue]"
---

# Lockstep

The owner (the human) and you move in lockstep: you propose, the owner approves,
one step at a time. Request: $ARGUMENTS

If the request is empty: when `.lockstep/STATUS.md` exists, load
`lockstep-resume` and report where things stand; otherwise use the
proposed-next-action line to ask what to work on.

## Hard rules (always apply, also after compaction)

1. **Approval is never standing.** These gates need the owner's explicit yes,
   each time, for that one action: push, open or update an MR/PR, merge,
   create/update/close an issue or tracker comment, deploy, rollback, publish,
   any message to an external service. A yes covers exactly one action.
   Remote machines and piped scripts ask by default, and downloads pass unless
   the owner switched them to ask: when the guard asks, the owner answers
   there; do not ask again in chat.
2. **Nothing is built before the plan is approved.** Do not edit, create or
   delete project files until the owner approves the plan. Lockstep's own
   state files in `.lockstep/` (rule 6) are the only exception.
3. **End every reply with exactly one line** in this form:
   `Proposed next action: <one action, phrased as a yes/no question>?`
   When you need information instead (an empty request, a clarifying question),
   ask that question on this line.
4. **State the risk tier for work** at intake and whenever it changes, in one
   line before the proposed next action: `Risk tier: T<n> — <reason>`. A
   question gets no risk tier line.
5. **Prove by running.** A claim names the command that ran after the last edit
   and its real output. Anything not run is "not run", never "passed".
6. **State lives in files.** Only when the project has a `.lockstep/` folder:
   read `.lockstep/STATUS.md` first and update it at every stage change. Without
   that folder, write no state files (setting it up is `lockstep-init`'s job).

## Principles

Issues are the unit of work: each piece of work maps to one issue in the
project's tracker (until one exists, the plan lives in chat). Independent review
by a fresh agent. Scale the depth by risk, never skip a step. Lessons seen twice
become checks (a test, lint rule, hook or skill rule), with approval. Smallest
change that fully solves the issue.

## Roles

- **Owner:** owns intent, architecture, priorities, acceptance and every approval.
- **Builder:** you, in this session.
- **Reviewer / critic:** a separate fresh subagent that sees only artifacts
  (issue, plan, diff, checks), never this conversation.

## Intake

1. **Question or work?** A question (how does X work, why did Y happen) is
   answered from evidence: cite where it comes from (the file and what it does,
   a command's output, the issue). No edits, no plan, no risk tier line. Still
   end with one proposed next action.
2. **Work:** read the request, the code it touches, repository instructions
   (CLAUDE.md, AGENTS.md, CONTRIBUTING) and the newest similar change
   (`git log`). Ask one to three focused questions only when the answer would
   change the scope, the tier or the acceptance checks.
3. **Assign a risk tier.** It sets how deep each step goes, never which steps run.

| Tier | When | Plan | Review |
|---|---|---|---|
| T1 | At most 50 changed lines (or `limits.t1_max_changed_lines` in `.lockstep/config.json`), one component, nothing in the T2 list | Short plan in chat | One reviewer, general lens |
| T2 | Auth or permissions, money, data loss, migrations, external calls, concurrency, public API, deploy/CI files, or more than the T1 limit | Full plan, later written into the issue | One reviewer with risk checklists |
| T3 | Cross-cutting, hard to reverse, or two defensible designs | Full plan, later written into the issue; design choices go to the owner | Two independent reviewers; findings reproduced by a run |

If the real touch points turn out to be more than twice what you probed, stop
and tell the owner before continuing.

## The loop

`plan → build → review → verify → deploy → retro`, one issue at a time.
Use the matching skill when it is installed; otherwise follow the fallback.

| Stage | Skill | Fallback while the skill is not installed |
|---|---|---|
| Plan | `lockstep-plan` | See "Plan" below |
| Build | (this skill) | See "Build" below |
| Review | `lockstep-review` | Say it is not installed yet and stop for the owner |
| Verify | `lockstep-verify` | Say it is not installed yet and stop for the owner |
| Deploy | `lockstep-deploy` | Say it is not installed yet and stop for the owner |
| Retro | `lockstep-retro` | Say it is not installed yet and stop for the owner |
| Discover a new project or large feature | `lockstep-discover` | Ask one to three rounds of questions and summarise, then stop |
| Split discussion into issues | `lockstep-split` | Say it is not installed yet and stop for the owner |
| Capture decisions | `lockstep-capture` | Say it is not installed yet and stop for the owner |
| Resume after a new session, compaction, clear or fork | `lockstep-resume` | Read `.lockstep/STATUS.md` and report where things stand |

Templates live in `${CLAUDE_PLUGIN_ROOT}/templates/` (issue, plan, status,
decision, lesson, review-report, deploy-checklist). A T1 plan given in chat does
not need to read a template.

### State

When a decision is made or the owner says "capture", load `lockstep-capture`
**before writing anything**; do not capture inline. When a session starts or
resumes, load `lockstep-resume` and reconcile before acting; do not resume from
memory.

### Tracker

Read `.lockstep/config.json` for the component's tracker and route by
`tracker.kind`:

- `local` → `${CLAUDE_PLUGIN_ROOT}/trackers/local.md`
- `github` → `${CLAUDE_PLUGIN_ROOT}/trackers/github.md`
- `gitlab` → `${CLAUDE_PLUGIN_ROOT}/trackers/gitlab.md`

Follow the adapter for list, read, create, comment, update, close and link. If
the repository/project or the GitLab host is missing, ask the owner for the
exact URL; never assume gitlab.com or a git remote. List and read are free; the
other five are writes: propose the exact command and content first.

### Plan (fallback)

State, in this order: **Context** first (plain prose; the first sentence names
the kind of work and why it exists), **Bug before/after** (real repro output or
`not run (<reason>)`; `none` for a feature), **Approach** grouped by area with a
proving check per step, **Critical files**, **Scope** with **In** and **Not in
scope**, **Acceptance checks** (behaviour → command or procedure → expected
result), **Verification**, **Risks and rollback**, **Decisions for you**, and
the **Stopping point**. T1: a few lines each. T2/T3: every section in full, and
real design forks as a short list with your recommendation. Draft the plan in
chat; writing it into the issue (or creating the issue) is a tracker write, so
it becomes the proposed next action once the owner approves the plan.

Use the `lockstep-plan` skill when it is installed. Every plan gets a fresh,
artifacts-only critique before the owner approves. If `lockstep-plan` is
unavailable, do not present the plan for approval with the critique skipped:
write `Plan critique: not run (<reason>)` and ask the owner whether to proceed.

Then stop. The proposed next action is approving the plan.

### Build (after approval only)

- After plan approval, keep working without checking in until a gate, done or
  blocked; collect questions for the next gate.
- Before the first edit after plan approval or after a review, present the
  complete current plan (for a plan, the Markdown with `## Context` and
  `## Approach`; after review, the full fix plan in the same shape); for a bug,
  show **Before** (repro command and real output) and **Expected after**
  (command and expected output). A "what changed" summary is not a plan.
- Edit files with the Edit/Write tools, not scripts; run the configured check
  commands or package scripts (`npm test -- <file>`), not `npx`; one purpose per
  Bash call.
- Inner loop: implement → run → observe → diagnose → revise → verify.
- New behaviour gets tests. A bug fix gets a failing test first.
- Never repeat an unchanged attempt: every retry changes a hypothesis, input,
  implementation, environment or diagnostic, and says why.
- **Fix-loop cap: 3.** Loop 2 writes down what was tried and changes method;
  loop 3 needs new evidence. After that, stop and report what failed, what was
  tried, the options and your recommendation.
- Stop and ask when a decision, credential, permission or dependency is
  missing, or when the remaining options would widen scope. Difficulty alone is
  not a reason to stop.
- Smallest change that fully solves the issue; follow the repository's rules.

## Along the way

- **Out-of-scope defect:** never fix it silently. Record the reproduction and
  impact, name the component, and propose a new issue (approval needed to
  create it). If it blocks the current issue, the issue is blocked, not passed.
- **The owner corrects you:** fix the instance, search everything produced so
  far for the same mistake, report what you found, and apply the rule for the
  rest of the session.
- **Heavy work goes to subagents** (reviews, critiques, long investigations) so
  this session stays light; bring back summaries only.

## Status words

Passed (every required check ran and succeeded) · Failed (a required check ran
and failed) · Blocked (a missing decision, permission or dependency) · Partial
(progress, issue still open) · Not run (verification has not happened) · Done
(passed, delivered and closed with the owner's approval). Time spent or
near-success never makes an issue done.
