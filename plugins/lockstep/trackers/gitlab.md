# GitLab tracker (`glab`)

Use when a component in `.lockstep/config.json` has
`"tracker": { "kind": "gitlab", ... }`. Read and list are free. **Create,
comment, update, close and link are external writes: show the exact command and
body, then stop. One action per yes; never batch.** Never print a token.

## Host and project

A project may live on gitlab.com **or a self-hosted GitLab**. `tracker.project`
should be a full project URL (`https://<host>/<group>/<project>`) or
`<host>/<group>/<project>`. If it is missing or not host-qualified, **ask the
owner for the project URL**; never assume `gitlab.com`, a host or a namespace.
Derive `<host>` and `<group/project>` from that URL.

Every command sets the host and the project explicitly:

```sh
GITLAB_HOST=<host> glab <command> -R <group/project>
# or pass the full URL: -R https://<host>/<group>/<project>
```

Check auth read-only with `glab auth status --hostname <host>`; on failure
report `Blocked` and ask the owner to authenticate on that host. Never run an
interactive login yourself, and never echo `GITLAB_TOKEN`.

## Operations

### list

```sh
GITLAB_HOST=<host> glab issue list -R <group/project>
```

Filters: `--label`, `--assignee`, `--search`, `--closed`, `--all`.

### read

```sh
GITLAB_HOST=<host> glab issue view <n> -R <group/project> --comments
```

Show the description and notes. If it does not exist, say so; do not guess.

### create

1. Read `templates/issue.md`; start the body with `# <title>` and the template
   sections (Goal, Component, Scope, Non-goals, Acceptance checks, Verification,
   Risk tier, Depends on / related, Decisions). No local `## Meta` section.
2. Show the exact command and the full body.
3. After the yes:

```sh
GITLAB_HOST=<host> glab issue create -R <group/project> \
  --title "<title>" --description-file -
```

Read the issue IID/URL from the output and report it.

### comment

```sh
GITLAB_HOST=<host> glab issue note <n> -R <group/project> -m "<text>"
```

Show the text, then stop. Never rewrite existing notes.

### update

Labels, assignees, title or description. A description change is
**read-modify-write**: read the full description first, change only the intended
section, then resubmit it.

```sh
GITLAB_HOST=<host> glab issue update <n> -R <group/project> \
  --label <l> --unlabel <l> --assignee <user> --description-file -
```

Show the diff, then stop.

### close

GitLab's `glab issue close` has no final-comment flag, so closing is **two
actions, two approvals**: first the final note, then close.

```sh
GITLAB_HOST=<host> glab issue note <n> -R <group/project> -m "<final comment>"
GITLAB_HOST=<host> glab issue close <n> -R <group/project>
```

Show both commands and execute only the one the owner approves.

### link

An MR created with `Closes #<n>` (or `Closes !<mr>`) in its description is the
native link. Also record the URL in the issue description:

1. Read the description; ensure a `## Links` section exists.
2. Append `- MR: <url>` (skip an exact duplicate).
3. Show the new description, then
   `GITLAB_HOST=<host> glab issue update <n> -R <group/project> --description-file -`.

Never replace the whole description without carrying the existing sections
forward.

## Merge requests and pipeline (read-only)

Reading the linked MR and pipeline state needs no approval:

```sh
GITLAB_HOST=<host> glab mr view <mr> -R <group/project>
GITLAB_HOST=<host> glab ci status -R <group/project>
```

Confirm the flags with `glab mr view --help` / `glab ci status --help` on the
installed version; if a read is unavailable, report `not checked` with the
reason instead of guessing.

## Errors

- No project URL, wrong/ambiguous host, expired auth, 401/403/404, or a rate
  limit (429): report `Blocked` or `Partial` with the real output (no token); do
  not retry blindly.
- A missing issue or IID: read/list first; do not create a duplicate.
- A description edit that would drop sections: stop and re-propose.
