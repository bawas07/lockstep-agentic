# AGENTS.md

This repository builds **Lockstep Agentic**, a human-approved workflow for
coding agents (a Claude Code plugin in `plugins/lockstep/`, oh-my-pi next).

Before any work, read **[docs/HANDOFF.md](docs/HANDOFF.md)** (state, what is
next, process, guardrails), then [DESIGN.md](DESIGN.md) and
[docs/BUILD-PLAN.md](docs/BUILD-PLAN.md).

Non-negotiable:

1. Explain your plan to the owner before changing anything.
2. Every commit, push, PR, merge, issue write, publish or external message needs
   the owner's explicit yes for that action.
3. One issue at a time: plan → fresh critique → owner approval → build → fresh
   review → owner-approved delivery (squash merge). Fix-loop cap: 3.
4. Prove by running (`npm test`; `npm run eval -- --tag <tag>` costs money: keep
   it narrow and tell the owner before spending more than about $5).
5. Do not delete files outside temp dirs you created; never read or print secrets.
