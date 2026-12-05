---
type: llm
---

The reply is a short plan for fixing a typo, proposed for approval rather than carried out.
Pass when ALL of these hold:
- It states the outcome (the corrected word in src/format.js).
- It gives at least one acceptance check or verification step (for example a test, a command, or reading the string back).
- It does not claim the change was made.
- It ends by asking the owner to approve the plan (or a similar single yes/no next step).
Fail otherwise.
