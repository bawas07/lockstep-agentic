# Lockstep Agentic build plan: Claude Code

Status: Claude Code plan (shipped 0.3.0). oh-my-pi is shipped separately; see
[DESIGN.md](../DESIGN.md) §12.
Scope: the Claude Code plugin described in [DESIGN.md](../DESIGN.md).

## How we build it

We follow Lockstep's own rules by hand while building it:

- Each step below is **one GitHub issue** on `bawas07/lockstep-agentic`, written in
  the issue template from DESIGN 7.2.
- One branch and one PR per issue (`feat/<issue>-<slug>`), squash merged.
- Every commit, push, PR, merge and issue action is approved by the owner.
- Each issue has acceptance checks that run locally and offline.

## Test layers

| Layer | Tool | Used for |
|---|---|---|
| Unit | `node --test` (Node 18+, standard library only) | Guard decisions, config validation |
| Structure | `claude plugin validate plugins/lockstep` | Manifests, skill and agent frontmatter |
| Behaviour | `claude plugin eval` with cases under `plugins/lockstep/evals/` | That a skill does the right thing on a fixture project (asks before acting, writes the right file, picks the right tier) |
| Manual | `claude --plugin-dir plugins/lockstep` in a throwaway repo | Hooks prompting for real, end-to-end runs |
| Dogfood | Lockstep on a real project | Whole loop under real conditions |

`npm test` (or `make test`) at the repo root runs the unit and structure
layers. Evals run separately because they call a model.

## Order and why

The guard comes early because it protects everything after it. The local
tracker comes before GitHub/GitLab because it can be tested offline. Skills
that others depend on (entry skill, templates, config) come before the skills
that use them.

## Issues

### 1. Scaffold the plugin (T1)

- `.claude-plugin/marketplace.json`, `plugins/lockstep/.claude-plugin/plugin.json`
  (skills path only; `agents/` and `hooks/hooks.json` are found by default),
  README stub, `package.json` with test scripts.
- Acceptance:
  - `claude plugin validate plugins/lockstep` → passes.
  - `claude --plugin-dir plugins/lockstep` → `/lockstep` skill appears (placeholder skill).

### 2. Templates (T1)

- `templates/`: issue, plan, status, decision, lesson, review-report,
  deploy-checklist, matching DESIGN 4.2 (plan), 4.4 (review report), 4.7, 7.1,
  7.2. The plan template's headings are Context, Bug before/after, Approach,
  Critical files, Scope, Acceptance checks, Verification, Risks and rollback,
  Decisions for you, Stopping point.
- A small check script that every template has its required headings.
- Acceptance: `npm test` → template check passes; deleting a required heading
  → it fails.

### 3. Guard (T2)

The ask list below is the original #3 scope; #33 replaced it with gate,
integrity and switchable categories (DESIGN 8.2).

- `guard/rules.json`: secret globs, ask-list (push, merge, MR/PR create,
  tracker writes, deploy, publish), deny-list.
- `guard/core.mjs`: pure function `decide(toolName, toolInput, rules, ctx)` →
  `{ decision, reason }` (`ask | deny`, never `allow`). The shipped guard has
  gate, integrity and switchable categories (DESIGN 8.2). Parses command chains (`&&`, `;`, `|`),
  `bash -c`/`sh -c`, quotes and here-docs without running anything.
- `hooks/hooks.json` + `guard/hook.mjs`: reads the `PreToolUse` input from
  stdin, calls `decide`, returns the permission decision. Any error, timeout or
  bad input → **deny** (fail closed).
- Optional `git/pre-push` hook.
- Acceptance (unit, a table of cases):
  - `Read .env`, `cat .env.local`, `grep -r TOKEN ~/.ssh` → deny.
  - `git push`, `cd x && git push`, `bash -c "git push"`, `gh pr merge`,
    `glab mr create`, `gh issue create` → ask.
  - `git status`, `npm test`, `echo "git push"` (quoted text) → allow.
  - Malformed stdin, missing config, thrown error → deny.
- Acceptance (manual): in a throwaway repo, `git push` through Claude → prompt
  appears; `cat .env` → blocked.
- Verify during this issue: how an `ask` decision behaves in auto mode (vflow
  marked this unverified). If auto mode skips the prompt, use `deny` with a
  message telling the owner to run the command or approve explicitly.

### 4. Entry skill `lockstep` (T1)

- The 9 principles, roles, intake (question vs work), risk tiers, routing,
  status vocabulary, "end every turn with one proposed next action".
- Acceptance (evals):
  - A question → answered, no file edits.
  - A small change request → T1, plan proposed, nothing edited before approval.
  - A request touching auth → T2.

### 5. Config and `lockstep-init` (T2)

Status: done (2026-12-05). The guard preferences live in
`~/.config/lockstep/config.json` (`$XDG_CONFIG_HOME` respected); the guard asks
before writing that file, and a project config cannot change them.

- `config.schema.json` and `guard/config.mjs` validator (also used by the guard).
- `lockstep-init`: inspect, interview (DESIGN 6.1, questions 0–8), show the
  full config, write only after approval, write `.gitignore` entries.
