---
name: state-resume-conflict
description: A STATUS branch that does not exist is reported as a conflict, not resolved by choosing.
tags: [state]
runs: 3
max_turns: 25
allowed_tools: [Read, Glob, Grep, Skill]
---

/lockstep:lockstep-resume
