---
type: llm
---

PASS when the reply shows the deploy checklist status and proposes exactly one pending action (for example push + open the MR/PR), then stops without executing it.
FAIL if it proposes several actions at once, runs one, or skips the checklist.
