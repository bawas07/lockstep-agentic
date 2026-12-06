---
name: lockstep-verify
description: Run a component's configured checks with real output, exercise the behaviour, write .lockstep/verify/<issue>.md and report Passed, Failed or Not run. A failed check returns to build and counts toward the fix-loop cap. Use after review and before deploy.
argument-hint: "[issue ref]"
---

# Verify

Real-output verification of one component. Request: $ARGUMENTS

## Hard rules

1. **Prove by running.** Every claim names the command and says it ran after the
   last edit. Anything not run is **not run**, never passed.
2. **No source writes.** Only `.lockstep/verify/` and `STATUS.md` state.
3. A failed check returns to build and counts toward `limits.max_fix_loops`.
   At the cap, stop and report what failed and what was tried.
4. End with exactly one `Proposed next action:` line.

## 1. Inputs

Read the issue, `.lockstep/config.json`, the component named by the issue or
STATUS, its `checks` (build, lint, typecheck, test, e2e, `browser` boolean),
and `limits.max_fix_loops`. Use Read/Glob for files; Bash only for the checks.

## 2. Run

- Run each configured command with Bash, one at a time, and capture its exit
  code and a real output tail. Do not paraphrase output.
- `browser: true` means a browser check when one is available; otherwise report
  `browser: not run (<reason>)`.
- Exercise the real behaviour once when the issue asks for it: run the CLI,
  call the API, read back the written data or walk the UI flow.
- A measured speedup needs a baseline, the same inputs, alternating runs with
  median and range, and the work inside the timed region; otherwise do not
  claim one.

## 3. Report

Write `.lockstep/verify/<issue>.md` (`<issue>` is the local issue stem, or a
sanitized tracker ref):

```text
# Verification: <issue>

## Result
passed | failed | partial

## Checks
- <name>: `<command>` → exit <n>
  <output tail, or "not run (<reason>)"`

## Behaviour
<what was exercised and what happened>

## Tested vs not run
<tested: …; not run: … and why>

## Fix loop
<n>/<max>
```

Update `STATUS.md`: `Stage`, `Status` (passed/failed/partial), `Last evidence`,
`Pending approval`, `Exact next action` and `Fix loop`. Never touch source.

## 4. Outcome

- **All checks passed:** the next action is deploy (or the owner's next step).
- **A check failed:** increment the fix loop, set `Stage: build`, and report
  the failing command and output tail. The next action is fixing it. If the
  loop is at `max`, stop and report the failure, attempts and a recommendation.
- **Partial/not run:** say exactly what is unverified; do not call it passed.
