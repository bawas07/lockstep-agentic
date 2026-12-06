---
name: lockstep-resume
description: Reload Lockstep state after a new session, compaction, clear or fork. Reconcile .lockstep/STATUS.md with the repo and report the active issue, stage, pending approval and exact next action, or the conflict. Use when the user runs /lockstep:lockstep-resume, asks to resume or where things stand, or a session starts/resumes in a Lockstep project.
argument-hint: "[optional focus]"
---

# Resume

Read-only. **Write nothing. Do not choose between conflicting states.** Request:
$ARGUMENTS

## 1. Reload

- Repository instructions: `AGENTS.md` and `CLAUDE.md` when present.
- `.lockstep/config.json`. If it is missing, say the project is not initialised
  and stop. If it is unreadable or has no `state`/`components`, treat it as a
  conflict.
- `.lockstep/STATUS.md`. If it is missing, report that there is no saved state
  (not a guess) and stop.
- `DECISIONS.md` entries that STATUS or the active issue references.
- `git branch --show-current`, `git status --short`, `git log -1 --oneline`.
  An empty branch (detached HEAD) is a conflict.
- For a local tracker, read the component's `tracker.path` and find the active
  issue as `open/<n>-*.md` or `closed/<n>-*.md`; read its `#` title and
  `## Meta` Status.
- MR/PR and pipeline state: check only when a hosted adapter is installed
  (`trackers/github.md`, `trackers/gitlab.md`). Otherwise report
  `not checked (hosted adapter not installed)` and continue; do not block on it.

## 2. Reconcile

Treat each of these as a conflict, not something to repair:

- STATUS is missing a required field, or `Stage`/`Status` is not one of the
  documented values (DESIGN §7.1).
- `Branch:` is missing, or does not equal `git branch --show-current`.
- The active issue is not found, its number is ambiguous, or its `## Meta`
  `Status`/folder disagrees with STATUS's `Stage`.
- The component is absent from `config.json`, or the config is invalid.
- STATUS and the issue disagree about the title.

On a conflict, report the exact field, the value STATUS records and what was
observed (for example `Branch: feat/7-x` vs current `main`). State what is
needed to resolve it. Never edit STATUS, the issue or the config to make it fit.

## 3. Report

Report the STATUS fields in order: active skill, reload state (done), branch,
active issue, component, stage, status, fix loop, last evidence, pending approval,
environment notes, queue, open questions, exact next action. Keep it short.

- No conflict: end with exactly one
  `Proposed next action: <the STATUS exact next action, as a yes/no question>?`
- Conflict: end with one proposed next action that resolves or escalates the
  conflict. Do not pick a branch, stage or issue yourself.
