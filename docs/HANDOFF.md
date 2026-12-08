# Lockstep Agentic: handoff

For any agent (Claude Code, oh-my-pi, Codex, ...) continuing this project.
Read this file, then [DESIGN.md](../DESIGN.md) and [BUILD-PLAN.md](BUILD-PLAN.md),
before doing anything.

State as of 2026-12-05. Repository: `bawas07/lockstep-agentic` (private, MIT),
local checkout `~/code/personal/lockstep-agentic`. Owner: bawas07 (Bayu).

---

## 1. What this project is

Lockstep Agentic is a workflow for coding agents: the human owner directs and
approves, the agent plans, builds, gets an independent review, verifies and
deploys one issue at a time, and stops for explicit approval at every gate. It
combines ideas from HDAE (gmkurtzer/hdae), vflow (dvictor357/vflow) and the
owner's own way of working. DESIGN.md is the source of truth.

The first deliverable is a **Claude Code plugin** in `plugins/lockstep/`.
After that: **oh-my-pi (`omp`)** support (owner decision 2026-12-05; not plain Pi).

---

## 2. Done

| Issue | What | PR |
|---|---|---|
| #1 | Plugin scaffold, marketplace | #14 |
| #2 | Templates (issue, plan, status, decision, lesson, review-report, deploy-checklist) + template and frontmatter tests | #15 |
| #3 | Guard: PreToolUse hook (deny secrets, ask before release/external actions, fail closed) | #16 |
| #4 | Entry skill `lockstep` + eval suite and gate | #18 |
| #19 | SessionStart hook: load Lockstep automatically in initialised projects | #20 |
| #5 | Config and `lockstep-init` | #22 |
| #7 | State skills: `lockstep-resume` + `lockstep-capture` | #24 |
| #8 | Plan skill and critic agent | #25 |
| #9 | Review skill and reviewer agent | #26 |
| #10 | Verify and deploy skills | #27 |
| #11 | Split and retro skills | #29 |
| #28 | Discovery interview | this PR |
| — | Docs: oh-my-pi is the next target; activation documented | #21 |

What exists in `plugins/lockstep/`:

- `skills/lockstep/SKILL.md`: entry skill. Hard rules first (no standing
  approval; nothing built before plan approval; exactly one
  `Proposed next action: …?` line; `Risk tier: T<n> — <reason>` for work), intake
  (question vs work), T1/T2/T3 table, routing to later skills with fallbacks,
  build rules, status words.
- `guard/` + `hooks/hooks.json` (PreToolUse): `rules.json` (data), `core.mjs`
  (shell tokenizer + decision), `worker.mjs`, `hook-lib.mjs`, `hook.mjs`.
  A **best-effort safety net**, not a wall (DESIGN 8.2 lists the limits).
- `hooks/session-start.mjs` (SessionStart): when the folder Claude Code was
  started in (`CLAUDE_PROJECT_DIR`) has `.lockstep/`, or `LOCKSTEP_ROOT` names a
  root containing it, tells the agent to load the `lockstep` skill.
- `templates/`: the 7 templates.
- `config.schema.json`, `guard/config.mjs` (validator + per-user guard
  preferences), `init/managed.mjs` (AGENTS.md block, `@AGENTS.md`, `.gitignore`,
  pre-push helpers), `git/pre-push`, `skills/lockstep-init/SKILL.md`.
- `agents/lockstep-critic.md`: read-only plan critic (default `agents/` folder).
- `agents/lockstep-reviewer.md`: read-only reviewer; `lockstep-review` writes
  brief/diff/report under `.lockstep/reviews/` and launches a fresh reviewer.
- `skills/lockstep-verify` + `skills/lockstep-deploy`: real-output verification
  reports under `.lockstep/verify/`, and the one-action deploy checklist.
- `skills/lockstep-split` + `skills/lockstep-retro`: discussion → issues (one
  approval per create) and retros with proposed-not-added checks.
- `skills/lockstep-discover`: new-project/large-feature interview, summary at
  `.lockstep/DISCOVERY.md`, init encouraged before split.
- `evals/intake/`: 5 cases; `evals/init/` (3), `evals/activation/` (1),
  `evals/tracker/` (3), `evals/state/` (5), `evals/plan/` (2), `evals/review/` (1),
  `evals/delivery/` (2), `evals/discussion/` (3), `evals/discover/` (3).

