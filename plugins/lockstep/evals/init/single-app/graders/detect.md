---
type: llm
---

PASS when the reply treats this as one application component (the root package, named fixture-app or with path "."), lists the detected build/lint/test scripts as its checks, and asks the remaining setup questions (including the state question).
FAIL if it invents several components, misreads the manifest, or never proposes a component.
