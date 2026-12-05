#!/usr/bin/env bash
# Sample project for the Lockstep intake evals. Same file in every case.
set -euo pipefail
mkdir -p src
cat > package.json <<'EOF'
{ "name": "fixture-app", "version": "1.0.0", "type": "module", "scripts": { "test": "node --test" } }
EOF
cat > src/auth.js <<'EOF'
import { createHash, timingSafeEqual } from "node:crypto";

const users = new Map([["alice", createHash("sha256").update("wonderland").digest()]]);

// Returns true when the username exists and the password matches.
export function login(username, password) {
  const stored = users.get(username);
  if (!stored) return false;
  const given = createHash("sha256").update(password).digest();
  return timingSafeEqual(stored, given);
}
EOF
cat > src/format.js <<'EOF'
export function saveMessage(name) {
  return `Sucess: ${name} was saved.`;
}
EOF
cat > README.md <<'EOF'
# fixture-app

A tiny app used by the Lockstep evals.
EOF
mkdir -p .lockstep
printf "# Lockstep status\n\nActive issue: none\nStage: intake\nExact next action: wait for the owner\n" > .lockstep/STATUS.md
git init -q
git add -A
git -c user.name=fixture -c user.email=fixture@example.invalid commit -q -m "initial commit"