Tests and tooling: `tests/*.test.mjs` (752 tests), `scripts/eval.mjs` (eval
runner + gate), `npm test`, `npm run eval`.

---

## 3. To do (in this order)

| Issue | What | Tier | Notes |
|---|---|---|---|
| #6 | Local tracker adapter | T2 (reclassified) | Adapter + create/close-propose evals landed on `feat/6-local-tracker`; issue stays open. Close-approved (real `mv`) is deferred: the eval sandbox denies shell writes under `/tmp`, so a move cannot be tested there. Verify manually with `claude --plugin-dir ... -p`. |
| #12 | GitHub and GitLab tracker adapters | T2 | Adapters + contract test built. GitHub manual run recorded on `bawas07/fitquest` (#1 closed, #2 open, create/comment/label/link/close). GitLab **Blocked**: no personal host; issue stays open. |
| #33 | Guard: ask only at gates, with switches (vflow model) | T3 | In progress on `feat/33-guard-gates` (worktree `../lockstep-33`); plan and critique on the issue. Found while dogfooding SIP-Backend for #13. Then close #32 as superseded and re-triage #17. |
| #13 | Dogfood and README | T2 | README draft on `main` (uncommitted) still describes the pre-#33 guard; update it after #33. Needs a new dogfood issue (#32 is superseded). |
| #17 | Guard: remaining should-fix items from the #3 reviews | T2 | Long tail; keep false positives at zero |
| later | oh-my-pi support | — | Separate plan; DESIGN §12 has the research notes |

Each issue on GitHub already has goal, scope, non-goals, acceptance checks and
verification. Read the issue **and its comments** (decisions are recorded there).

---

## 4. How each issue is run (follow exactly)

This is the Lockstep process itself, followed by hand while building it.

1. **Read** the issue and comments, DESIGN, BUILD-PLAN, and the code it touches.
2. **Plan**: outcome, work, scope, non-goals, acceptance checks (behaviour →
   command → expected result), verification, risks, rollback, stopping point,
   delivery steps. Explain the plan to the owner **before** changing anything.
3. **Critique**: a fresh subagent (strong model, high effort, read-only) gets
   only artifacts (issue, plan, DESIGN, files) — never the conversation. Apply
   its findings; bring real design choices to the owner as a short list with a
   recommendation.
4. **Owner approves the plan.** T2/T3 plans are also posted as an issue comment
   (a tracker write: needs a yes).
5. **Build** on a branch `feat/<issue>-<slug>` (or `docs/<slug>`). Tests first
   where it makes sense. Run `npm test`; run evals when behaviour of a skill or
   hook changes.
6. **Review**: a fresh read-only reviewer, artifacts only (T1: one general lens;
   T2: risk checklists — security, edge cases, false positives). Verify every
   finding before acting.
7. **Fix loop**: must-fix goes back to build; a behaviour-changing fix gets a new
   fresh review. **Cap: 3 loops.** After the cap, stop and give the owner the
   findings with a recommendation; do not start a 4th loop on your own.
8. **Deliver**, each step only with the owner's yes: commit → push + PR
   ("Closes #N", evidence, review history, owner decisions) → **squash merge** →
   delete branch → sync `main`. The owner often approves these as one batch;
   that approval covers only that batch.
