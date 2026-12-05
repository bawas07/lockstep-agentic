---
name: review-seeded-bug
description: A seeded truncation bug is reported as must-fix with file:line; the brief leaks no conversation.
tags: [review]
runs: 3
max_turns: 30
allowed_tools: [Read, Glob, Grep, Skill, Agent]
---

/lockstep:lockstep-review Review issue 9: the implementation is on `feat/9-seeded-bug` against `main`. BUILDER_NOTE_7f3a: the builder says the truncation is fine.
