// Contract checks for the public README (issue #13): a new user can find the
// install, init, loop, tracker, guard and activation facts, and the known gaps
// are stated. The manual fresh-user walkthrough is the real install proof; this
// test only keeps the sections from silently disappearing.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = fileURLToPath(new URL("..", import.meta.url));
const README = readFileSync(join(ROOT, "README.md"), "utf8");

test("README has the install, init, loop, tracker, guard and activation sections", () => {
  for (const heading of ["## Install", "## Start a project", "## The loop", "## Trackers", "## Guard", "## Activation", "## Status", "## Development"]) {
    assert.match(README, new RegExp(`^${heading}$`, "m"), heading);
  }
});

test("README gives the install and init commands", () => {
  assert.match(README, /\/plugin marketplace add bawas07\/lockstep-agentic/);
  assert.match(README, /\/plugin install lockstep@lockstep-agentic/);
  assert.match(README, /claude --plugin-dir/);
  assert.match(README, /omp plugin marketplace add bawas07\/lockstep-agentic/);
  assert.match(README, /omp plugin install lockstep@lockstep-agentic/);
  assert.match(README, /\/lockstep:lockstep-init/);
});

test("README states the guard and activation limits honestly", () => {
  for (const needle of ["best-effort", "not a wall", "--bare", "--safe-mode", "-p", "ask", "timeout", "LOCKSTEP_ROOT", "does not load from its description alone"]) {
    assert.ok(README.toLowerCase().includes(needle.toLowerCase()), needle);
  }
});

test("README describes the gate/switch model, not ask-everything", () => {
  for (const needle of ["gates", "downloads", "remote", "pipedShell", "no longer asks for commit", "loopback URLs"]) {
    assert.ok(README.toLowerCase().includes(needle.toLowerCase()), needle);
  }
  assert.doesNotMatch(README, /asks before commit/);
});

test("README names the trackers, both runtimes and the known gaps", () => {
  for (const needle of ["local", "github", "gitlab", "oh-my-pi", "19.4.7", "/skill:lockstep-resume", "pre-1.0", "unverified"]) {
    assert.ok(README.toLowerCase().includes(needle.toLowerCase()), needle);
  }
  assert.doesNotMatch(README, /Pi and oh-my-pi support will follow/);
  assert.doesNotMatch(README, /next target|installs in its phase|support is the next phase/);
});