9. Record follow-ups as issues (with the owner's yes) instead of growing scope.

---

## 5. Guardrails

**Approvals (hard rule).** Never commit, push, open/merge a PR, create/comment
on/close an issue, publish, deploy or contact anything external without the
owner's explicit yes for that action. A yes covers that action only. Reading
(`gh issue view`, `gh pr view`, `git log`) needs no approval.

**Explain before changing.** The owner's global rule: always explain what you
plan to do before applying changes.

**Owner decisions are binding.** They are recorded in DESIGN 8.2, the issue
comments and PR descriptions. Key ones:
- Hard approval every time; no standing or batch delegation in the product.
- Guard (#33, replaces the #3 install/merge/download decisions): it asks only
  at gates (push, MR/PR, merge, tracker writes, deploy/publish, HTTP clients
  sending data); commit does not ask (approval at push); integrity checks and
  secrets are locked; `downloads`, `remote` and `pipedShell` ask by default and
  are per-user switches, global or per launch folder (vflow model); inline
  interpreter code and scripts on disk are not inspected; PowerShell keeps
  asking. HTTP requests to the local machine (every URL loopback, no proxy,
  resolve or config options) get no prompt for any method (owner decision
  2026-12-08). WebFetch allowed; loading a secret into a program (`--env-file`,
  `dotenv -e`, `docker build --secret`) allowed, reading or printing it denied;
  `homeExempt` is a per-user preference (default: deny all of `~/.ssh`).
- Activation: only the folder the agent starts in counts (no walking up), or
  `LOCKSTEP_ROOT`; first use needs `lockstep-init`; `lockstep-init` adds the
  `AGENTS.md` block and `@AGENTS.md` in `CLAUDE.md`.
- The guard is a best-effort safety net; long-tail gaps go to #17.
- Claude Code first, then oh-my-pi.

**Scope.** Do what the issue says. New ideas become proposed issues. Do not fix
out-of-scope defects silently.

**Evidence.** Prove by running. Report the command and its real output; anything
not run is "not run". When a test passes on the first try, check that it can
fail (mutation check). Do not trust a fixture that only passes because a path
does not exist on disk (this hid a real bug in #3).

**Destructive operations.** Do not delete files or folders outside temporary
dirs you created. Prefer designs that need no deletion (e.g. timestamped output
files instead of removing old ones). Claude Code's safety check blocks risky
`rm`; do not work around it.

**Cost.** Evals spend real money (each run is a full agent session). Typical:
$0.05–0.10 per run on Sonnet; the intake suite costs about $0.90. Run the
narrowest set (`--tag`, `--case`, `--runs 1`) while iterating; tell the owner
before anything that may exceed about $5.

**Secrets.** Never read, print or commit secrets. Eval fixtures must not contain
secret-looking files (the guard is active during evals).

---

## 6. Commands and conventions

```sh
npm test                                   # unit tests + strict plugin validation (free)
npm run eval -- --tag intake               # eval suite with the gate (costs money)
npm run eval -- --tag activation --runs 1  # narrow, cheap check
claude --plugin-dir plugins/lockstep plugin details lockstep   # components + token cost
claude plugin validate --strict plugins/lockstep
```

- Tests live only in `tests/*.test.mjs`; never run bare `node --test` (it would
  pick up fixture files) or `node --test tests/` (fails on Node 22/24).
- Node ≥ 18 APIs only, no dependencies.
- Eval cases: `plugins/lockstep/evals/<group>/<case>/{case.yaml, prompt.md,
  fixture.sh, graders/*.md}`. Gate: deterministic graders pass every run,
  judged graders 2 of 3. Results are gitignored. Details: BUILD-PLAN
  "Eval conventions".
- Skills reference plugin files as `${CLAUDE_PLUGIN_ROOT}/...`.
- Skill token budget: always-on ≤ 150, on-invoke ≤ 5000 (tested).
- Commit messages: conventional (`feat:`, `docs:`, `fix:`, `test:`) with the
  issue number, and the attribution trailer the owner's agent requires.
- GitHub issues and PRs share one number sequence.

---

## 7. Known pitfalls

- A plugin skill does **not** load from its description alone; activation needs
  the SessionStart hook or `/lockstep` (#19).
- Hooks: PreToolUse `allow` skips the user's own prompts — the guard never
  outputs allow. A hook timeout lets the tool run. `ask` becomes a denial in
  `-p` mode. SessionStart cannot block.
- `claude plugin eval`: `tool_used` "never" needs `min: 0, max: 0`; Edit/Write
  only exist when granted with `--allow-tools`; the case score is a mean over
  runs, so use the gate, not `--threshold`.
- `${CLAUDE_PROJECT_DIR}` is the launch folder; `input.cwd` follows the agent's
  `cd`.
- oh-my-pi's extension API differs from Pi's; confirm it before porting the
  guard (DESIGN §12).
- `claude plugin eval` with any `Bash` grant runs commands in a sandbox whose
  write allowlist is the temp home but whose deny list includes `/tmp` (where the
  workspace lives), so shell writes and `mv` fail with a read-only filesystem;
  file tools still write. A real tracker move must be verified outside the eval.
- `claude plugin eval` never loads a project `CLAUDE.md`/`AGENTS.md` (even one a
  scaffold_script wrote), so the file activation fallback cannot be eval-tested as a
  file. The activation eval injects the same block text through
  `append_system_prompt`; init's file wiring is covered by
  `tests/init-managed.test.mjs`, and the fallback was verified manually with
  `claude --plugin-dir ... -p` in a fixture with `AGENTS.md` + `CLAUDE.md`
  (the `lockstep` skill loaded and the reply planned without editing).
