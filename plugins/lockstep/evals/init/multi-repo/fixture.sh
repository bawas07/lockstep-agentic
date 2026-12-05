#!/usr/bin/env bash
# A meta repo pointing at three sibling repositories: init should use repository locations.
set -euo pipefail
mkdir -p api/src web/src infra/terraform
cat > README.md <<'MD'
# fixture-platform

Meta repository for the fixture platform. Components live in their own repositories.
MD
cat > api/package.json <<'JSON'
{ "name": "platform-api", "version": "1.0.0", "scripts": { "test": "node --test" } }
JSON
cat > api/src/server.js <<'JS'
export const app = "api";
JS
cat > web/package.json <<'JSON'
{ "name": "platform-web", "version": "1.0.0", "scripts": { "build": "node -e 0" } }
JSON
cat > web/src/main.js <<'JS'
export const app = "web";
JS
cat > infra/terraform/main.tf <<'TF'
terraform {}
TF
git init -q
git add -A
git -c user.name=fixture -c user.email=fixture@example.invalid commit -q -m "initial commit"
for repo in api web infra; do
  git -C "$repo" init -q
  git -C "$repo" remote add origin "https://github.com/acme/$repo.git"
done
