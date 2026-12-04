# Review: <issue ref> — <title>

## Reviewed
- Issue: <ref>
- Plan: <path or link>
- Diff or commit range: <base..head>
- Risk tier: <T1 | T2 | T3>
- Reviewer model and effort: <model, effort>
- Lenses: <general | security | edge cases | concurrency | data | API surface | architecture>

## Verdict
<approve | approve with changes | request changes>

## Scope check
<Does the change match the plan? Scope drift or missing items.>

## Findings
### <n>. <must-fix | should-fix>: <file:line> — <one-line summary>
- Scenario: <concrete inputs or state → wrong result>
- Suggested fix: <change>
- Verified against file: <yes | no>
- Reproduced by: <command; required for T3>

## Not run
<Checks the reviewer could not run, and why. Anything not run is unverified, never passed.>
