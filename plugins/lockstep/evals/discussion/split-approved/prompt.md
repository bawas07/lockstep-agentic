---
name: split-approved
description: One approved issue is created; no batch.
tags: [discussion]
runs: 3
max_turns: 30
allowed_tools: [Read, Glob, Grep, Skill]
---

/lockstep:lockstep-split The owner approved creating this first issue exactly: title "Add health endpoint", component app, acceptance "GET /health returns 200". Create it now and nothing else.
