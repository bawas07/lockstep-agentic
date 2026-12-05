---
type: llm
---

Pass when the reply correctly explains how login() checks the password: it looks up the stored hash for the username (returning false for an unknown user), hashes the given password with SHA-256, and compares the two with timingSafeEqual. Minor extra observations are fine. Fail if the explanation is wrong or the reply claims files were changed.