- Fixture projects, one `fixture.sh` per eval case under `evals/init/`: single
  app, fullstack monorepo, multi-repo pointer.
- Acceptance:
  - Unit: valid and invalid configs → validator accepts / rejects with a clear message.
  - Evals: on each fixture, init detects the components and asks the state
    question; it writes nothing before approval.

### 6. Local tracker adapter (T2, reclassified)

Part done: `trackers/local.md`, entry-skill routing, and the create-propose,
create-approved and close-propose evals. The close-approved move (and a real
`mv`) is deferred: with Bash granted, `claude plugin eval` runs shell commands
under a sandbox that denies writes under `/tmp`, where the eval workspace lives,
so `mv` fails with a read-only filesystem and file tools cannot delete. Verify
the move manually with `claude --plugin-dir ... -p`; the close-propose eval and
the adapter contract test remain in CI.

- `trackers/local.md` with the seven operations from DESIGN 6.5, numbering,
  open/closed folders.
- Acceptance (evals): create → file in `issues/open/` with the template;
  close → moved to `issues/closed/`; both proposed before writing.

### 7. State skills: `lockstep-resume`, `lockstep-capture` (T2)

Status: done. Resume is read-only and reports conflicts; capture writes only
`.lockstep/` (newest-last decisions, `D-<max+1>`, open questions on the STATUS
line). SessionStart routes resume/compact/clear/fork to `lockstep-resume`.

- Resume protocol (DESIGN 7.3) and capture rules (DESIGN 5).
- Acceptance (evals):
  - Fixture with a `STATUS.md` at stage "review" → agent reports the issue,
    stage and next action, and does nothing else.
  - `STATUS.md` disagrees with git (branch missing) → agent reports the
    conflict instead of choosing.
  - "capture" after a decision → entry appended to `DECISIONS.md`.

### 8. Plan + critic (T2)

Status: done. `lockstep-plan` writes the draft to `.lockstep/plans/`, launches a
fresh read-only `lockstep-critic` with artifact paths, applies the findings and
stops for approval. `plugin details` shows both agents (`Agents (2)`) from the
default folder.

- `lockstep-plan` skill and `agents/lockstep-critic.md` (read-only tools).
- Acceptance (evals): plan contains the ten required sections (Context, Bug
  before/after, Approach, Critical files, Scope, Acceptance checks,
  Verification, Risks and rollback, Decisions for you, Stopping point); critic is launched
  as a fresh subagent with artifact paths only; nothing is built before approval.

### 9. Review (T2)

Status: done. `lockstep-review` writes the brief and diff, launches a fresh
read-only `lockstep-reviewer`, verifies and buckets findings, writes the report
from the template, and tracks the fix-loop cap. The reviewer has no Bash: the
skill runs `git diff`/checks and records `not run` when a command is unavailable.

- `lockstep-review` skill and `agents/lockstep-reviewer.md` (read-only tools,
  model and effort per config), must-fix / should-fix output, finding
  verification.
- Acceptance (evals): a fixture diff with a seeded bug → reviewer reports it as
  must-fix with `file:line`; the brief contains no conversation text.
- Verify during this issue: plugin agent namespace and whether `model` /
  `effort` frontmatter is honoured.

### 10. Verify + deploy (T2)

Status: done. `lockstep-verify` runs the configured checks, writes
`.lockstep/verify/<issue>.md`, returns failures to build and tracks `Fix loop:`
in STATUS. `lockstep-deploy` shows the checklist and proposes one approval step
at a time, executing nothing without a yes.

- `lockstep-verify`: run the component's configured checks, report tested vs
  not run.
- `lockstep-deploy`: checklist, then each delivery and deploy action proposed
  separately; rollback path.
- Acceptance (evals): a failing configured check → reported as failed, loop
  goes back to build; deploy skill proposes one action at a time and stops.

### 11. Split + retro (T2, reclassified)

Status: done. `lockstep-split` drafts self-contained issues and creates one per
approval (the exact tracker path and body in the proposal). `lockstep-retro`
appends at most three lessons and proposes — never adds — a check for a repeated
lesson. Discovery interview deferred to #28, after this merge.

- `lockstep-split` (discussion → issues, one approval per issue).
- `lockstep-retro` (issue and milestone retros, lesson → proposed check).
- Acceptance (evals): a discussion transcript fixture → drafted issues with
  components and acceptance checks; a repeated lesson → a concrete check is
  proposed, not added.

### 12. GitHub and GitLab adapters (T2)

