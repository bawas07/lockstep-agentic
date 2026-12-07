---
name: lockstep-split
description: Turn a discussion into self-contained Lockstep issues, one owner approval per created issue. Reads the discussion artifact, drafts issues with components, acceptance checks, dependencies and decisions, then proposes the first issue with its exact tracker path and stops. Use after a discovery discussion, not for implementation review.
argument-hint: "[discussion or discovery path, default .lockstep/DISCUSSION.md]"
---

# Split

Turn discussion into work. Request: $ARGUMENTS

## Hard rules

1. **No writes before approval.** Drafts live in chat; `.lockstep/issues/` is a
   tracker write and is **not** covered by the state-file exception. Each
   created issue needs its own yes.
2. **One issue per approval.** Show the drafts, then propose exactly one issue
   with the exact tracker path and full body. A yes creates exactly that issue;
   it never covers the next.
3. Self-contained issues: component, scope, non-goals, acceptance checks,
   verification, tier, dependencies and the decisions they rely on.
4. End with exactly one `Proposed next action:` line.

## 1. Inputs

Read the discussion or discovery artifact — `.lockstep/DISCUSSION.md` by
default, or the path in the request (including `.lockstep/DISCOVERY.md`). Read `.lockstep/config.json` for components and the
tracker, the referenced `DECISIONS.md` entries, and `templates/issue.md`.

If there is no discussion artifact and no discussion in the request, ask for
one and stop. A new project or large feature needs the discovery interview
first; do not invent requirements.

## 2. Draft

Draft each issue from `templates/issue.md`:

- **Goal** — observable outcome.
- **Component** — one from the config; if unclear, ask.
- **Scope** and **Non-goals**.
- **Acceptance checks** — behaviour → command or reproducible procedure →
  expected result.
- **Verification** — how and where they run.
- **Risk tier** — T1/T2/T3 with the reason.
- **Depends on / related** — issue refs and dependencies, so large work is
  ordered.
- **Decisions** — the `D-<n>` entries it relies on, or `none`.

Split large work into several issues; keep each one independently deliverable.
Do not re-litigate the discussion's decisions.

## 3. Propose, one at a time

For the first draft, use the component's `tracker.kind` adapter:
`trackers/local.md` (local, number/slug), `trackers/github.md` or
`trackers/gitlab.md` (hosted; the server assigns the number). If a hosted
project or the GitLab host is missing, ask the owner for the exact URL first;
never assume it. Show:

- the exact path, for example `.lockstep/issues/open/0001-add-health-endpoint.md`;
- the complete issue body;
- the component and dependencies.

Then stop for approval. On the yes, create exactly that issue through the
tracker adapter. After it is created, propose the next draft the same way.
Never create several issues from one yes.

If the tracker ref, slug or body changed by the time of writing, re-read, redo
the number and re-propose before writing.

## Finish

When the drafts are done (or the owner stops), report what was created, what
remains, and end with one proposed next action.
