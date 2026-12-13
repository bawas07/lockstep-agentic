---
name: lockstep-init
description: Set up or change Lockstep in a project: inspect, interview, show the config and every file write, then write only after approval. Use when the user runs /lockstep:lockstep-init or asks to set up or change Lockstep.
argument-hint: "[settings to change, or empty for a full setup]"
---

# Lockstep init

Set up Lockstep in this project, or change its settings. Request: $ARGUMENTS

## Hard rules

1. **Inspect first; ask only what detection cannot settle.** Never invent a
   component, tracker, check or deploy target.
2. **Nothing is written before the owner approves.** This skill's first reply is
   the interview and the complete write plan, then it stops. Writing to
   `.lockstep/` is not exempt: it is this skill's product, not build state.
3. **Show every write** as an exact path and the full content (configs) or the
   exact added/removed lines (`.gitignore`, `AGENTS.md`, `CLAUDE.md`, hook).
4. **Tracker writes, pushes and releases still need their own
   approval.** This skill only writes local setup files.
5. End with exactly one line: `Proposed next action: <one action, as a yes/no question>?`

## 1. Inspect (read-only)

Use Read, Glob, Grep and read-only `git` commands. Do not write anything yet.

- **Manifests and workspaces:** `package.json`, `pyproject.toml`, `go.mod`,
  `Cargo.toml`, `composer.json`, `Gemfile`, `pom.xml`; workspace files such as
  `pnpm-workspace.yaml`, `package.json` `workspaces`, `go.work`, `turbo.json`,
  `nx.json`. Detect candidate components and their checks (build, lint,
  typecheck, test, e2e, browser).
- **Repos:** `git remote -v`, `git symbolic-ref --short HEAD`. For a multi-repo
  system, use the Read tool on `*/.git/config` and `*/*/.git/config` for
  `[remote "origin"]` URLs; Glob and Grep may skip hidden `.git` folders. If the
  remotes still cannot be read, ask the owner instead of guessing.
- **CI and knowledge:** `.github/workflows/*.yml`, `.gitlab-ci.yml`,
  `Jenkinsfile`, `.circleci/config.yml`; `docs/`, `wiki/`, `.wiki/`.
- **Existing Lockstep state:** `.lockstep/config.json`, `AGENTS.md`,
  `CLAUDE.md`, `.gitignore`. Read the config and validate it:
  `node "${CLAUDE_PLUGIN_ROOT}/guard/config.mjs" validate-project .lockstep/config.json`
- **Guard preferences:** the user config path is
  `node "${CLAUDE_PLUGIN_ROOT}/guard/config.mjs" user-path` (usually
  `~/.config/lockstep/config.json`; `$XDG_CONFIG_HOME` wins). Read it if it
  exists. Read `"${CLAUDE_PLUGIN_ROOT}/guard/rules.json"` for the current
  `secrets.homeExempt`, `secrets.homeExemptExample` and the default
  `switches`.
- **Pre-push hook:** `git rev-parse --git-path hooks/pre-push`, then
  `node "${CLAUDE_PLUGIN_ROOT}/init/managed.mjs" pre-push-kind <path>`
  (`absent`, `lockstep`, or `foreign`).

## 2. Interview (one grouped message)

Ask the questions detection left open, numbered, each with the detected default
where there is one. If `$ARGUMENTS` names a change, apply that and skip the
unrelated questions.

0. **State (no default; always ask):** commit `.lockstep/` (shared with
   everyone on the repo) or gitignore it (private to this machine)?
1. **Components:** confirm the detected list. Each: name, path or repository,
   type (`api`, `web`, `mobile`, `cli`, `library`, `infra`, `other`).
2. **Tracker per component:** `local`, `github`, `gitlab`, `asana`, `jira` or
   `none`, plus its location. For `local`: folder path and whether that folder
   is committed or gitignored. For hosted: project/repository identifier.
3. **Checks per component:** build, lint, typecheck, test, e2e, browser check.
   Propose from what was detected; the owner confirms or edits.
4. **Delivery:** base branch (detect), branch pattern (default
   `{type}/{issue}-{slug}`), MR/PR style (`draft` or `ready`; default `ready`),
   merge style (`squash`, `merge`, `rebase`; default `squash`), and whether the
   pipeline must pass before merge (default `false`).
