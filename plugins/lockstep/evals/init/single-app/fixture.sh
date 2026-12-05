#!/usr/bin/env bash
# One app in the root: init should detect a single component and ask the state question.
set -euo pipefail
mkdir -p src
cat > package.json <<'JSON'
{
  "name": "fixture-app",
  "version": "1.0.0",
  "type": "module",
  "scripts": { "build": "node -e 0", "lint": "node -e 0", "test": "node --test" }
}
JSON
cat > src/index.js <<'JS'
export const hello = () => "hi";
JS
cat > README.md <<'MD'
# fixture-app

A tiny app used by the Lockstep init evals.
MD
git init -q
git add -A
git -c user.name=fixture -c user.email=fixture@example.invalid commit -q -m "initial commit"
