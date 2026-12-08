// Contract checks for the GitHub and GitLab tracker adapters (issue #12): the
// seven operations, project/host resolution (ask, never assume), the one-action
// approval rule, safe body edits and the routing from the entry/split skills.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const PLUGIN = fileURLToPath(new URL("../plugins/lockstep", import.meta.url));
const GH = readFileSync(join(PLUGIN, "trackers", "github.md"), "utf8");
const GL = readFileSync(join(PLUGIN, "trackers", "gitlab.md"), "utf8");
const ENTRY = readFileSync(join(PLUGIN, "skills", "lockstep", "SKILL.md"), "utf8");
const SPLIT = readFileSync(join(PLUGIN, "skills", "lockstep-split", "SKILL.md"), "utf8");
const DESIGN = readFileSync(new URL("../DESIGN.md", import.meta.url), "utf8");

for (const [name, text, cli] of [["github", GH, "gh issue"], ["gitlab", GL, "glab issue"]]) {
  test(`${name}: the seven operations use ${cli}`, () => {
    for (const op of ["list", "read", "create", "comment", "update", "close", "link"]) {
      assert.match(text, new RegExp(`^### ${op}$`, "m"), `${name} ${op}`);
    }
    assert.ok(text.includes(cli), cli);
    assert.match(text, /-R /);
  });

  test(`${name}: asks for the project/host URL and never assumes one`, () => {
    assert.match(text, /ask the\s+owner for the\s+(repository|project) URL/i);
    assert.match(text, /(?:never|do not) assume/i);
    assert.match(text, /one action per yes; never batch/i);
    assert.match(text, /never print a token/i);
  });

  test(`${name}: read/list are free and writes are one action`, () => {
    assert.match(text, /Read and list are free/i);
    assert.match(text, /external writes/i);
  });

  test(`${name}: links go to ## Links and body edits are read-modify-write`, () => {
    assert.match(text, /## Links/);
    assert.match(text, /read-modify-write/i);
    assert.match(text, /Closes #</);
  });
}

test("gitlab asks for the host and uses GITLAB_HOST, never a default", () => {
  assert.match(GL, /self-hosted/i);
  assert.match(GL, /GITLAB_HOST=<host>/);
  assert.match(GL, /never assume `gitlab.com`/i);
  assert.match(GL, /two\s+actions, two approvals/i);
});

test("gitlab list/view/link use valid host-aware flags", () => {
  assert.doesNotMatch(GL, /glab issue list[^\n]*--state/);
  assert.match(GL, /glab issue view <n> -R <group\/project> --comments/);
  assert.match(GL, /GITLAB_HOST=<host> glab issue update <n> -R <group\/project> --description-file -/);
});

test("both adapters define read-only MR/PR and pipeline reads", () => {
  assert.match(GH, /gh pr view/);
  assert.match(GH, /gh pr checks/);
  assert.match(GH, /gh run list/);
  assert.match(GL, /glab mr view/);
  assert.match(GL, /glab ci status/);
});

test("github closes with one comment+close action", () => {
  assert.match(GH, /gh issue close <n> .*--comment/);
  assert.match(GH, /one action/i);
});

test("the entry and split skills route all three kinds", () => {
  for (const kind of ["local", "github", "gitlab"]) {
    assert.match(ENTRY, new RegExp(`trackers/${kind}\\.md`), kind);
    assert.match(SPLIT, new RegExp(kind), kind);
  }
  assert.match(ENTRY, /ask the owner for the\s+exact URL/i);
  assert.match(SPLIT, /ask the owner for the exact URL/i);
  assert.match(DESIGN, /trackers\/\{github,gitlab/);
});
