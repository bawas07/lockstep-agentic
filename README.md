# Lockstep Agentic

Lockstep Agentic is a workflow for building software with coding agents. The
owner and the agent move in lockstep: the agent plans, builds, gets an
independent review, verifies, and ships **one issue at a time**, stopping for an
explicit yes at every gate. Approval is never standing — push, MR/PR, merge,
tracker writes, deploy and publish each need their own yes; the push proposal
lists the commits, files and remote.

It ships as a Claude Code plugin and an oh-my-pi install in
`plugins/lockstep/` ([DESIGN.md](DESIGN.md) §12).

**Status: pre-1.0** — the Claude Code and oh-my-pi loops are usable; see [Status](#status) for
the known gaps.

## Requirements

- Claude Code 2.1.319 (the version the behaviour was verified on)
- oh-my-pi 19.6.1 (19.4.7 verified for guard, agents and install; 19.6.1 edit payloads supported)
- Node.js 18 or later (the guard and helpers use only the standard library)
- Git
- `gh` for GitHub-tracked projects, `glab` for GitLab; neither is needed for a
  local tracker

## Install

From the public marketplace:

```text
/plugin marketplace add bawas07/lockstep-agentic
/plugin install lockstep@lockstep-agentic
```

Local development checkout (no marketplace):

```sh
git clone https://github.com/bawas07/lockstep-agentic.git
claude --plugin-dir /path/to/lockstep-agentic/plugins/lockstep
```

For oh-my-pi, run `/skill:lockstep-init` (the omp form of the init skill below) and select oh-my-pi. After approval
it adds the marketplace and installs the plugin for you; the equivalent commands
are:

```text
omp plugin marketplace add bawas07/lockstep-agentic
omp plugin install lockstep@lockstep-agentic
```

It then registers the guard extension in `~/.omp/agent/config.yml` and refuses
when a project `.omp/config.yml` shadows `extensions`. Local development can use
`omp -e <repo>/plugins/lockstep/omp --plugin-dir <repo>/plugins/lockstep`.

For one project only, select "this project only" in `lockstep-init` (or run the
equivalent commands):

```sh
cd /path/to/project
omp plugin marketplace add bawas07/lockstep-agentic
omp plugin install lockstep@lockstep-agentic --scope=project
```

Init then writes the project `.lockstep/config.json`, the `AGENTS.md` block,
`.omp/config.yml` `extensions` (pointing at the project install's `omp/` root)
and `.omp/plugins/` in `.gitignore`; the global config is untouched. The
marketplace catalog entry itself is user-level (`~/.omp/marketplaces.json`).
The extension path contains the versioned user cache, so it is machine-local:
do not commit `.omp/config.yml` in a shared project (keep it in
`git rev-parse --git-path info/exclude`), and re-run init after an upgrade. Skills, guard and agents load only when omp starts in that project.

## Start a project

In the project you want to manage:

```text
/lockstep:lockstep-init
```

It inspects the repository, asks only what it cannot detect, and shows the full
config and every file it will write. Nothing is written until you approve.
It covers:

0. Whether `.lockstep/` is committed (shared) or gitignored (private); no default.
1. Components (name, path or repository, type).
2. The tracker per component: `local`, `github`, `gitlab` (or `none`; `asana`
   and `jira` are accepted but have no adapter yet), with its
   location. For `local`: a folder and whether it is committed. For hosted: the
   project/repository URL.
3. Checks per component: build, lint, typecheck, test, e2e, browser.
4. Delivery: base branch, branch pattern, PR style, merge style, pipeline gate.
5. Deploy per component, or none.
6. Knowledge sink: none, wiki or docs.
7. Agents: Claude Code and/or oh-my-pi (install the Claude Code plugin first, as above; selecting oh-my-pi makes init install the marketplace, guard extension and agents).
8. Reviewer strength: minimum effort, forbidden models, ranked models.

It also asks the per-user guard preferences (`secrets.homeExempt`,
`optionalInstalls.enabled`, optional pre-push hook) and the three switches
(`downloads`, `remote`, `pipedShell`; global and per launch folder), writes
`~/.config/lockstep/config.json`, and adds a managed `AGENTS.md` block plus
`@AGENTS.md` in an existing `CLAUDE.md` so every agent loads Lockstep. Re-run it
to change settings.

## The loop

```text
plan → build → review → verify → deploy → retro
```

- **Plan** (`lockstep-plan`): a full plan in `.lockstep/plans/` that opens with
  Context (is it a bug, a feature, why now), then shows every approach step,
  the bug before/after, scope, acceptance checks and decisions; a fresh
  read-only `lockstep-critic` reviews it with artifact paths only. You get the
  complete final plan with the critique as one status line, never a "what
  changed" list. Nothing is built before you approve.
- **Build**: the entry `lockstep` skill's rules; one issue at a time, tests for
  new behaviour, a fix-loop cap of three.
- **Review** (`lockstep-review`): a fresh read-only `lockstep-reviewer` gets a
  brief and diff, returns must-fix/should-fix findings with `file:line`, and the
  builder verifies each finding before acting. Before the first fix you see a
  full fix plan (context, steps, before/after, acceptance checks, scope,
  decisions).
- **Verify** (`lockstep-verify`): the component's configured checks with real
  output; a failure returns to build. Report at `.lockstep/verify/<issue>.md`.
- **Deploy** (`lockstep-deploy`): the six-box checklist, then **one** action at
  a time (push + PR/MR, merge, staging, production, rollback, close/delete),
  each with its own yes. The push proposal lists the commits, files and remote.
- **Retro** (`lockstep-retro`): at most three lessons; a repeated lesson becomes
  a concrete check proposal, never an added check.

Other skills: `lockstep-init`, `lockstep-resume` (reconcile after a new session
or compaction), `lockstep-capture` (decisions and open questions),
`lockstep-split` (discussion → issues, one approval per created issue),
`lockstep-discover` (interview for a new project or large feature).

## Trackers

- **local** — Markdown issues under the configured folder
  (`open/NNNN-slug.md`, `closed/…`).
- **github** — via `gh`.
- **gitlab** — via `glab`; the project URL includes its host, so gitlab.com and
  self-hosted instances both work.

The adapters ask for the repository/project URL when it is missing; they never
assume a remote or `gitlab.com`. List and read are free; create, comment,
update, close and link are proposed one action at a time.

## Guard

The plugin installs a best-effort `PreToolUse` safety net. It denies reading,
printing or writing secrets, and asks only at Lockstep gates (locked): push,
MR/PR, merge, tracker writes, deploy/release/publish; HTTP clients that send
data or read options the guard cannot see; writes to Claude settings, git
hooks/config or the user guard config; `ftp`/`lftp`; `claude plugin`/`mcp`/
`config` changes and nested agents; and every PowerShell, `pwsh` or `cmd`
command. Writes to a plugin installed under `~/.claude/plugins` are denied (a
`--plugin-dir` development checkout is deliberately not protected). It fails
closed when it cannot decide. DESIGN §8.2 has the full table.

It no longer asks for commit (approval moves to push), local merge, inline
interpreter code, `bash script.sh`, or awk/sed execution. Three categories are
switchable per user or launch folder in `~/.config/lockstep/config.json`:
`downloads` (npx, installs, curl/wget reads, git fetch/clone) default to `allow`
since 0.2.0, while `remote` machines (ssh, scp, nc) and code piped into a shell
(`pipedShell`) default to `ask`. Known risk: a download can save a file into a
protected path (for example `curl -o .git/hooks/pre-push`); writes through the
file tools, redirects and `cp` still ask. HTTP requests to the local machine (loopback URLs) get no
decision from the HTTP rules.

oh-my-pi uses the same rules through a tool-call extension
(`plugins/lockstep/omp`): deny blocks, ask confirms (block on No, timeout or no
UI), errors block, and subagent tool calls are guarded. Its installed-plugin
integrity is a follow-up; the versioned cache path means re-running
`lockstep-init` after an upgrade.

It is **not a wall**. It reads command text, not the programs a command runs.
Hooks are skipped by `claude --bare` / `--safe-mode`, a host that
auto-answers permission prompts defeats `ask`, a hook timeout lets the tool run,
and in `-p` mode `ask` becomes a denial. A script can still do anything it
likes. See DESIGN §8.2 for the full limits.

## Activation

For Claude Code, Lockstep loads only in the folder it was started in when that
folder has `.lockstep/` (or when `LOCKSTEP_ROOT` names a root containing it).
The SessionStart hook loads Lockstep in a new session and points it at
`lockstep-resume` when `STATUS.md` exists; sessions that start by `resume`,
`/clear`, compaction or fork always go through `lockstep-resume`.

For oh-my-pi, the managed `AGENTS.md` block v2 names the skill paths
(`/skill:lockstep`, `/skill:lockstep-resume`) and the guard extension loads from
the global `extensions` entry. A skill does not load from its description alone:
`lockstep-init` is required in both runtimes.

## Status

Pre-1.0. The Claude Code and oh-my-pi loops are usable. Known gaps:

- The local tracker's close-move is unverified: it has no automated eval (the
  eval sandbox blocks shell writes under `/tmp`).
- The guard has a documented long tail ([issue #17](https://github.com/bawas07/lockstep-agentic/issues/17)).
- oh-my-pi: no omp activation eval or omp eval suite has run; installed-plugin
  integrity for the omp roots is a follow-up; a project `.omp/config.yml`
  `extensions` entry shadows the global one (init refuses and shows the entry);
  the versioned cache path needs `lockstep-init` re-run after upgrades; the CLI
  `omp read skill://…` does not substitute the plugin root (the session does).

## Development

```sh
npm test                 # unit/structure tests + strict plugin validation (free)
npm run eval -- --tag …  # behaviour evals; each run is a paid agent session
```

Evals are not part of `npm test` because they cost money; `docs/BUILD-PLAN.md`
lists the eval groups and the gate. The plugin layout is described in DESIGN §9/§10.

## License

MIT
