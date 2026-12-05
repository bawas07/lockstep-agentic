# Local tracker (Markdown files)

Use this adapter when a component in `.lockstep/config.json` has
`"tracker": { "kind": "local", ... }`. The tracker root is that component's
`tracker.path` (relative to the project root; `lockstep-init` proposes
`.lockstep/issues`). Issues live under:

```text
<tracker root>/open/NNNN-<slug>.md
<tracker root>/closed/NNNN-<slug>.md
```

**Read and list need no approval. Create, comment, update, close and link are
writes: show the exact path and content (or diff), then stop and ask. Write only
after the owner's explicit yes for that action.** Never silently change an
approved proposal: re-read the target before writing; if the number, path,
content, source or destination changed, re-propose.

## Numbering and slugs

- `NNNN` is the next free number: the highest numeric filename prefix across
  `open/` and `closed/`, plus one. Keep it across closed issues; never reuse.
  Zero-pad to four digits (`0001`); above 9999 use the natural digits.
- `<slug>` is the title lowercased, ASCII letters and digits kept, every run of
  other characters turned into `-`, trimmed, max 50 characters. Empty → `issue`.
- Every issue starts with `# <title>` (the exact title from the request), then
  the template sections. `list` reads the title from that heading and falls
  back to the slug only when it is missing.
- List sorts by the numeric prefix, not lexicographically.
- Never overwrite a file. If the chosen path exists after approval, re-read,
  recompute the number and re-propose.

## The seven operations

### list

Show the open queue: number, title (the `#` heading), component, risk tier, and
depends/blocked state, sorted numerically. Free reads:

- `list --closed` also shows `closed/`.
- `list --component <name>` filters by the component line.
- `list --all` shows both.

### read

`read <n>`: find `open/<n>-*.md`, else `closed/<n>-*.md`, and show the body and
comments. If neither exists, say so and show the nearest numbers.

### create

1. Start with `# <title>` (the exact title from the request). Then read
   `templates/issue.md` and use its sections in order: Goal, Component, Scope,
   Non-goals, Acceptance checks, Verification, Risk tier (with a reason),
   Depends on / related, Decisions.
2. Add the local-only `## Meta` section after Risk tier:
   `- Status: open`, `- Labels: —`, `- Assignee: —`.
3. Compose the full file, number and slug it, and choose the `open/` path.
4. Show the exact path and the complete content, then stop for approval.
5. After the yes: re-check the path and number, write the file, and report the
   path. Create the tracker folders if they do not exist.

### comment

Append to `## Comments` (create the section at the end once). Each entry:

```text
### YYYY-MM-DD — <author or session>
<text>
```

Show the added text and the file path, then stop. Never rewrite existing
comments.

### update

Edit only the named sections or fields. `## Meta` holds `Status`, `Labels` and
`Assignee`; a status update does not close an issue (use `close`). Preserve
comments, links and all untouched text; show a unified diff, then stop. If an
update would change an approved plan, say so and propose it as a new change.

### close

1. Preflight: the source exists and the destination `closed/<same name>` does
   not.
2. Compose the final comment (what was delivered and why it is closed) and set
   `## Meta` `Status: closed`.
3. Show the final comment, the Meta change, the source and the destination,
   then stop.
4. After the yes: append the comment and update Meta, then move the file with
   `git mv` when it is tracked, otherwise `mv` (create `closed/` if it does not
   exist). If the comment lands but the
   move fails, report `Partial` with the exact failure; never claim it closed.

### link

Add `## Links` at the end (create once) with one line per link:

```text
- <kind>: <ref>
```

`kind` is `pr`, `issue`, `commit`, `doc` or `other`; `<ref>` is a number, URL or
path. Skip an exact duplicate. Show the added lines, then stop.

## Errors

- No `.lockstep/config.json` or no local tracker: say so; never guess a folder.
- More than one local component: use the one the request names; ask only when
  the component or root is unspecified. Never merge trackers.
- A missing or ambiguous issue number: report it and list the nearest numbers.
- A collision, a changed source or a failed move: stop and report `Partial`;
  do not work around it silently.
