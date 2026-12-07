---
name: lockstep-retro
description: Run an issue or milestone retro with at most three lessons, append them to .lockstep/LESSONS.md, and turn a repeated lesson into a concrete check proposal that is not added without the owner's approval. Use when a defect escaped, the owner corrected the agent, the owner asks why something was missed, or a queue/milestone is done.
argument-hint: "[issue ref or milestone]"
---

# Retro

At most three lessons per retro. Request: $ARGUMENTS

## Hard rules

1. **State only.** Write `.lockstep/LESSONS.md` (and STATUS); never edit source,
   tests, config, hooks or skills.
2. **A repeated lesson becomes a proposed check, never an added one.** The owner
   approves the check separately.
3. At most three lessons; bad news first.
4. End with exactly one `Proposed next action:` line.

## 1. When it runs

- An issue retro: a defect escaped review or tests, the owner corrected the
  agent, or the owner asks "why didn't we catch it earlier?".
- A milestone retro: the queue or a milestone is done. Reflect on how
  direction, evidence and iteration shaped the outcome, and what process change
  would help.

## 2. Capture the lessons

Read `.lockstep/LESSONS.md` and `.lockstep/DECISIONS.md` (decisions can explain
a miss). If `LESSONS.md` is missing, create it from
`"${CLAUDE_PLUGIN_ROOT}/templates/lesson.md"` with the header only — do not add
the literal `## L-<n>` placeholder as an entry.

For each lesson (max three), append newest last using the template:

```text
## L-<n> — <YYYY-MM-DD> — <issue ref or milestone>
**Trigger:** escaped defect | owner correction | owner asked | milestone
**What surprised us:** <one line>
**What a check caught:** <one line, or nothing>
**What a check missed:** <one line, or nothing>
**Why we didn't catch it earlier:** <one line>
**Seen before:** <earlier L-ids, or none>
**Proposed check:** <only when this lesson repeats; a test, lint rule, hook or skill rule; added only after owner approval>
```

`L-<n>` is the highest existing id + 1, never reused; the date is
`YYYY-MM-DD`; preserve every existing entry byte for byte.

## 3. Repetition → proposed check

Search the existing lessons (and DECISIONS) for the same surprise or missed
check. When a lesson repeats:

- say which earlier `L-<id>` it repeats (`Seen before`);
- propose one concrete check — a test, lint rule, hook, config change or skill
  rule — with the exact file or command where it would live and why it catches
  this class of miss;
- **do not add it**. The next action is asking the owner to approve the check
  (adding it is a separate build with its own plan and approval).

For a milestone retro the lessons still go to `LESSONS.md`; the narrative
(direction, evidence, iteration) stays in chat, and process changes are proposed
the same way.

## 4. Owner correction

Fix the instance (the state file or the chat artifact just produced), search
everything produced so far for the same mistake, report what was found, and
apply the rule for the rest of the session. A source edit needs its own plan and
approval; a retro never edits source.

## 5. State

Append the lessons, then update `STATUS.md`: `Stage: retro`, `Last evidence`,
`Pending approval` (the proposed check, if any) and `Exact next action`.
