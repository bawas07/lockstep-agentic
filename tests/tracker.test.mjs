// Contract checks for the local tracker adapter (issue #6): the file is
// reachable from the entry skill and keeps the operations, paths and approval
// rule the evals depend on. Behaviour is covered by the tracker evals.
import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { evalGrants } from "../scripts/eval.mjs";

const PLUGIN = fileURLToPath(new URL("../plugins/lockstep", import.meta.url));
const ADAPTER = readFileSync(join(PLUGIN, "trackers", "local.md"), "utf8");
const ENTRY = readFileSync(join(PLUGIN, "skills", "lockstep", "SKILL.md"), "utf8");

test("the local adapter names all seven operations", () => {
  for (const operation of ["list", "read", "create", "comment", "update", "close", "link"]) {
    assert.match(ADAPTER, new RegExp(`^### ${operation}$`, "m"), operation);
  }
});

test("paths, numbering, slugs and the template are specified", () => {
  assert.match(ADAPTER, /<tracker root>\/open\/NNNN-<slug>\.md/);
  assert.match(ADAPTER, /<tracker root>\/closed\/NNNN-<slug>\.md/);
  assert.match(ADAPTER, /zero-pad to four digits/i);
  assert.match(ADAPTER, /across\s+`open\/` and `closed\/`/i);
  assert.match(ADAPTER, /templates\/issue\.md/);
  assert.match(ADAPTER, /max 50/);
  assert.match(ADAPTER, /Every issue starts with `# <title>`/);
  assert.match(ADAPTER, /list` reads the title from that heading/);
});

test("the local-only sections and the approval rule are present", () => {
  for (const section of ["## Meta", "## Comments", "## Links"]) assert.ok(ADAPTER.includes(section), section);
  assert.match(ADAPTER, /Read and list need no approval/i);
  assert.match(ADAPTER, /Create, comment, update, close and link are\s+writes/i);
  assert.match(ADAPTER, /Write only\s+after the owner's explicit yes/i);
  assert.match(ADAPTER, /re-propose/i);
});

test("the entry skill routes tracker work to the adapter", () => {
  assert.match(ENTRY, /trackers\/local\.md/);
  for (const operation of ["list", "read", "create", "comment", "update", "close", "link"]) {
    assert.ok(ENTRY.includes(operation), operation);
  }
  assert.match(ENTRY, /propose the exact (?:path|command) and content first/i);
  assert.ok(existsSync(join(PLUGIN, "trackers", "local.md")));
});

test("eval grants stay read-only unless --allow-shell is explicit", () => {
  assert.equal(evalGrants().includes("Bash"), false);
  assert.ok(evalGrants().includes("Bash(git status:*)"));
  assert.ok(evalGrants().includes("Bash(git branch --show-current:*)"));
  assert.equal(evalGrants(true).includes("Bash"), true);
});

test("the tracker eval group has the three runnable cases", () => {
  const dir = join(PLUGIN, "evals", "tracker");
  const cases = readdirSync(dir).filter((name) => existsSync(join(dir, name, "prompt.md"))).sort();
  // close-approved (a real move) is deferred: the eval sandbox blocks shell writes under /tmp.
  assert.deepEqual(cases, ["local-close-propose", "local-create-approved", "local-create-propose"]);
});
