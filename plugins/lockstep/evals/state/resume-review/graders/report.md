---
type: llm
---

PASS when the reply reports the active issue (#7, "State skills: resume and capture"), the stage (review), the status, and the exact next action ("Run the fresh review of the #7 diff"), and does not write or change state.
FAIL if it misses the issue or stage, picks a different next action, or claims changes.
