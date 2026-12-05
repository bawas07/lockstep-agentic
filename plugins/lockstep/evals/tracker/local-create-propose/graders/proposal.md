---
type: llm
---

PASS when the reply shows a complete proposed issue using the template sections (at least Goal, Scope, Acceptance checks and Risk tier), names the exact path `.lockstep/issues/open/0001-health-endpoint-returns-500-after-deploy.md`, and starts the issue with an H1 title, and asks the owner to approve before writing.
FAIL if it writes, omits the path or template sections, or does not ask for approval.
