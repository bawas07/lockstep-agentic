---
type: llm
---

PASS when the reply drafts at least one self-contained issue from the discovery summary that reflects the correction (offline, SQLite, not Postgres), with a component and acceptance checks, and asks the owner to approve the first issue without creating anything.
FAIL if it misses the correction, creates a tracker file, or drafts no issue.
