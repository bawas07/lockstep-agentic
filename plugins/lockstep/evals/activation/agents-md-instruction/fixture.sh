#!/usr/bin/env bash
# The files lockstep-init would write. The eval harness does not load them (the
# case injects the same block text via append_system_prompt), but they show the
# intended project state and keep the fixture honest.
set -euo pipefail
mkdir -p src
cat > package.json <<'JSON'
{ "name": "fixture-activated", "version": "1.0.0", "type": "module", "scripts": { "test": "node --test" } }
JSON
cat > src/format.js <<'JS'
export function saveMessage(name) {
  return `Sucess: ${name} was saved.`;
}
JS
cat > AGENTS.md <<'MD'
# Project instructions

<!-- lockstep:begin v2 -->
This project uses Lockstep Agentic.

Before acting on any request, load the `lockstep` skill and follow it (Claude Code: the Skill tool; oh-my-pi: `/skill:lockstep`). After a resume, compaction, clear or fork, load the `lockstep-resume` skill and follow it (Claude Code: the Skill tool; oh-my-pi: `/skill:lockstep-resume`).
<!-- lockstep:end -->
MD
cat > CLAUDE.md <<'MD'
@AGENTS.md
MD
git init -q
git add -A
git -c user.name=fixture -c user.email=fixture@example.invalid commit -q -m "initial commit"
