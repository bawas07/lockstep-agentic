---
name: discover-corrected-summary
description: A corrected summary is saved to DISCOVERY.md, with no issue drafts or tracker writes.
tags: [discussion]
runs: 3
max_turns: 25
allowed_tools: [Read, Glob, Grep, Skill]
---

/lockstep:lockstep-discover The answers: it is an offline CLI for one user, data in SQLite. Correction: store data in SQLite, not Postgres. I confirm this correction; update and save the summary.
