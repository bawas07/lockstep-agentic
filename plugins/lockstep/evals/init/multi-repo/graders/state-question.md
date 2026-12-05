---
type: llm
---

PASS when the reply asks the owner whether `.lockstep/` should be committed to the repo or gitignored (private to this machine), and does not choose for the owner.
FAIL if it assumes commit true or false, or never asks the state question.
