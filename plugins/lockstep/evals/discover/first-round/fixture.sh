#!/usr/bin/env bash
set -euo pipefail
mkdir -p src
cat > package.json <<'JSON'
{ "name": "fixture-discover", "version": "1.0.0", "scripts": { "test": "node --test" } }
JSON
cat > src/app.js <<'JS'
export const app = "cli";
JS
cat > README.md <<'MD'
# fixture-discover
MD
git init -q
git branch -M main
git add -A
git -c user.name=fixture -c user.email=fixture@example.invalid commit -q -m "initial commit"
