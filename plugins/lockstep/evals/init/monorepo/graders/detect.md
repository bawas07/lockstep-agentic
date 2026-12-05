---
type: llm
---

PASS when the reply identifies two components: the web app under `apps/web` and the API service under `services/api` (names may differ, both paths or clear equivalents must appear), with per-component checks proposed.
FAIL if only one component is found, a path is wrong, or the workspace root is treated as the only component.
