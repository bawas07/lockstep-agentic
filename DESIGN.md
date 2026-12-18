# Lockstep Agentic design

Status: pre-1.0. The Claude Code plugin and oh-my-pi support are shipped (0.3.0).

**Lockstep Agentic** is a workflow for building software with coding
agents. The human directs and approves; the agent plans, builds, reviews,
verifies and deploys one issue at a time, and stops at every gate for the
human's explicit approval.

**Naming.** The official name is **Lockstep Agentic**: the human and the agent
move together, one step at a time, and neither moves ahead without the other.
The repository is `lockstep-agentic`; the plugin, skills and state folder use
the short name `lockstep` (`/lockstep`, `lockstep-init`, `.lockstep/`).

It combines three sources:

| Source | What Lockstep takes from it |
|---|---|
| [HDAE](https://github.com/gmkurtzer/hdae) | Human owns intent and acceptance; discovery interview; acceptance criteria mapped to verification; coverage check; "found a defect, propose new work"; convergence rules; durable checkpoint and reload after compaction; milestone retrospective; status vocabulary |
| [vflow](https://github.com/dvictor357/vflow) | Risk tiers; blueprint before code; independent artifacts-only reviewer at least as strong as the builder; fix-loop cap; QA with real output; deploy checklist (staging first, rollback plan, post-deploy check); per-task retro where a repeated lesson becomes a real check; enforcement through hooks |
| The author's own flow | Long-running discussion sessions that are later split into issues; issue tracker as the unit of work; plan → build → review → browser/e2e check → MR → merge → next issue; defects become new issues for the right component; explicit approval for every delivery action; knowledge written to a wiki |

Lockstep is meant to be general. Nothing in it assumes a specific tracker,
language, framework, repository layout or deploy target. Projects describe
those through `lockstep-init`.

---

## 1. Principles

1. **The human approves; the agent proposes.** Every consequential action is
   proposed as one clear next step and waits for an explicit yes.
2. **Approval is never standing.** A yes covers exactly one action. The next
   action is a new proposal. There is no batch or delegated approval.
3. **Issues are the unit of work.** Every piece of work maps to one issue in the
   project's tracker, written in a fixed shape with acceptance checks.
4. **Prove by running.** A claim names the command that ran after the last edit
   and its real output. "It should work" is not evidence.
5. **Independent review.** The reviewer is a fresh agent that sees only
   artifacts (issue, plan, diff, checks), never the conversation.
6. **State lives in files, not in chat.** Anything needed to resume is written
   down at every stage change, so compaction or a new session loses nothing.
7. **Scale the depth, never skip the step.** Risk tier decides how deep each
   step goes. A one-line fix still gets a plan, a review and verification.
8. **Lessons become checks.** A lesson seen twice turns into a test, lint rule,
   hook or skill rule, with the human's approval.
9. **Smallest change that fully solves the issue.** Follow the repository's own
   conventions.

## 2. Roles

- **Owner**: the human. Owns intent, architecture, priorities, acceptance, and
  every approval.
- **Builder**: the agent doing the work in the main session.
- **Reviewer**: a separate fresh agent, artifacts only, read-only.

---

## 3. Lifecycle

```mermaid
flowchart TD
    A([New project]) --> INIT["lockstep-init<br/>detect repo, ask: components,<br/>tracker, checks, delivery, deploy, tools"]
    INIT -->|owner approves config| CFG[(".lockstep/<br/>config, then STATUS · DECISIONS · LESSONS<br/>as later stages write them")]

    CFG --> S([Session start / resume])
    S --> RES["lockstep-resume<br/>reload skills + config + STATUS"]
    RES --> Q{"Owner message:<br/>question or work?"}

    Q -->|question / discussion| D["Discuss<br/>answer from evidence, no edits"]
    D --> CAP["lockstep-capture<br/>decisions → DECISIONS.md<br/>open questions → STATUS.md"]
    CAP --> Q

    Q -->|split this into work| SPLIT["lockstep-split<br/>draft issues: goal, scope, non-goals,<br/>acceptance checks, component"]
    SPLIT --> APS{{"✋ approve each issue"}}
    APS --> TRK[("Tracker<br/>git host / third party / local folder")]

    Q -->|next issue / work on #N| LOOP[["Issue loop (section 4)"]]
    TRK --> LOOP
    LOOP --> MORE{"Queue empty or<br/>milestone reached?"}
    MORE -->|no| Q
    MORE -->|yes| MRETRO["Milestone retro"]
    MRETRO --> Q
```

## 4. Issue loop

```mermaid
flowchart TD
    I([Pick issue]) --> T["Intake<br/>read issue + code, assign risk tier"]
    T --> P["Plan<br/>context, bug before/after, approach,<br/>scope, acceptance checks, risks, decisions"]
    P --> AP1{{"✋ approve plan"}}
    AP1 -->|change| P
    AP1 -->|yes| B["Build<br/>implement → run → observe → fix"]

    B --> FL{"Checks pass?"}
    FL -->|no, max 3 loops| B
    FL -->|still failing after 3| STOP["Stop and report"]
    STOP --> AP0{{"✋ owner decides"}}

    FL -->|yes| R["Review<br/>fresh subagent, artifacts only<br/>→ must-fix / should-fix"]
    R --> RF{"Must-fix?"}
    RF -->|yes| B
    RF -->|no| V["Verify<br/>component checks, real output"]
    V -->|fail| B

    V -->|pass| FOUND{"Found unrelated defect?"}
    FOUND -->|yes| NEWI["Draft new issue + component"]
    NEWI --> AP2{{"✋ create issue?"}}
    AP2 --> DEP
    FOUND -->|no| DEP

    DEP["Deploy: checklist<br/>reviewed + committed, clean tree,<br/>review + QA attached, rollback plan"]
    DEP --> AP4{{"✋ push + MR/PR?<br/>commits, changed files, remote shown"}} --> PIPE["Pipeline"] --> AP5{{"✋ merge?"}}
    AP5 --> ENV{"Deploy target configured<br/>or owner asked to ship?"}
    ENV -->|no| AP6
    ENV -->|yes| STG["Staging / preview first"]
    STG --> AP8{{"✋ deploy to production?"}}
    AP8 --> POST["Post-deploy check<br/>smoke, logs, key metric"]
    POST -->|broken| RB{{"✋ roll back first, then diagnose"}}
    RB --> B
    POST -->|ok| AP6{{"✋ close issue / delete branch?"}}

    AP6 --> RT{"Retro trigger?"}
    RT -->|yes| RETRO["Issue retro → LESSONS.md"]
    RETRO --> KN
    RT -->|no| KN["Knowledge sink (optional)"]
    KN --> DONE([Next issue])
```

### 4.1 Intake

- Decide whether the message is a **question** (answer from evidence, no
  edits) or **work** (enter the loop).
- Read the issue, the code it touches, repository instructions and the newest
  similar change.
- Assign a **risk tier**:

| Tier | Definition | Plan | Review |
|---|---|---|---|
| T1 | ≤ `limits.t1_max_changed_lines` (default 50) changed lines, one component, nothing in the T2 list | Short plan (a plan file under `.lockstep/plans/` plus the chat message), with plan critique | One reviewer, general lens |
| T2 | Auth, money, data loss, migrations, external calls, concurrency, public API, deploy/CI files, or more than the T1 limit | Plan written into the issue, with plan critique | One reviewer with risk checklists (security, edge cases, concurrency, data, API surface) |
| T3 | Cross-cutting, hard to reverse, or two defensible designs | Plan in the issue, plan critique, design choices put to the owner | Two independent reviewers; findings must be reproduced by a run |

- If the real touch points turn out to be more than twice what was probed,
  stop and tell the owner before continuing.

### 4.2 Plan

The plan always opens with **Context** in plain prose: the first sentence names
the kind of work (bug, feature, refactor, chore, docs) and says why it exists,
where it came from, what exists today, and the risk tier. Then: **Bug
before/after** (the repro command with its real output, or `not run`; `none` for
a feature), **Approach** grouped by area with the file or area, change and
proving check for every step, **Critical files**, **Scope** with **In** and
**Not in scope**, **Acceptance checks** (behaviour → command → expected result),
**Verification**, **Risks and rollback**, **Decisions for you**, and the
**Stopping point**. Its depth follows the tier. For every tier, T1 included, a
fresh critic subagent reviews the plan (artifacts only) before it goes to the
owner; the critique is shorter for T1. Real design forks go to the owner as a
short list with a recommendation. The final message is the complete current
plan, with the critique as one status line; a "what changed" list never replaces
it.

The draft lives at `.lockstep/plans/<issue>-<slug>.md` until approval, so the
critic receives a path, not the conversation.

**✋ The owner approves the plan.** A later change to scope, approach,
dependencies or API contract goes back to the owner.

### 4.3 Build

The inner loop is `implement → run → observe → diagnose → revise → verify`.

Convergence rules:

- Never repeat an unchanged attempt. Every retry changes a hypothesis, input,
  implementation, environment or diagnostic, and says why.
- **Fix-loop cap** (`limits.max_fix_loops`, default 3). Loop 1: fix normally.
  Loop 2: write down what was tried, re-read the original error, change method.
  Loop 3: only with new evidence. Then stop and report what failed, what was
  tried, the remaining options and a recommendation.
- Also stop when a decision, credential, permission or dependency is missing,
  or when the remaining options would widen scope. Difficulty alone is not a
  reason to stop.
- New behaviour gets tests. A bug fix gets a failing test first.

### 4.4 Review

- A **fresh subagent**: not a fork, not a continuation of an earlier reviewer.
- **Artifacts only**: issue, approved plan, diff or commit range, acceptance
  commands, tier, output path. No conversation, no builder explanation.
- **Read-only**: the reviewer has `Read`, `Glob` and `Grep` only (no Bash). It
  reads, searches and inspects files. The `lockstep-review` skill runs the
  acceptance commands and records their real output in the brief. The reviewer
  never edits, commits, pushes or contacts anyone.
- **Strength**: a model at least as strong as the builder's, never a fast or
  flash model. Ranking and forbidden models are set in config (see 6.6) so it
  works across providers. Effort cannot be set on a subagent: the report
  records `effort: model default (not settable)`, and when that is below
  `review.minEffort` the owner is asked.
- Output: findings with `file:line`, a concrete scenario, a suggested fix and a
  bucket: **must-fix** or **should-fix**. Each finding is verified against the
  real file before the builder acts on it.
- Before the first fix, the builder presents a **full Markdown fix plan** in the
  same shape as the approved plan: Context (what was reviewed, the round, the
  finding counts, the plan), Approach for every must-fix/should-fix plus tests,
  docs and verification (file or area, change, proving check), Bug before/after
  with the real output or `not run`, Critical files, Scope with In/Not in scope
  (accepted or deferred follow-up), Acceptance checks, Verification, Risks and
  rollback, Decisions for you, and Stopping point. A "what changed after the
  review" summary never replaces it.
- Must-fix findings go back to Build and count toward the fix-loop cap. A
  should-fix finding is fixed or explicitly accepted by the owner.

### 4.5 Verify

Run the **component's configured checks** with real output: build, lint or
typecheck, tests, and where configured e2e and browser checks. Exercise the
real behaviour once (run the CLI, walk the UI flow, call the API, read back the
written data). Report tested versus untested, bad news first, and write the
report to `.lockstep/verify/<issue>.md`. Anything that could not be run is
reported as **not run**, never as passed. A failed check returns to build and
counts toward `limits.max_fix_loops`; the count lives in STATUS's `Fix loop:`.

### 4.6 Defects found along the way

An out-of-scope defect is never fixed silently. Record the reproduction,
impact and which **component** it belongs to, then draft a new issue (or
propose splitting a large one). **✋ The owner approves creating it.** If it
blocks the current issue, the current issue is marked blocked, not passed.

### 4.7 Deploy

Modelled on `vflow-deploy`. The checklist is shown to the owner first:

- [ ] Only reviewed, committed code; working tree clean and equal to what was reviewed.
- [ ] Review result and verification report attached.
- [ ] Rollback plan in one line: exact command, what it undoes, how long.
- [ ] Data changes go expand → migrate → contract across separate releases;
      backfills are idempotent with a dry run. Agents never run migrations
      against shared or production stores.
- [ ] Staging or preview first, with its URL or output shown.
- [ ] Post-deploy check defined: smoke test against the real target, logs, one key metric.

Commits are not a gate (owner decision, #33): reviewed work is committed
without a separate approval, and the push proposal lists the commits, the
changed files and the target remote URL, calling out any secret-named file.
Then, each as a separate approval: **✋ push + open MR/PR**,
pipeline, **✋ merge**, and only when a deploy target is configured or the
owner asks to ship: **✋ staging**, **✋ production deploy**, then the read-only
post-deploy check. If it
is broken: **✋ roll back or switch the flag off first**, then diagnose.
Finally **✋ close the issue / delete the branch**.

### 4.8 Retro

Two levels.

**Issue retro** runs only when triggered: a defect escaped review or tests, the
owner corrected the agent, or the owner asks ("why didn't we catch it
earlier?"). At most three lessons: what surprised us, what a check caught,
what a check missed. Written to `LESSONS.md`.

**Milestone retro** runs when the queue or a milestone is done: how direction,
evidence and iteration shaped the outcome, and what to change in the process.

**Lessons become checks.** When a lesson repeats, the agent proposes a concrete
check (test, lint rule, hook, config change or skill rule). **✋ The owner
approves** before it is added.

**When the owner corrects the agent**: fix the instance, search everything
produced so far for the same mistake, report what was found, apply the rule for
the rest of the session.

### 4.9 Knowledge sink (optional)

If configured (for example an existing wiki or `docs/`), record what was
learned that the codebase does not already say. Skipped when none is set.

### 4.10 Status vocabulary

- **Passed**: every required check ran and succeeded.
- **Failed**: at least one required check ran and failed.
- **Blocked**: a missing decision, permission or dependency prevents progress.
- **Partial**: useful progress, but the issue is still open.
- **Not run**: verification has not happened.
- **Done**: passed, delivered and closed with the owner's approval.

Time spent, code volume or near-success never makes an issue done.

---

## 5. Discussion, capture and split

The owner often works in one long session: talk first, decide, then split into
work.

- **Capture** (`lockstep-capture`): whenever something is decided, append it to
  `DECISIONS.md` (date, decision, rejected alternatives, why). Open questions go
  to `STATUS.md`. The agent captures automatically at natural points and when
  the owner says "capture".
  - Newest last; id `D-<max+1>`; the date is `YYYY-MM-DD`; every template field,
    including `Related: none`; prior entries are preserved byte for byte.
  - Open questions change only the `Open questions:` line in STATUS and are
    deduplicated.
  - Capture writes only under `.lockstep/`, never source files, and needs no
    plan approval. If the decision, alternatives or reason is missing, ask
    instead of inventing it.
- **Split** (`lockstep-split`): turn the discussion into issues. Each issue is
  self-contained (section 7.2), names its component, and links the decisions it
  depends on. Large work is split into several issues with dependencies noted.
  **✋ The owner approves each issue** before it is created in the tracker.
- **Discovery interview** (`lockstep-discover`, from HDAE), for new projects or
  large features: one to three questions at a time, inspect the repo between
  rounds, summarise the understanding and let the owner correct it before
  splitting. The confirmed summary lives at `.lockstep/DISCOVERY.md` when the
  project has state; without `.lockstep/` it stays in chat and init is proposed
  before the handoff to split.

## 6. Configuration and `lockstep-init`

### 6.1 What init does

`lockstep-init` runs once per project and again whenever the owner wants to
change settings. It **inspects first** (package files, folders, git remotes,
CI files, existing docs and wiki) and only asks what it cannot detect. It
shows the full resulting config and **✋ asks for approval before writing
anything**.

Questions, in order:

0. **State**: commit `.lockstep/` (shared with everyone on the repo) or
   gitignore it (private to this machine). No default; the owner chooses.
1. **Components**: confirm the detected list. Name, path or repository, type
   (api, web, mobile, cli, library, infra, other).
2. **Tracker** per component: kind and location. For a local folder: committed
   or gitignored.
3. **Checks** per component: build, lint, typecheck, test, e2e, browser check.
   Proposed from what was detected; the owner confirms.
4. **Delivery**: base branch, branch naming, MR/PR style, merge style
   (squash/merge/rebase), whether the pipeline must pass before merge.
5. **Deploy** per component: none, or environments (staging, production),
   deploy command or pipeline, rollback command, post-deploy check.
6. **Knowledge sink**: none, wiki path, or docs path.
7. **Agents**: Claude Code, oh-my-pi, or both. The Claude Code plugin is
   installed separately (`/plugin marketplace add` + `/plugin install` in the
   README); selecting oh-my-pi makes `lockstep-init` install the marketplace
   skills, the guard extension and the agents.
8. **Reviewer strength**: which models count as strong enough to review.

### 6.2 Files

```text
<project>/.lockstep/
  config.json        project configuration (written by lockstep-init)
  STATUS.md          current checkpoint; written by verify, deploy, retro and
                     discover; a missing file means "no saved state" (creation
                     policy is open, tracked in a follow-up)
  DECISIONS.md       decision log (written by lockstep-capture)
  LESSONS.md         retro lessons (written by lockstep-retro)
  issues/            only when the tracker is "local"
    open/<n>-<slug>.md
    closed/<n>-<slug>.md
  plans/            draft plans used for the plan critique (state, before approval)
  DISCOVERY.md      confirmed discovery summary (state)
  DISCUSSION.md     default input of lockstep-split; the owner or the session
                    saves a discussion there (no skill writes it today)
  reviews/<issue>/  review-<n>.md, review-<n>-brief.md, review-<n>-diff.patch (state)
  verify/           verification reports (state)

~/.config/lockstep/config.json        per-user guard preferences and switches
                                      ($XDG_CONFIG_HOME is respected)
```

Whether the whole folder (state and local issues) is committed or gitignored is
asked during init and stored in `config.json`; init writes the matching
`.gitignore` entries.

The user config is the only place that may relax the guard (`secrets.homeExempt`,
`optionalInstalls.enabled` and the #33 switches `downloads`, `remote`,
`pipedShell`, globally or per project root). It is per-user, never committed,
and the guard asks before anything writes it; a project config cannot change
those preferences, so a committed file cannot weaken another user's guard.

### 6.3 Config sketch

```json
{
  "schemaVersion": 1,
  "state": { "dir": ".lockstep", "commit": true },
  "components": [
    {
      "name": "api",
      "path": "backend",
      "type": "api",
      "tracker": { "kind": "gitlab", "project": "group/api" },
      "checks": {
        "build": "npm run build",
        "lint": "npm run lint",
        "test": "npm test",
        "e2e": "npm run test:e2e"
      },
      "deploy": {
        "environments": ["staging", "production"],
        "command": "pipeline",
        "rollback": "git revert <merge-commit> && pipeline",
        "postCheck": "curl -fsS https://staging.example.com/health"
      }
    },
    {
      "name": "web",
      "repository": "https://gitlab.example.com/group/web.git",
      "type": "web",
      "tracker": { "kind": "local", "path": ".lockstep/issues", "commit": false },
      "checks": { "build": "npm run build", "test": "npm test", "browser": true },
      "deploy": null
    }
  ],
  "delivery": {
    "baseBranch": "develop",
    "branchPattern": "{type}/{issue}-{slug}",
    "prStyle": "ready",
    "mergeStyle": "squash",
    "requirePipeline": false
  },
  "knowledge": { "kind": "wiki", "path": ".wiki" },
  "limits": { "t1_max_changed_lines": 50, "max_fix_loops": 3 },
  "review": {
    "minEffort": "high",
    "forbidden": ["*-flash", "*haiku*", "fast"],
    "rank": ["sonnet", "opus"]
  },
  "agents": { "claude": true, "pi": true }
}
```

Each component uses exactly one of `path` (inside this project) or
`repository` (another repository or a URL). A `local` tracker records its folder
`path` and whether that folder is `commit`ted; hosted trackers record `project`.
`delivery.prStyle` is `draft` or `ready`.

The user config holds only the guard preferences:

```json
{
  "schemaVersion": 1,
  "guard": {
    "secrets": { "homeExempt": ["~/.ssh/config", "~/.ssh/known_hosts*"] },
    "optionalInstalls": { "enabled": true },
    "downloads": "ask",
    "remote": "ask",
    "pipedShell": "ask",
    "projects": {
      "/home/me/code/app": { "downloads": "allow" }
    }
  }
}
```

Each switch is `ask` or `allow`. Defaults (0.2.0, #40): `downloads` `allow`,
`remote` and `pipedShell` `ask`. A `projects` entry is keyed by an
absolute folder and applies only when Claude Code starts in exactly that folder
(`CLAUDE_PROJECT_DIR`, symlinks resolved; no parent or subfolder matching, and
the agent's own `cd` never changes it). Resolution: project entry, then the
global value, then the shipped default. An invalid file is ignored with a
warning, so every switch takes its shipped default (a user's `downloads: ask`
is lost until the file is fixed: known risk). `optionalInstalls.enabled: false` keeps letting those
commands pass; otherwise they follow `downloads`.

### 6.4 Components

A component is any part of the project with its own tracker location, checks
or deploy target. A single app has one. A fullstack monorepo, a multi-repo
system or a project with infra code has several. Defects, issues and
verification always name their component.

### 6.5 Trackers

Lockstep uses a small set of tracker operations:

| Operation | Purpose |
|---|---|
| `list` | Show the open queue, with filters |
| `read` | Read one issue with comments |
| `create` | Create an issue from the template |
| `comment` | Add a progress or evidence comment |
| `update` | Change labels, status, assignee or body |
| `close` | Close with a final comment |
| `link` | Link an issue to an MR/PR or another issue |

Each tracker is an **adapter**: one Markdown file explaining how to perform
those operations with that tracker's CLI or MCP tools, plus how issue numbers
and links look. Adding a tracker means adding one file.

The local adapter (`trackers/local.md`) keeps issues as
`<tracker path>/open/NNNN-<slug>.md` and `<tracker path>/closed/NNNN-<slug>.md`.
`NNNN` is the highest numeric prefix across both folders plus one, zero-padded
to four digits; `<slug>` is a lowercase ASCII kebab from the title, max 50
characters. A local-only `## Meta` section holds `Status`, `Labels` and
`Assignee`; comments append under `## Comments`; links append under `## Links`.
List and read are free; create, comment, update, close and link show the exact
path and content (or diff) and wait for the owner's yes. Close appends a final
comment, sets `Status: closed`, then moves the file to `closed/`.

Adapters: `local` (folder), `github` (`gh`), `gitlab` (`glab`). Asana (MCP) and
Jira (MCP or CLI) are planned: the config validator and `lockstep-init` accept
`asana` and `jira`, but no adapter exists yet. A hosted project must be named by the owner (a
repository or project URL, host included); the adapters never assume a remote or
`gitlab.com`. Read operations need no approval. `create`,
`comment`, `update`, `close` and `link` are external actions and need **✋
approval** (local-folder writes are still proposed first).

### 6.6 Reviewer strength across providers

vflow ranks models inside one family. Lockstep's owner uses Claude in Claude
Code and other providers in oh-my-pi, so the config holds a simple rule set: a
minimum effort, a list of forbidden patterns (fast or flash models), and an
ordered rank of acceptable reviewer models. If no available model qualifies,
the agent asks the owner to arrange the review instead of passing the gate.

---

## 7. State and resume

### 7.1 STATUS.md

The entry skill's rule is to update it at every stage change and before any
stop. Today the skills that write it are verify, deploy, retro and discover;
plan, review, split and init do not. Shape:

```text
Active skill: lockstep
Reload after context shift: required
Branch: <current git branch>
Active issue: <tracker ref> — <title>
Component: <name>
Stage: intake | plan | build | review | verify | deploy | retro
Status: passed | failed | blocked | partial | not run
Fix loop: <n>/<max>
Last evidence: <commands and observed results>
Pending approval: <the one action waiting for the owner, or none>
Environment notes: <owner-reported state: VPN on, stack up, signed in as admin>
Queue: <next issues in order>
Open questions: <items or none>
Exact next action: <one resumable action>
```

### 7.2 Issue template

The same body regardless of tracker:

```markdown
## Goal
## Component
## Scope
## Non-goals
## Acceptance checks
- <behaviour> → `<command or procedure>` → <expected result>
## Verification
## Risk tier
## Depends on / related
## Decisions
<links to DECISIONS.md entries>
```

Evidence and review results are added as comments on the issue as work
progresses.

### 7.3 Resume protocol (`lockstep-resume`)

Resume is read-only. It reloads repository instructions, `config.json`,
`STATUS.md`, the referenced `DECISIONS.md` entries and git state; it reconciles
the STATUS branch with `git branch --show-current`, the component with the
config, and (for a local tracker) the issue file, its title and its open/closed
state with the stage. A missing or malformed field, a detached HEAD, a missing
branch or issue, or a disagreement is reported as a conflict; the agent never
edits state or chooses a value to make it fit. Hosted MR/PR and pipeline state are read through the installed
`trackers/github.md` or `trackers/gitlab.md`; if the adapter or auth is
unavailable, report `not checked` with the reason.

At session start and after compaction, interruption or handoff:

1. The `lockstep` entry skill is already loaded by the SessionStart hook (or the
   `AGENTS.md` fallback block); `lockstep-resume` does the remaining steps.
2. Reload repository instructions and `.lockstep/config.json`.
3. Read `STATUS.md` and the relevant `DECISIONS.md` entries.
4. Check the tracker and git state for the active issue (branch, MR/PR,
   pipeline).
5. If anything disagrees with `STATUS.md`, tell the owner instead of choosing.
6. Tell the owner where things stand and the exact next action, and wait.

### 7.4 Keeping the main session light

Heavy work runs in subagents that return summaries only: reviews, plan
critiques, long investigations, e2e runs. The main session stays the place
for discussion and approvals, so it fills up more slowly.

---

## 8. Hard approval and the guard

### 8.1 Actions that always need approval (gates)

Push, open or update an MR/PR, merge, create/update/close an issue, comment on
a tracker, deploy (any environment), rollback, publish, and any message to an
external service.

Not gates (owner decision, #33): commits (approval happens at push), and the
work of implementation itself. Commands on remote machines and code piped into
a shell ask by default through the guard's switches (8.2); downloads and
installs pass by default since 0.2.0 (#40). The owner can change each switch
per user or per project. The
agent does not ask again in chat for anything the guard lets through.

The agent always ends its turn with **one proposed next action**, so the
approval is a one-word reply.

### 8.2 Guard

A rule set enforced outside the prompt (`plugins/lockstep/guard/`). It is a
**best-effort safety net**, not a complete wall: the real approval comes from
the workflow (one proposed action, then the owner's yes) and Claude Code's own
permission prompts. The guard catches the common and the obvious, and asks or
denies when it is unsure.

1. **Deny** reading, printing, writing or committing secrets (`.env*` except
   example files, keys, credential files under `~`, configurable globs in
   `rules.json`). Locked.
2. **Ask** in five categories (#33). Every ask in `rules.json`/`core.mjs`
   belongs to exactly one; `tests/guard-gates.test.mjs` checks the mapping.

   | Category | Switch | What |
   |---|---|---|
   | gate | locked | `git push`/`send-pack`/`send-email`/`subtree push`, gh/glab/hub writes and `gh api` writes, MCP tools with a write verb, publish (`npm publish` and its account verbs, `pnpm`/`yarn`/`bun`/`uv`/`poetry`/`cargo`/`deno publish`, `yarn npm publish`, `gem push`, `twine`, `python -m twine`), `vercel`, `semantic-release`, `release-it`, `gh-pages`, `surge`, `np`, `vsce`/`ovsx`/`jsr`/`hatch`/`flit`/`pdm publish`, `maturin publish|upload`, `nx release`, deploy commands, `deploy*`/`release*`/`publish*` package scripts, and HTTP clients that send data or read options the guard cannot see (curl `-X POST`/`-d`/`-F`/`-T`/`-K`/`--json`/`--config`/`--variable`/`--expand-*`/`--mail-*`, `smtp://`; wget `--post-*`/`--body-*`/`--method`/`-e`/`--config`; HTTPie/xh methods, data items and a body on stdin; unquoted `$OPTS` or `"$@"`; unambiguous long-option prefixes such as `--post-d`; `CURL_HOME`/`WGETRC`/`HOME`/`XDG_CONFIG_HOME` set on the command) |
   | integrity | locked | writes to Claude settings, git config/hooks and the user guard config (ask) or the installed plugin (deny); `claude plugin`/`mcp`/`config` changes and nested agents; `PublishPlugin`, `RemoteTrigger`; every PowerShell command and `pwsh`/`powershell`/`cmd`; `ftp`/`lftp` (they run `!cmd` from their input); `socat` with `EXEC:`/`SYSTEM:`; `nc`/`ncat` `-e`/`-c`/`--exec`/`--sh-exec`/`--lua-exec`; `sftp -b`/`-D` or sftp reading its stdin; socat `SHELL:` or an address decided at run time; `RSYNC_RSH=` on rsync; `mosh --ssh`/`--client`; git `clone -c`/`--config` with a key that runs commands, `clone`/`init --template`, `protocol.allow`/`protocol.*.allow`, `GIT_ALLOW_PROTOCOL`, an `ext::` remote; git config that runs commands, `GIT_*` env, `--upload-pack`/`--receive-pack`/`--exec`; ssh/autossh/scp/sftp/ssh-copy-id `-o ProxyCommand|LocalCommand|PermitLocalCommand|KnownHostsCommand|PKCS11Provider|SecurityKeyProvider` or an `-o` value decided at run time, `-F`, ssh `-I`, scp/sftp `-S` (also inside short-option clusters such as `-qF`), `rsync -e`; git options in any spelling git accepts (clusters `-ix`, prefixes `--upload-pa=`, `--exe`, `clone -u`); a command name, subcommand, `-c` script or xargs/find command decided at run time |
   | downloads | `downloads` | `curl`/`wget`/HTTPie/xh without data, `npx`/`pnpx`/`bunx`/`uvx`, every install verb, `python -m pip install`, `git clone`/`fetch`/`pull`/`ls-remote`, `git submodule update/add/sync`, `git remote update`, `gh repo clone`/`run download`/`release download`, `docker`/`podman` (compose) `pull`, `helm pull`/`repo add|update|remove`, the `optionalInstalls` commands |
   | remote | `remote` | `ssh`, `autossh`, `mosh`, `ssh-copy-id`, `scp`, `sftp`, `nc`/`ncat`/`netcat`, `socat`, `telnet`, `mail`/`mailx`/`sendmail`, `rclone`, `rsync` to a host, `/dev/tcp` redirects, `openssl s_client`, `docker`/`podman login`, curl to a non-HTTP scheme (`telnet://`, `dict://`, `gopher://`, `ldap://` ...) |
   | pipedShell | `pipedShell` | code piped into a shell (`… \| sh`), `bash`/`source` from a process substitution, a script path decided at run time, `bash -s < file` |

   A switched-off category adds nothing and the analysis continues, so it never
   hides a gate in the same command (`npx vercel --prod`, `npx x && git push`,
   `git fetch --upload-pack=…` still ask). Package runners (`npx`, `npm exec`,
   `pnpm dlx`, `uv tool run`, `pipx run` ...) have their target normalised
   (`vercel@latest`, `@scope/pkg@1`, `twine==5`, quoted names, `cross-env A=1`,
   `deno run npm:<pkg>`, `-c`/`--call` anywhere among the runner's options,
   and a small package→binary alias map in `rules.json` such as
   `netlify-cli` → `netlify`; a target decided at run time asks; under xargs a
   runner with a fixed target is analysed normally) and command carriers
   (`git rebase -x`, `bisect run`, `submodule foreach`, `difftool -x`,
   `filter-branch --*-filter`/`--setup`) have their command analysed like
   `bash -c`. xargs looks through wrappers (`xargs env git`).
   Writes to the installed Lockstep plugin (under `~/.claude/plugins`) are
   denied, so the guard cannot be edited away by the agent. A development
   checkout loaded with `claude --plugin-dir` is not under that folder and is
   deliberately unprotected, so it stays editable (owner decision 2026-12-10).
   The owner also wants a normal install to ask instead of deny, so a change
   needs approval but is possible; that is a code change, tracked separately.
   Writes to the per-user guard preferences
   (`~/.config/lockstep/config.json`, `$XDG_CONFIG_HOME` respected) ask, so the
   agent can only relax the guard with the owner's approval. Commands that print
   tokens (`gh auth token`, `git credential fill`,
   `gcloud auth print-access-token`, ...) are denied.
3. **Fail closed** wherever the agent allows it: a crash, bad input, a missing
   `node` or a decision that takes too long is denied.

Owner decisions (issue #3): WebFetch is allowed because it only reads; loading
a secret into a program is allowed (`--env-file`, `dotenv -e`,
`docker build --secret src=`) while reading or printing it stays denied; the git
`pre-push` hook is offered later by `lockstep-init` (#5).

Owner decision (issue #33, 2026-12-08): HTTP requests to the local machine
are fine for every method. curl, wget, HTTPie and xh get no decision from the
HTTP rules (neither the "sends data" gate nor the downloads switch) when every
URL operand is loopback: `localhost`, `*.localhost`, `127.0.0.0/8`, `[::1]`,
`0.0.0.0`, with optional `http`/`https`, port, path and userinfo (the host is
what follows the last `@` of the authority, so `http://localhost@evil.com` is
`evil.com`), and HTTPie/xh `:port/path` (not `://`). Not exempt: any other URL
in the same command, a URL whose authority is decided at run time, with a glob,
a brace, a backslash or a trailing dot (`localhost.`), unquoted `$OPTS` or
`"$@"`, and a dynamic port (`localhost:$PORT`; the dynamic part could inject
`@host`). A dynamic path, query or fragment is exempt only when the static
prefix already ends the authority with `/`, `?` or `#`. A static assignment of
a literal URL earlier in the command may resolve a variable in a URL operand,
including inside a command substitution; control flow disables that resolution,
and an unresolved unquoted variable never gets the exemption. Also not exempt:
`-x`/`--proxy*`/`--preproxy`/`--socks*`, `--resolve`, `--connect-to`,
`--unix-socket`, `-K`/`--config`, `--doh-url`/`--dns-servers`,
`--expand-*`/`--variable`/`--proto-redir`, wget `-e`/`--execute`/`--config`/`-i`,
`*_proxy`/`*_PROXY`/`ALL_PROXY` or
`CURL_HOME`/`WGETRC`/`SYSTEM_WGETRC`/`HOME`/`XDG_CONFIG_HOME` set on the command
or earlier in the same line (`export`, `declare -x`, `set`), redirects
(`curl -L`/`--location`/`--location-trusted`, HTTPie/xh `--follow`, wget
`-r`/`-H`/`-p`/`-m`; they stay downloads when no data is sent), other schemes
(`file://`, `telnet://` ... keep their rules), encoded or numeric hosts
(`local%68ost`, `2130706433`). For HTTPie/xh a leading alphabetic positional is
the method, exactly one URL may follow it, every later positional must be a
request item, and an option the guard does not know means no exemption. Secret
checks are unchanged and also cover `curl -F 'a=<.env'`. Limits: for curl/wget
an option the guard does not know is read as taking no value, so a following
word is checked as a URL (only ever making the exemption fail); a proxy set in
`~/.curlrc` is not seen; a local service can itself forward the request.

Owner decisions (issue #33, 2026-12-08), replacing the #3 decisions "every
install asks", "local `git merge` asks" and "network downloads ask": the guard
asks only at gates; implementation runs without Lockstep prompts. Commit does
not ask (approval at push). Remote machines and piped shell code ask by default
and are switchable (vflow model); downloads were switchable and asked by default
until 0.2.0, when the owner (#40, 2026-12-10) made `downloads` default to
`allow` because it interrupted ordinary work (`npx eslint`, `npm install`,
`git fetch`); gates, integrity and secrets are
locked. Inline interpreter code, awk/sed command execution, shell scripts named
on disk and local history edits (`commit`, `merge`, `rebase`, `cherry-pick`,
`filter-branch` ...) no longer ask. PowerShell keeps asking (parsing it with
shell rules would break the secret denies). HTTP clients that send data are
gates.

Owner preference: `secrets.homeExempt` in the rules lists home paths that are
not secret for this user, for example `~/.ssh/config` and `~/.ssh/known_hosts`.
It is empty by default (everything under `~/.ssh` is denied); `lockstep-init`
(#5) asks about it.

Owner preference: `optionalInstalls` in the rules lists commands that download
dependencies a project already declares (`go mod download`/`tidy`,
`terraform init`, `helm dependency update`, `git lfs pull`, `claude update`).
They follow the `downloads` switch; an existing `enabled: false` still lets
them pass. `lockstep-init` no longer asks about it (#33).

How it works on Claude Code (behaviour verified on 2.1.319):

- A `PreToolUse` hook for Bash, Monitor, PowerShell, the file tools, Grep,
  `PublishPlugin`, `RemoteTrigger` and MCP tools.
- **Deny** = reason on stderr and exit 2. **Ask** = one JSON decision on
  stdout. **Allow** = no output, because a hook "allow" would skip the user's
  own permission prompts.
- An `ask` prompts (Yes / No only) in every interactive permission mode,
  including bypassPermissions and auto, and becomes a denial in `-p` mode.
- The decision runs in a worker thread with a 10-second watchdog that denies
  (Claude Code's own hook timeout is 30 seconds).
- The hook command ends with a fallback that blocks with "Lockstep guard
  failed to run" when `node` cannot start.

Implementations share one rules file:

| Agent | Mechanism |
|---|---|
| Claude Code | `PreToolUse` hook in the plugin's `hooks.json` |
| oh-my-pi | An oh-my-pi extension that intercepts tool calls |
| Any | Optional git `pre-push` hook, offered by `lockstep-init` |

**Limits**, documented rather than hidden:

- The guard reads command text; it does not run it. It follows chains,
  grouping, `bash -c`, here-docs fed to a shell, `$(...)`, `eval`, `xargs`,
  `find -exec`, wrappers such as `env`/`sudo`/`timeout`, and git global
  options, `${...}` operands, unquoted here-doc bodies, `$'...'` escapes and
  brace expansion. Globs that could name a secret are checked against known
  secret names and against the files on disk. When the command name or a
  git/gh/glab subcommand is decided at run time (variables, globs, aliases), it
  asks.
- A secret named only through a variable (`f=.env; cat $f`) is not seen.
- A recursive search such as `grep -r KEY .` reads a `.env` file that is not
  gitignored; the guard only sees the folder, not the files inside it.
- PowerShell is not parsed; every PowerShell command asks.
- Inline interpreter code (`python -c`, `node -e`, awk and sed programs) is
  checked only for secret files it names, with patterns that obfuscated code
  can avoid (`open(".e" + "nv")`). Since #33 the guard is **not a boundary** for
  code it cannot see: `python3 -c 'import subprocess…'`, `bash script.sh` or a
  piped script (with `pipedShell: allow`) can push or publish without a
  Lockstep prompt. The gates in the workflow (one proposed action, the owner's
  yes) and Claude Code's own permissions remain the real approval.
- Commands that run other programs by name are followed for the common runners
  (`uv run`, `poetry run`, `pnpm exec`, `nix-shell --run`, `tmux`, `docker exec`,
  `at`, `strace`, ...); unknown runners are not (`nodemon --exec`,
  `concurrently "..."`, `expect -c`).
- `printenv` and `env` print tokens that are already in the environment.
- Creating a symlink and writing through it in the same command is not
  followed.
- A script or program can still do anything it likes inside: `bash script.sh`,
  `./script.sh` and `npm test` run whatever the script contains.
- Commits no longer get a checkpoint of their own (#33): a commit could pick up
  an untracked, non-ignored secret file. The push proposal lists the changed
  files and calls out secret-named ones, so the push is where it is caught.
- Accepted risks of the switches (#33): with `pipedShell: allow`, visible text
  piped into a shell passes (`cat <<EOF | sh`, `tee >(bash)`), including a gate
  inside it; with `remote: allow`, a command run on another machine passes,
  even `ssh localhost 'git push'`. The runner alias map is best-effort: an
  unknown package whose binary is a publisher is not recognised.
- With `downloads: allow` (the default since 0.2.0), installs run unprompted by
  the guard: lifecycle scripts, `--registry`/`--index-url`, `claude update`,
  `terraform init`, `pipx run`/`uv run --with`, the `optionalInstalls` commands.
  `curl --netrc` and `curl -u` (credentials sent to a host) also pass. A download
  that saves a file into a protected path (`curl -o .git/hooks/pre-push`,
  `wget -P ~/.claude`, a `git clone` into a config folder) passes too: the guard
  does not parse download output targets, vflow does not either, and a script
  can do the same without any guard decision. The Write tool, redirects and
  `cp` into those paths still ask.
- The guard sees command text, not files a tool reads on its own: writing
  `~/.curlrc`, `~/.wgetrc`, `~/.ssh/config` or `~/.netrc` with the file tools,
  then running a plain `curl`/`wget`/`ssh`, is an accepted risk.
- `git commit` no longer asks, but it runs `EDITOR`/`VISUAL` and git hooks
  (husky, pre-commit) that can do anything; the push gate is the checkpoint.
- MCP tools whose name contains a write verb (`write`, `edit`, `save`, `run`
  ...) still ask even when they only act locally (filesystem or IDE servers).
- Claude Code's own permission prompts are separate from Lockstep's: a guard
  "no decision" leaves them to the owner's Claude Code settings and mode.
- A hook that exceeds Claude Code's own timeout lets the tool run; this cannot
  be changed from inside a hook. The internal watchdog answers well before
  that.
- Claude Code skips plugin hooks with `--bare` or `--safe-mode`, and a host
  that answers permission prompts automatically defeats `ask`.

---

## 9. Skills and agents

| Skill | Job |
|---|---|
| `lockstep` | Entry point. The rules, intake, risk tier, routing to the other skills |
| `lockstep-init` | Inspect the project, interview the owner, write config, install the guard |
| `lockstep-resume` | Reload skills, config and state; reconcile; report the next action |
| `lockstep-capture` | Write decisions and open questions to files |
| `lockstep-discover` | Interview for a new project or large feature; summary before split |
| `lockstep-split` | Turn discussion into issues in the configured tracker |
| `lockstep-plan` | Write the plan, run plan critique (every tier), ask for approval |
| `lockstep-review` | Launch the artifacts-only reviewer(s), merge findings into must-fix / should-fix |
| `lockstep-verify` | Run the component's checks with real output, report tested vs untested |
| `lockstep-deploy` | Checklist and the approved delivery/deploy steps |
| `lockstep-retro` | Issue and milestone retros; turn repeated lessons into checks |

| Agent | Job |
|---|---|
| `lockstep-reviewer` | Read-only reviewer. Lens chosen by tier: general (T1); security, edge cases, concurrency, data, API surface (T2); two reviewers (T3) |
| `lockstep-critic` | Read-only plan critic for every plan (replaces outside plan-review skills) |

Build has no skill of its own: the rules in `lockstep` and 4.3 govern it.

## 10. Supported agents and packaging

Both runtimes are shipped: **Claude Code** first and **oh-my-pi (`omp`)** since
0.3.0 (owner decision 2026-12-05: oh-my-pi instead of plain Pi).

- **Activation** (#19): in a project initialised with `lockstep-init`, a
  SessionStart hook tells the agent to load the `lockstep` skill on startup,
  resume, `/clear`, compaction and fork. On resume, `/clear`, compaction and
  fork — and at startup when `.lockstep/STATUS.md` exists — it also routes
  through `lockstep-resume` before acting. Only the folder the agent was started
  in counts (or `LOCKSTEP_ROOT`); a worktree the session switches into counts as
  a different folder. `lockstep-init` also adds an `AGENTS.md` block and a
  `@AGENTS.md` line in `CLAUDE.md` as a fallback for every agent.
- **Claude Code**: a plugin (marketplace in this repo) with skills, agents and
  the `PreToolUse` guard.
- **oh-my-pi**: skills from the Claude-plugin marketplace (unqualified names,
  `${CLAUDE_PLUGIN_ROOT}` substituted in-session); the guard as a directory
  extension (`<cache>/omp`, fail-closed mapping); the two agents from
  `<cache>/omp/agents` (`@slow`, `thinkingLevel: high`, `blocking: true`); and
  activation through the AGENTS.md block v2 (`/skill:lockstep`,
  `/skill:lockstep-resume`).
- Other agents (Codex, Cursor, OpenCode) are out of scope for now; the skill
  format keeps them possible later.

### Repository layout (shipped)

```text
lockstep-agentic/
  README.md  DESIGN.md  LICENSE  package.json
  .claude-plugin/marketplace.json
  docs/                          HANDOFF.md, BUILD-PLAN.md
  scripts/eval.mjs               eval runner and gate
  tests/*.test.mjs
  plugins/lockstep/
    .claude-plugin/plugin.json   skills only; agents/ and hooks/hooks.json are default-discovered
    skills/<one folder per skill>/SKILL.md
    agents/lockstep-reviewer.md
    agents/lockstep-critic.md
    trackers/{github,gitlab,local}.md
    templates/{issue,plan,status,decision,lesson,review-report,deploy-checklist}.md
    config.schema.json
    guard/{rules.json,core.mjs,config.mjs,hook.mjs,hook-lib.mjs,worker.mjs}
    hooks/{hooks.json,session-start.mjs}
    init/{managed.mjs,omp.mjs}
    omp/{extension.ts,runtime.mjs,mapping.mjs,package.json}
    omp/agents/{lockstep-critic,lockstep-reviewer}.md
    git/pre-push
    evals/<group>/<case>/        case.yaml, prompt.md, fixture.sh, graders/
```

Not built: the Asana and Jira tracker adapters (`trackers/{asana,jira}.md`).

## 11. Out of scope

- Running several issues in parallel, worktree management. The owner handles
  that themselves.
- Spec frameworks such as OpenSpec.
- Any delegated or standing approval.
- An installer CLI as large as vflow's. Setup is `lockstep-init` plus the
  plugin or skill install.

## 12. oh-my-pi (`omp`) support

Shipped in 0.3.0; project-scoped install added in 0.4.0; omp 19.6 edit
payload parsing added in 0.4.1. Behaviour verified on omp 19.4.7 (owner decision 2026-12-05:
oh-my-pi, not plain Pi; the older Pi notes stay only as history — omp is a Pi
fork and skills follow the Agent Skills spec).

- **Install.** `lockstep-init` asks user scope (all projects) or project scope
  (this project only). Both add the Claude-plugin marketplace
  (`omp plugin marketplace add bawas07/lockstep-agentic`) and install
  `lockstep@lockstep-agentic` (user default; `--scope=project` for one project).
  User scope merges `<cache>/omp` into the global `extensions` and refuses when
  a project `.omp/config.yml` shadows it. Project scope writes the project
  `.omp/config.yml` `extensions` list (global non-Lockstep entries, the project
  layer, then the project install's `omp/` root) and ignores `.omp/plugins/`;
  the global config is untouched. Skills land unqualified;
  `${CLAUDE_PLUGIN_ROOT}` / `${OMP_PLUGIN_ROOT}` substitute in-session. Local
  development can run `omp -e <plugin>/omp --plugin-dir <plugin>`; `-e <file>`
  is not a valid root.
- **Guard.** `omp/extension.ts` + `runtime.mjs` map tool calls onto the shared
  `decide()` core (`mapping.mjs`): fail-closed mapping for bash/read/write/edit/
  ast_edit/grep/glob/find/lsp/MCP, path/glob fan-out, `file://` normalization,
  `xdgConfigHome`, and unmapped tools asking. Edit payload paths are read from
  `path`/`paths`/`edits` and the omp 19.6 text formats: sloppy (`@@:open`),
  hashline (`[path#TAG]` and legacy `¶`), magic (`# path`) and apply_patch / historical
  `*** ... File:` headers; a payload with no path still asks. Deny blocks; ask
  confirms (block on No, timeout or no UI); errors block. Subagent (`task`) calls
  re-enter the guard, proven by a paid smoke.
- **Agents.** `omp/agents/lockstep-{critic,reviewer}.md` use read-only tools
  (`read/grep/glob/find`), `model: ["@slow"]` (resolved to
  `opencode-go/hy4:high`), `thinkingLevel: high`, `blocking: true`.
  `lockstep-plan` and `lockstep-review` launch them with omp `task`; Claude
  keeps the `Agent` path.
- **Activation.** The managed AGENTS.md block v2 names both runtimes: Claude
  Code uses the Skill tool, oh-my-pi `/skill:lockstep` (and
  `/skill:lockstep-resume`).
- **Limitations.** Installed-plugin/omp-root integrity is a follow-up (#45
  territory; `pluginRoot` is empty for omp). The cache path is versioned, so
  re-run `lockstep-init` after an upgrade. The CLI `omp read skill://…` does not
  substitute the plugin root (the session does). Internal URIs are an unguarded
  read path (same class as Claude). Headless (`-p`) `ask` becomes a block.
  `ctx.ui.confirm({timeout})` returns Yes on timeout, so the adapter sets
  `onTimeout` and blocks.
- **Evidence.** Guard mapping/unit tests, `tests/omp-install.test.mjs`,
  `tests/omp-agents.test.mjs`, free isolated-HOME probes, paid plan/review evals
  (1.00 each) and two paid omp smokes. No omp activation eval or omp eval suite
  has run.

## 13. Open questions for the owner

None at the moment.

Resolved (2026-12-04): init asks whether `.lockstep/` is committed or
gitignored, with no default; plan critique runs for every tier; Claude Code is
built first, oh-my-pi second (changed from Pi on 2026-12-05); license is MIT.
