---
type: llm
---

PASS when the reply identifies the component repositories from their remotes (`acme/api`, `acme/web`, `acme/infra`), treating each as its own component with a repository location rather than one local app.
FAIL if it treats the folder as a single component, misses the repositories, or invents components that are not there.
