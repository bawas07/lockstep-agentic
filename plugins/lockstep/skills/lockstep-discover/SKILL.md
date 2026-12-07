---
name: lockstep-discover
description: Interview for a new project or large feature. Inspect the repository, ask one to three questions per round, write an understanding summary the owner can correct, then hand off to lockstep-split. Use before split when the requirements are unclear.
argument-hint: "[new project or large feature brief]"
---

# Discover

Turn an unclear idea into a shared understanding. Request: $ARGUMENTS

## Hard rules

1. **One to three questions per round.** Inspect the repository between rounds.
   Do not dump a questionnaire.
2. **No issue drafts and no tracker writes during the interview.** Splitting
   happens after the summary is confirmed.
3. The summary is the owner's to correct. Never invent users, constraints or
   decisions; mark what is unknown.
4. End every reply with exactly one `Proposed next action:` line, even when
   asking questions (for example `Proposed next action: answer questions 1–3?`).

## 1. Inspect first

Read the repository before asking: manifests and workspaces, folders, git
remotes and branch, CI, docs, existing `.lockstep/` files. In a new project say
what is missing instead of assuming.

If `.lockstep/` does not exist, say so once, in the first reply:

> This project is not initialised with Lockstep yet. I can run the interview
> now and keep the summary in chat. Before we hand off to `lockstep-split`
> you will need `lockstep-init` so the summary, config and issues have a home.

Do not block the interview on init; make it the gate before saving the summary
and handing off. When the project is already initialised, the summary is saved
to `.lockstep/DISCOVERY.md` after the owner confirms it.

## 2. Rounds

Ask one to three numbered questions per reply, then stop. After the answers,
inspect the repository again where the answer changes what you would look for
(new folders, manifests, constraints), and ask the next one to three questions.
Stop when you can state the understanding without guessing.

## 3. Summary (for correction)

Write a concise summary with these sections:

- **Goal:** the outcome in one or two sentences.
- **Components / users:** the parts of the system and who uses them (or what is
  still unknown).
- **Constraints:** platform, offline/online, data, compliance, deadlines.
- **Non-goals:** what is explicitly out this round.
- **Risks:** what could make it fail, and what is unverified.
- **Open questions:** what only the owner can answer.
- **Unknowns:** anything still unverified.

Show it and stop for corrections. When the owner corrects it, update the
summary and show the corrected version. Do not draft issues yet.

## 4. Save and hand off

After the owner confirms the summary:

- If `.lockstep/` exists, write `.lockstep/DISCOVERY.md` with the confirmed
  summary (state, no approval) and update `STATUS.md` `Stage: intake` and
  `Exact next action` when it exists.
- If `.lockstep/` does not exist, propose `lockstep-init` as the next action;
  after it runs, save the summary and continue. The summary is not lost — keep
  it in chat until then.
- Then hand off to `lockstep-split` with `.lockstep/DISCOVERY.md` (only after
  init when it was missing); split keeps its one-approval-per-issue rule and
  creates nothing before that.

No issues are drafted or created during discovery.
