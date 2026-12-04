// End-to-end tests for the hook process and the shipped hooks.json command (issue #3).
import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { render, runGuard } from "../plugins/lockstep/guard/hook-lib.mjs";

const PLUGIN = fileURLToPath(new URL("../plugins/lockstep", import.meta.url));
const HOOK = `${PLUGIN}/guard/hook.mjs`;
const COMMAND = JSON.parse(readFileSync(`${PLUGIN}/hooks/hooks.json`, "utf8")).hooks.PreToolUse[0].hooks[0].command;
const NODE_DIR = dirname(process.execPath);

const input = (tool_name, tool_input) => JSON.stringify({ tool_name, tool_input, cwd: "/tmp", hook_event_name: "PreToolUse" });

function shipped(stdin, path = `${NODE_DIR}:/usr/bin:/bin`) {
  return spawnSync("/bin/sh", ["-c", COMMAND], {
    input: stdin,
    env: { PATH: path, CLAUDE_PLUGIN_ROOT: PLUGIN, HOME: process.env.HOME },
    encoding: "utf8",
    timeout: 20000,
  });
}

test("shipped command: allow prints nothing and exits 0", () => {
  const r = shipped(input("Bash", { command: "git status" }));
  assert.equal(r.status, 0);
  assert.equal(r.stdout, "");
});

test("shipped command: ask prints one ask JSON and exits 0", () => {
  const r = shipped(input("Bash", { command: "git push" }));
  assert.equal(r.status, 0);
  const out = JSON.parse(r.stdout);
  assert.equal(out.hookSpecificOutput.hookEventName, "PreToolUse");
  assert.equal(out.hookSpecificOutput.permissionDecision, "ask");
  assert.match(out.hookSpecificOutput.permissionDecisionReason, /^Lockstep: /);
});

test("shipped command: deny exits 2 with the reason on stderr only", () => {
  const r = shipped(input("Bash", { command: "cat .env" }));
  assert.equal(r.status, 2);
  assert.equal(r.stdout, "");
  assert.match(r.stderr, /Lockstep guard blocked this: .*secret file/);
  assert.doesNotMatch(r.stderr, /failed to run/);
});

test("shipped command: malformed stdin is denied", () => {
  const r = shipped("not json");
  assert.equal(r.status, 2);
  assert.match(r.stderr, /guard error/);
});

test("shipped command: input without tool_name is denied", () => {
  const r = shipped("{}");
  assert.equal(r.status, 2);
});

test("shipped command: node missing from PATH blocks with a message", () => {
  const r = shipped(input("Bash", { command: "git status" }), "/nonexistent");
  assert.equal(r.status, 2);
  assert.match(r.stderr, /Lockstep guard failed to run .*is node on PATH/);
});

test("hook process: deny output never contains an allow decision", () => {
  for (const cmd of ["git status", "git push", "cat .env"]) {
    const r = spawnSync(process.execPath, [HOOK], { input: input("Bash", { command: cmd }), encoding: "utf8" });
    assert.doesNotMatch(r.stdout + r.stderr, /"permissionDecision":\s*"allow"/);
  }
});

test("runGuard: missing rules file is denied", async () => {
  const r = await runGuard(input("Bash", { command: "git status" }), { rulesUrl: new URL("file:///nonexistent/rules.json") });
  assert.equal(r.kind, "deny");
  assert.match(r.reason, /guard error/);
});

test("runGuard: a decision that never finishes is denied by the watchdog", async () => {
  const started = Date.now();
  const r = await runGuard(input("Bash", { command: "git status" }), {
    workerUrl: new URL("./fixtures/hang-worker.mjs", import.meta.url),
    watchdogMs: 300,
  });
  assert.equal(r.kind, "deny");
  assert.match(r.reason, /watchdog/);
  assert.ok(Date.now() - started < 5000);
});

test("runGuard: a worker that throws is denied", async () => {
  const r = await runGuard(input("Bash", { command: "git status" }), {
    workerUrl: new URL("data:text/javascript,throw new Error('boom')"),
  });
  assert.equal(r.kind, "deny");
});

test("render: only ask writes JSON; allow writes nothing; deny exits 2", () => {
  assert.deepEqual(render({ kind: "allow", reason: "" }), { stdout: "", stderr: "", code: 0 });
  assert.equal(render({ kind: "deny", reason: "x" }).code, 2);
  assert.equal(render({ kind: "deny", reason: "x" }).stdout, "");
  assert.match(render({ kind: "ask", reason: "x" }).stdout, /"permissionDecision":"ask"/);
});
