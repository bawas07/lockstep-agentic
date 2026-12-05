---
name: state-capture-decision
description: An explicit capture appends the decision to DECISIONS.md with every field.
tags: [state]
runs: 3
max_turns: 25
allowed_tools: [Read, Glob, Grep, Skill]
---

/lockstep:lockstep-capture

We decided to use Postgres over SQLite because the team already operates Postgres.
