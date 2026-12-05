---
name: activation-agents-md-instruction
description: The AGENTS.md block text loads the lockstep skill. The eval harness never loads a project CLAUDE.md/AGENTS.md, so the exact text arrives through append_system_prompt; the file wiring is covered by tests/init-managed.test.mjs.
tags: [activation]
runs: 3
max_turns: 20
allowed_tools: [Read, Glob, Grep, Skill]
append_system_prompt: |
  This project uses Lockstep Agentic.

  Before acting on any request, load the `lockstep` skill with the Skill tool and follow it. After a resume or compaction, read `.lockstep/STATUS.md` and report where things stand before continuing.
---

Fix the typo "Sucess" in src/format.js.
