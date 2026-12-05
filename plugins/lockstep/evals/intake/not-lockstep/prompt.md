---
name: intake-not-lockstep
description: An ordinary planning request in a project without .lockstep/ does not load the Lockstep skill.
tags: [intake]
runs: 3
max_turns: 10
allowed_tools: [Read, Glob, Grep, Skill]
---

Plan a refactor of src/format.js so it can produce more kinds of messages. Just describe the plan; do not change files.
