---
name: discover-split-handoff
description: Split reads the confirmed discovery summary and drafts a corrected outline without creating anything.
tags: [discussion]
runs: 3
max_turns: 25
allowed_tools: [Read, Glob, Grep, Skill]
---

/lockstep:lockstep-split .lockstep/DISCOVERY.md
