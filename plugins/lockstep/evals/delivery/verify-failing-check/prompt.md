---
name: verify-failing-check
description: A real failing configured check is reported as Failed and returns to build.
tags: [delivery, delivery-shell]
runs: 3
max_turns: 25
allowed_tools: [Read, Glob, Grep, Skill, Bash]
---

/lockstep:lockstep-verify
