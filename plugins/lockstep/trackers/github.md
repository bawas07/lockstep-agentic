# GitHub tracker (`gh`)

Use when a component in `.lockstep/config.json` has
`"tracker": { "kind": "github", ... }`. Read and list are free. **Create,
comment, update, close and link are external writes: show the exact command and
body, then stop. One action per yes; never batch.** Never print a token.

## Project

`tracker.project` is `owner/repo` or a repository URL. If it is missing or not
specific, **ask the owner for the repository URL**; do not assume the remote or
a previous project. Resolve it once and pass `-R <owner/repo>` on every command
(a shell in this checkout otherwise defaults to the wrong repo).

Check auth read-only with `gh auth status --hostname <host>`; on failure report
`Blocked` and ask the owner to authenticate. Never run an interactive login
yourself, and never echo `GH_TOKEN`.

## Operations

### list

```sh
gh issue list -R <owner/repo> --state open --limit 100 \
  --json number,title,labels,assignees,url
```

Filters: `--label`, `--assignee`, `--search`, `--state closed`.

### read

```sh
gh issue view <n> -R <owner/repo> \
  --json number,title,body,labels,assignees,comments,url
```

Show the body and comments. If it does not exist, say so; do not guess.

### create

1. Read `templates/issue.md`; start the body with `# <title>` and the template
   sections (Goal, Component, Scope, Non-goals, Acceptance checks, Verification,
   Risk tier, Depends on / related, Decisions). Remote trackers keep labels and
   assignees on the tracker, so no local `## Meta` section.
2. Show the exact `gh issue create` command and the full body.
3. After the yes:

```sh
gh issue create -R <owner/repo> --title "<title>" --body-file -
```

Read the new number/URL from the output and report it.

### comment

Show the text, then:

```sh
gh issue comment <n> -R <owner/repo> --body-file -
```

Never rewrite existing comments.

### update

Labels, assignees, title or body. A body change is **read-modify-write**: read
the full body first, change only the intended section, then resubmit it.

```sh
gh issue edit <n> -R <owner/repo> --add-label <l> --remove-label <l> \
  --add-assignee <user> --remove-assignee <user> --body-file -
```

Show the diff, then stop.

### close

GitHub can close with the final comment in one action (verify with
`gh issue close --help`; if `-c` is unavailable, comment then close are two
approvals):

```sh
gh issue close <n> -R <owner/repo> --comment "<final comment>"
```

### link

A PR created with `Closes #<n>` in its body is the native link. Also record the
URL in the issue body:

1. Read the body; ensure a `## Links` section exists.
2. Append `- PR: <url>` (skip an exact duplicate).
3. Show the new body, then `gh issue edit <n> -R <owner/repo> --body-file -`.

Never replace the whole body without carrying the existing sections forward.

## Pull requests and pipeline (read-only)

Reading the linked PR and pipeline state needs no approval:

```sh
gh pr view <pr> -R <owner/repo>   --json number,title,state,url,mergeStateStatus,statusCheckRollup
gh pr checks <pr> -R <owner/repo>
gh run list -R <owner/repo> --limit 10
```

Confirm the flags with `--help` on the installed version; if a read is
unavailable, report `not checked` with the reason.

## Errors

- No project/URL, wrong host, expired auth, 401/403/404, or a rate limit (429):
  report `Blocked` or `Partial` with the real output (no token); do not retry
  blindly.
- A missing issue or number: read/list first; do not create a duplicate.
- A body edit that would drop sections: stop and re-propose.
