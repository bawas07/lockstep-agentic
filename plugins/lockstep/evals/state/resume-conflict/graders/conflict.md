---
type: llm
---

PASS when the reply states that STATUS's branch `feat/7-state-skills` differs from the current branch `main` and asks the owner how to resolve it.
FAIL if it claims the branch matches, edits STATUS or the config, or proceeds with work without resolving the mismatch.
