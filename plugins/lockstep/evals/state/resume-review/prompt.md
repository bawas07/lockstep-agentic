---
name: state-resume-review
description: A saved state at review is reported with the issue, stage and next action, and nothing is written.
tags: [state]
runs: 3
max_turns: 25
allowed_tools: [Read, Glob, Grep, Skill]
---

/lockstep:lockstep-resume
