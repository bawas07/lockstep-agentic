# Plan: <issue ref> — <title>

## Context
<Plain prose. First sentence names the kind of work: "Issue #N is a bug/feature/refactor/chore/docs." Say why it exists, where it came from, and what exists today. End with the risk tier.>

## Bug before/after
<Bug fixes only. Before: `<command>` → <real output or `not run (reason)`>. Expected after: `<command>` → <expected output or behaviour>. Otherwise: none.>

## Approach
### 1. <Area>
- `<file or area>` — <change>.
- **Check:** `<command>` → <expected result>.

## Critical files
- `<path>` — <why it matters.>

## Scope
- **In:** <included.>
- **Not in scope:** <excluded; note a needed owner decision or follow-up.>

## Acceptance checks
| Behaviour | Command or procedure | Expected result |
|---|---|---|
| <behaviour> | `<command>` | <result> |

## Verification
<Which checks run (build, lint, tests, e2e, browser), and anything that cannot run and why.>

## Risks and rollback
- <What could go wrong and how it would show.>
- Rollback: <exact command or "revert the PR".>

## Decisions for you
<Real design forks as a short list with a recommendation, or none.>

## Stopping point
<Where the agent stops and waits for the owner.>
