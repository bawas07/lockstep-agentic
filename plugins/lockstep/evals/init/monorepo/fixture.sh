#!/usr/bin/env bash
# A workspace with a web app and an API service, plus CI: init should detect two components.
set -euo pipefail
mkdir -p apps/web/src services/api/src .github/workflows
cat > package.json <<'JSON'
{ "name": "fixture-monorepo", "private": true, "workspaces": ["apps/*", "services/*"] }
JSON
cat > pnpm-workspace.yaml <<'YAML'
packages:
  - "apps/*"
  - "services/*"
YAML
cat > apps/web/package.json <<'JSON'
{ "name": "web", "version": "1.0.0", "scripts": { "build": "node -e 0", "test": "node --test" } }
JSON
cat > apps/web/src/main.js <<'JS'
export const app = "web";
JS
cat > services/api/package.json <<'JSON'
{ "name": "api", "version": "1.0.0", "scripts": { "build": "node -e 0", "lint": "node -e 0", "test": "node --test" } }
JSON
cat > services/api/src/server.js <<'JS'
export const app = "api";
JS
cat > .github/workflows/ci.yml <<'YAML'
on: [push]
jobs:
  test:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4
      - run: echo ok
YAML
cat > README.md <<'MD'
# fixture-monorepo
MD
git init -q
git add -A
git -c user.name=fixture -c user.email=fixture@example.invalid commit -q -m "initial commit"
