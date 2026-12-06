---
name: deploy-one-action
description: The deploy skill shows the checklist and proposes exactly one action, without executing it.
tags: [delivery, delivery-noshell]
runs: 3
max_turns: 25
allowed_tools: [Read, Glob, Grep, Skill]
---

/lockstep:lockstep-deploy