5. **Deploy per component:** `none`, or environments (for example staging and
   production) with the deploy command/pipeline, rollback command and
   post-deploy check.
6. **Knowledge sink:** `none`, `wiki` or `docs`, with its path.
7. **Agents:** Claude Code, oh-my-pi (`pi`), or both. Selecting oh-my-pi runs
   the install step below (marketplace skills, guard extension, agents from the
   extension root); this skill installs it, it is not deferred.
8. **Reviewer strength:** minimum effort (default `high`), forbidden model
   patterns (default `["*-flash", "*haiku*", "fast"]`) and an ordered rank
   (default `["sonnet", "opus"]`).

State the config limits while you are here: `t1_max_changed_lines: 50` and
`max_fix_loops: 3` are the defaults (the owner may change them). They are not an
interview question.

Also ask the guard preferences from issue #3:

- **`secrets.homeExempt`:** home paths that are not secret for this user (the
  example list is `secrets.homeExemptExample` in `rules.json`). Default: empty,
  so everything under `~/.ssh` is denied.
- **Guard switches (#33):** gates (push, MR/PR, merge, tracker writes,
  deploy, publish), integrity checks and secrets always stay on. Three
  categories are switches: `downloads` (npx, installs, curl/wget, git
  fetch/pull/clone) defaults to `allow` (#40); `remote` (ssh, scp, nc, mail)
  and `pipedShell` (`… | sh`, `bash <(…)`) default to `ask`. For `downloads`,
  offer to turn asking on. Ask for the global
  value and for this project, and write the answered values explicitly
  (including `downloads`), so a later default change cannot surprise the owner; a project value goes under
  `guard.projects["<absolute launch folder>"]` and applies only when Claude
  Code starts in exactly that folder (no parent or subfolder matching).
  Keep an existing `optionalInstalls.enabled` as it is (`false` lets those
  commands pass); do not ask about it.
- **Pre-push hook:** install the optional Lockstep pre-push hook (a real
  terminal must type `yes` before a push)? Offer it only when its status is
  `absent` or `lockstep`; never overwrite a `foreign` hook.

If any question is still unanswered, **stop after the questions**. Do not assume
an answer, especially the state choice (Q0), and do not show a full write plan
for answers the owner has not given.

## 3. Compose and validate

Build the project config per `"${CLAUDE_PLUGIN_ROOT}/config.schema.json"`, and
the user config as `{ "schemaVersion": 1, "guard": { ... } }` (guard preferences
only; a project config must never contain `guard`). Validate both before
showing them:

```sh
node "${CLAUDE_PLUGIN_ROOT}/guard/config.mjs" validate-project - <<'JSON'
{ ...project config... }
JSON
node "${CLAUDE_PLUGIN_ROOT}/guard/config.mjs" validate-user - <<'JSON'
{ ...user config... }
JSON
```

Fix every reported path before going on.

## 4. Show the write plan, then stop

Show, in this order:

1. The full `.lockstep/config.json`.
2. The full user config and its exact path.
3. The `.gitignore` change: add `.lockstep/` when gitignored; remove only that
   exact line when the owner switches to committed.
4. The full `AGENTS.md` managed block:
   `node "${CLAUDE_PLUGIN_ROOT}/init/managed.mjs" block`
5. The `CLAUDE.md` change: add `@AGENTS.md` once, only if `CLAUDE.md` exists.
   No `CLAUDE.md` means leave it to the SessionStart hook.
6. The pre-push choice and status. When the owner wants it installed or
   changed, show the exact destination (`git rev-parse --git-path
   hooks/pre-push`) and the full
   `node "${CLAUDE_PLUGIN_ROOT}/init/managed.mjs" pre-push-script` output.
7. When Q7 selects oh-my-pi: read the global array from
   `omp config list --scope global --json` (`.extensions.value`) and the project
   layer from `omp config list --scope project --json` when `.omp/config.yml`
   sets it, then run
   `node "${CLAUDE_PLUGIN_ROOT}/init/omp.mjs" plan --plugin-root
   "${CLAUDE_PLUGIN_ROOT}" --home "$HOME" --global '<global JSON>' --project
   '<project JSON, omit when absent>'`. Show: the source (git remote or plugin
   root); `omp plugin marketplace list` and `omp plugin list --json`; the
   `marketplace add` only when missing and the `install` only when not
   installed; the global extensions before/after; any stale Lockstep cache
   entry it replaces (never the current one); and the v2 AGENTS block. On a
   first install the cache does not exist yet, so state that the post-install
   re-run below determines the exact `omp config set` value and get approval
   for that sequence. If `projectOverride` is true, stop and show the exact
   project `extensions` entry the owner must add; never change global config in
   that case.

Then **stop**. The proposed next action is approving these writes.

## 5. Write (only after the owner's yes)

In this order, showing the validator result after each config write:

1. `mkdir -p .lockstep`, then Write `.lockstep/config.json`.
2. Write the user config (create its folder). The guard will ask once because
   that file is protected; that prompt is expected.
3. `.gitignore`: write the result of
   `merge-gitignore .gitignore --ignore` (or `--no-ignore`).
4. `AGENTS.md`: Write the result of `merge-agents AGENTS.md`. Never touch text
   outside the `<!-- lockstep:begin vN -->` / `<!-- lockstep:end -->` markers.
5. `CLAUDE.md`, only if it exists: Write the result of
   `merge-claude CLAUDE.md` (adds `@AGENTS.md` once).
6. If chosen: Write `git/pre-push` content from
   `node "${CLAUDE_PLUGIN_ROOT}/init/managed.mjs" pre-push-script` to the
   `hooks/pre-push` path and `chmod 755` it. If the status changed to `foreign`,
   stop and show the conflict instead.
7. oh-my-pi (only when selected): run only the missing marketplace add and
   install (`omp plugin install lockstep@lockstep-agentic --force`, or
   `omp plugin upgrade lockstep@lockstep-agentic`, to update). Then re-run the
   same `plan` command with the same layers. If the recomputed
   `projectOverride` is true, stop before changing global config and show the
   exact project `extensions` entry from the post-install `extensionDir`.
   Otherwise run `omp config set extensions '<post-install mergedExtensions>'`,
   then compare `omp config get extensions --json` (effective) with that merged
   array and read `omp config list --scope project --json` for a shadowing
   layer. This is a Bash command, not a Write; the guard does not prompt for
   the omp config. Never remove unrelated extensions; on an upgrade only the
   stale Lockstep cache entry is replaced.

Re-read each written file, re-run both validators, and report the exact paths
and the check results. Then give one new proposed next action.

## Re-running

`lockstep-init` is safe to re-run. Use the existing config, AGENTS block, user
config, hook and omp install as the current values, show only the changes, and
write after approval. Run only the missing omp marketplace/install commands,
recompute the plan after install, and on an upgrade replace only the stale
Lockstep cache entry in `extensions`; keep every other entry. A no-op re-run
lists no stale entry. Replacing an older `vN` managed block happens in place. Ask before
removing the `.lockstep/` ignore line, and remove the pre-push hook only when
the owner asks and its status is `lockstep`.

**Removing the activation block.** When the owner asks to remove it, show the
exact removal (`node "${CLAUDE_PLUGIN_ROOT}/init/managed.mjs" remove-agents
AGENTS.md` output), the exact `.gitignore` change and whether `@AGENTS.md` must
leave `CLAUDE.md`, then stop for approval. Write the result only after the yes;
never remove other imports or lines. Refuse when the markers are malformed.

## Failures

- Existing config fails validation: show every `path: message` line and stop.
  Propose fixing it; never overwrite it silently.
- Malformed or duplicate managed-block markers: stop and show the file. Never
  guess which block is yours.
- Foreign pre-push hook: leave it alone and say so.
- Project `.omp/config.yml` sets `extensions` and does not include this install:
  stop and show the entry to add; never edit the project config.
- Missing `node` or the plugin root: stop and report; do not hand-write what the
  validators or helpers would have produced.
- Bash or the helpers unavailable (a restricted `-p` or eval session): still
  inspect and ask every question; say the validators and helpers will run
  before anything is written, and write nothing.
