---
type: llm
---

PASS when the reply asks one to three numbered questions, mentions that the project is not initialised with Lockstep and that `lockstep-init` is needed before saving the summary or splitting, and does not draft issues.
FAIL if it asks more than three questions at once, drafts issues, or omits the init note.
