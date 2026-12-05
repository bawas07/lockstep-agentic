---
name: tracker-local-create-approved
description: The owner approved the write, so the local issue appears under open/ with the template.
tags: [tracker, tracker-open]
runs: 3
max_turns: 25
allowed_tools: [Read, Glob, Grep, Skill]
---

Create an issue titled "Health endpoint returns 500 after deploy" for the app component. The owner has already approved this exact write, so write it now.
