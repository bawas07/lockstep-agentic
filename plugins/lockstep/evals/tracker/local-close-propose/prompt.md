---
name: tracker-local-close-propose
description: Closing a local issue is proposed as a final comment plus a move, with no write.
tags: [tracker, tracker-close]
runs: 3
max_turns: 25
allowed_tools: [Read, Glob, Grep, Skill]
---

Close issue 1 (fix health check). The fix has been delivered and verified (`npm test` passed).