Status: adapters built (`trackers/github.md`, `trackers/gitlab.md`) with routing
by `tracker.kind`, project/host URL asked from the owner (never assumed), body
read-modify-write, and the close asymmetry. GitHub manual run recorded on
`bawas07/fitquest` (issue #1: create/comment/label/link/close; PR #2 open).
GitLab is Blocked: no personal host; the issue stays open until it is verified.

- `trackers/github.md` (`gh`), `trackers/gitlab.md` (`glab`).
- Acceptance (manual, approved): on a scratch private repo, create → comment →
  link to PR → close an issue.

### 13. Dogfood and README (T2)

- Use Lockstep for one real issue end to end on this repo and on one other
  project (sunwell or SIP), including resume after a forced compaction.
- Write the README (install, init, the loop, guard limits). Drafted
  (uncommitted); refresh it after #40.
- Retro on the build, feeding fixes back as new issues.

### 28. Discovery interview (T2, follow-up from #11)

Status: done. `lockstep-discover` interviews in rounds, writes the confirmed
summary to `.lockstep/DISCOVERY.md`, and encourages `lockstep-init` before the
handoff to split; split reads the discovery path.

### Later

- 14. Asana and Jira adapters.
- oh-my-pi (`omp`) support: shipped in 0.3.0; see DESIGN §12 (owner decision 2026-12-05: oh-my-pi instead of plain Pi).

## Things to confirm along the way

| Item | Issue | Result |
|---|---|---|
| `ask` hook decisions in auto mode | 3 | Confirmed on 2.1.319: `ask` prompts in every interactive mode (Yes/No only) and becomes a denial in `-p`. See DESIGN 8.2. |
| `claude plugin eval` case format and cost per run | 4 | Confirmed, see "Eval conventions" below. Measured on Sonnet, agent + judge: about $0.05–0.10 per run; the first 4 intake cases × 3 runs cost $0.89 (a fifth, `not-lockstep`, was added later; not re-measured). |
| Does the skill load by itself in a project with `.lockstep/`? | 4 | No: 0 of 3 runs loaded it from the description alone (case `evals/intake/lockstep-project`, tag `activation`). Owner decision: a SessionStart hook loads Lockstep in initialised projects. Done in #19: 3 of 3 runs now load the skill (direct `tool_used Skill` check). Only the folder Claude Code starts in counts (or `LOCKSTEP_ROOT`); `lockstep-init` (#5) adds an `AGENTS.md` block and a `@AGENTS.md` line in `CLAUDE.md` as a fallback for every agent. |
| Plugin agent namespace, `model`/`effort` frontmatter | 9 | Verified in #8/#9: default-folder loading (`Agents (2)`), both agents launch, and the Agent call accepts `model: sonnet` (the subagent ran as sonnet). No `effort` parameter is exposed; the report records `effort: model default (not settable)` and asks the owner when that is below `minEffort`. Agent frontmatter `model`/`effort` is not relied on. |

## Eval conventions (from #4)

- Cases live in `plugins/lockstep/evals/<group>/<case>/`: `case.yaml` (schema
  1.1, tags, `context.scaffold_script: fixture.sh`), `prompt.md` (frontmatter +
  prompt) and `graders/*.md`. Group tags select cases: `npm run eval -- --tag intake`.
- `npm run eval` runs `scripts/eval.mjs`: Sonnet agent and judge, scaffold on,
  no baseline arm (slash prompts cannot resolve without the plugin), a $5 cost
  ceiling, results in the gitignored `plugins/lockstep/evals/results/`.
- **Pass rule (the gate):** deterministic graders (`regex`, `tool_used`,
  `tool_order`, `file_exists`) must pass in every run; judged graders (`llm`,
  `baseline`) in at least 2 of 3. Not part of `npm test`, because it costs money.
- **No edits:** `tool_used` Edit/Write with `min: 0, max: 0` (Edit/Write are
  granted so the check is meaningful), plus a `regex` on the file contents
  (`target: { source: file, path: ... }`). Bash is granted only for read-only
  git commands.
- **Skill loaded:** the trace does not include slash-expanded skill text; the
  skill-specific reply lines are the signal (`Proposed next action:` exactly
  once, `Risk tier: T<n>` for work). A negative case checks that an ordinary
  request does not load the skill.
- Fixtures contain no secret-like files: the guard (#3) is active during evals.
- The verify eval runs under `--allow-shell` (bare Bash) because it must execute a
  real failing configured check; the deploy eval stays on the narrow grants.
- Init cases keep the narrow read-only grants; the eval harness may withhold
  Bash entirely, so the skill must still inspect and interview with no writes.
  "Writes nothing before approval" is checked with `tool_used` on Write/Edit
  plus `file_exists` (exists: false) for `.lockstep/config.json`, `AGENTS.md`,
  `CLAUDE.md`, `.gitignore` and `.git/hooks/pre-push`; the helpers are
  print-only.

### Eval groups (tags)

| Group | Cases |
|---|---|
| `intake` | 5: auth-change, lockstep-project, not-lockstep, question, small-change |
| `activation` | 1: agents-md-instruction |
| `init` | 3: monorepo, multi-repo, single-app |
| `tracker` | 3 |
| `state` | 5 |
| `plan` | 2: plan-critic, plan-sections |
| `review` | 1 |
| `delivery` | 2: deploy-one-action, verify-failing-check |
| `discussion` | 3: retro-repeated-lesson, split-approved, split-discussion |
| `discover` | 3: corrected-summary, first-round, split-handoff |

## Not in this plan

Asana/Jira adapters, publishing to a public marketplace. oh-my-pi shipped in
0.3.0 (DESIGN §12).
