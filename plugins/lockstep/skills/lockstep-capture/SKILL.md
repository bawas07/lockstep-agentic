---
name: lockstep-capture
description: Capture a decision in .lockstep/DECISIONS.md or an open question in .lockstep/STATUS.md during discussion. Use when the owner says capture, a real decision is made, or before splitting discussion into issues. Writes only Lockstep state files.
argument-hint: "[decision or open question to capture]"
---

# Capture

Writes only under `.lockstep/`. Never touch source files, issues or
`config.json`. This is the entry skill's state exception: capture the decision
now and report it; no plan approval is needed for a state-file write.

## When to capture

- The owner says "capture" or asks to record a decision.
- A real decision was made: an option was chosen, alternatives were rejected,
  and a reason exists.
- Before splitting discussion into issues, or at a stage change.

Do not capture speculation, an undecided question, or a decision whose reason
you would have to invent. Ask instead.

## Decision → `DECISIONS.md`

1. Read `.lockstep/DECISIONS.md`. If it is missing, create it from
   `"${CLAUDE_PLUGIN_ROOT}/templates/decision.md"` (the `# Decisions` header and
   the template text; the first entry is `D-1`).
2. Next id: the highest existing `D-<n>` plus one. Never reuse an id.
3. Date: today as `YYYY-MM-DD`.
4. Write every template field: `**Decision:**`, `**Rejected alternatives:**`,
   `**Why:**`, `**Related:**` (`none` when there is nothing).
5. Append newest last. Preserve every existing entry byte for byte.
6. If the decision, rejected alternatives or reason is genuinely missing, ask
   for it and write nothing yet.

Entry shape:

```text
## D-<n> — <YYYY-MM-DD> — <title>
**Decision:** <what was decided>
**Rejected alternatives:** <options considered and not chosen>
**Why:** <the reasons>
**Related:** <issues, PRs or other decisions, or none>
```

## Open question → `STATUS.md`

1. Read `.lockstep/STATUS.md`. If it is missing, say state is not initialised
   and stop.
2. Change only the `Open questions:` line: add the question, separated by
   `; `, replacing `none`. Skip an exact duplicate. Preserve every other line
   byte for byte.
3. Do not change `Stage`, `Status`, `Exact next action` or any other field for a
   question alone.

## Report

Name the file and id (or the STATUS line) that changed, then end with one
`Proposed next action: <next step, as a yes/no question>?`.
