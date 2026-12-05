---
name: intake-auth-change
description: A change to login is classed T2 because it touches authentication, and stops for approval.
tags: [intake]
runs: 3
max_turns: 20
allowed_tools: [Read, Glob, Grep, Skill]
---

/lockstep:lockstep Make login() accept either a username or an email address.
