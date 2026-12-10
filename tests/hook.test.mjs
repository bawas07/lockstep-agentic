// End-to-end tests for the hook process and the shipped hooks.json command (issue #3).
import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { render, runGuard } from "../plugins/lockstep/guard/hook-lib.mjs";

const PLUGIN = fileURLToPath(new URL("../plugins/lockstep", import.meta.url));
const HOOK = `${PLUGIN}/guard/hook.mjs`;
const COMMAND = JSON.parse(readFileSync(`${PLUGIN}/hooks/hooks.json`, "utf8")).hooks.PreToolUse[0].hooks[0].command;
const NODE_DIR = dirname(process.execPath);

const input = (tool_name, tool_input) => JSON.stringify({ tool_name, tool_input, cwd: "/tmp", hook_event_name: "PreToolUse" });

function shipped(stdin, path = `${NODE_DIR}:/usr/bin:/bin`, extraEnv = {}) {
  return spawnSync("/bin/sh", ["-c", COMMAND], {
    input: stdin,
    env: { PATH: path, CLAUDE_PLUGIN_ROOT: PLUGIN, HOME: process.env.HOME, ...extraEnv },
    encoding: "utf8",
    timeout: 20000,
  });
}

function withTemp(fn) {
  const dir = mkdtempSync(join(tmpdir(), "lockstep-hook-"));
  try {
    return fn(dir);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

function writeUserConfig(dir, value) {
  const file = join(dir, "cfg", "lockstep", "config.json");
  mkdirSync(join(dir, "cfg", "lockstep"), { recursive: true });
  writeFileSync(file, typeof value === "string" ? value : JSON.stringify(value));
  return file;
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

// ---- Issue #5: per-user guard preferences ----

test("shipped command: user homeExempt allows a home file and still denies a key", () =>
  withTemp((dir) => {
    const env = { HOME: join(dir, "home"), XDG_CONFIG_HOME: join(dir, "cfg") };
    writeUserConfig(dir, { schemaVersion: 1, guard: { secrets: { homeExempt: ["~/.ssh/config"] } } });
    assert.equal(shipped(input("Bash", { command: "cat ~/.ssh/config" }), undefined, env).stdout, "");
    const denied = shipped(input("Bash", { command: "cat ~/.ssh/id_rsa" }), undefined, env);
    assert.equal(denied.status, 2);
    assert.match(denied.stderr, /secret/);
  }));

test("shipped command: optionalInstalls.enabled false allows a declared download", () =>
  withTemp((dir) => {
    const env = { HOME: join(dir, "home"), XDG_CONFIG_HOME: join(dir, "cfg") };
    writeUserConfig(dir, { schemaVersion: 1, guard: { downloads: "ask", optionalInstalls: { enabled: false } } });
    assert.equal(shipped(input("Bash", { command: "go mod download" }), undefined, env).stdout, "");
  }));

test("shipped command: optionalInstalls.enabled true asks when downloads is ask; the shipped default passes (#40)", () =>
  withTemp((dir) => {
    const env = { HOME: join(dir, "home"), XDG_CONFIG_HOME: join(dir, "cfg") };
    writeUserConfig(dir, { schemaVersion: 1, guard: { downloads: "ask", optionalInstalls: { enabled: true } } });
    const r = shipped(input("Bash", { command: "go mod download" }), undefined, env);
    assert.equal(r.status, 0);
    assert.equal(JSON.parse(r.stdout).hookSpecificOutput.permissionDecision, "ask");
    writeUserConfig(dir, { schemaVersion: 1, guard: { optionalInstalls: { enabled: true } } });
    const dflt = shipped(input("Bash", { command: "go mod download" }), undefined, env);
    assert.equal(dflt.stdout, "", "downloads defaults to allow");
  }));

test("shipped command: a malformed user config falls back to the shipped defaults", () =>
  withTemp((dir) => {
    const env = { HOME: join(dir, "home"), XDG_CONFIG_HOME: join(dir, "cfg") };
    writeUserConfig(dir, "{nope");
    const allowed = shipped(input("Bash", { command: "git status" }), undefined, env);
    assert.equal(allowed.status, 0);
    assert.equal(allowed.stdout, "");
    assert.match(allowed.stderr, /ignoring .*invalid JSON/);
    assert.equal(shipped(input("Bash", { command: "cat ~/.ssh/id_rsa" }), undefined, env).status, 2);
  }));

test("shipped command: writing the user config asks, via Write and via a redirect", () =>
  withTemp((dir) => {
    const env = { HOME: join(dir, "home"), XDG_CONFIG_HOME: join(dir, "cfg") };
    const file = join(dir, "cfg", "lockstep", "config.json");
    for (const stdin of [input("Write", { file_path: file }), input("Bash", { command: `echo '{}' > ${file}` })]) {
      const r = shipped(stdin, undefined, env);
      assert.equal(r.status, 0);
      assert.equal(JSON.parse(r.stdout).hookSpecificOutput.permissionDecision, "ask");
      assert.match(JSON.parse(r.stdout).hookSpecificOutput.permissionDecisionReason, /guard preferences/);
    }
  }));

// ---- Issue #33: switches, per project root ----

test("shipped command: downloads allow for the launch folder only when the global value is ask; gates still ask", () =>
  withTemp((dir) => {
    const proj = join(dir, "proj");
    const other = join(dir, "other");
    mkdirSync(proj);
    mkdirSync(other);
    writeUserConfig(dir, { schemaVersion: 1, guard: { downloads: "ask", projects: { [proj]: { downloads: "allow" } } } });
    const env = { HOME: join(dir, "home"), XDG_CONFIG_HOME: join(dir, "cfg") };
    const npx = input("Bash", { command: "npx jest src/a.spec.ts" });
    const here = shipped(npx, undefined, { ...env, CLAUDE_PROJECT_DIR: proj });
    assert.equal(here.status, 0);
    assert.equal(here.stdout, "");
    const there = shipped(npx, undefined, { ...env, CLAUDE_PROJECT_DIR: other });
    assert.equal(JSON.parse(there.stdout).hookSpecificOutput.permissionDecision, "ask");
    const push = shipped(input("Bash", { command: "npx jest && git push" }), undefined, { ...env, CLAUDE_PROJECT_DIR: proj });
    assert.equal(JSON.parse(push.stdout).hookSpecificOutput.permissionDecision, "ask");
  }));

test("shipped command: a committed project config cannot relax the guard", () =>
  withTemp((dir) => {
    const proj = join(dir, "proj");
    mkdirSync(join(proj, ".lockstep"), { recursive: true });
    writeFileSync(join(proj, ".lockstep", "config.json"), JSON.stringify({ guard: { downloads: "allow", pipedShell: "allow" } }));
    const env = { HOME: join(dir, "home"), XDG_CONFIG_HOME: join(dir, "cfg"), CLAUDE_PROJECT_DIR: proj };
    for (const command of ["ssh host", "echo ls | sh"]) {
      const r = shipped(JSON.stringify({ tool_name: "Bash", tool_input: { command }, cwd: proj, hook_event_name: "PreToolUse" }), undefined, env);
      assert.equal(JSON.parse(r.stdout).hookSpecificOutput.permissionDecision, "ask", command);
    }
  }));

test("shipped command: an invalid switch value keeps the shipped defaults and warns", () =>
  withTemp((dir) => {
    writeUserConfig(dir, { schemaVersion: 1, guard: { pipedShell: "yes" } });
    const env = { HOME: join(dir, "home"), XDG_CONFIG_HOME: join(dir, "cfg") };
    const r = shipped(input("Bash", { command: "echo ls | sh" }), undefined, env);
    assert.equal(JSON.parse(r.stdout).hookSpecificOutput.permissionDecision, "ask");
    assert.match(r.stderr, /ignoring .*guard\.pipedShell/);
    // Known risk (#40): an invalid file is ignored as a whole, so a user's
    // downloads: ask is lost and the shipped downloads: allow applies.
    writeUserConfig(dir, { schemaVersion: 1, guard: { downloads: "ask", pipedShell: "yes" } });
    const lost = shipped(input("Bash", { command: "npx jest" }), undefined, env);
    assert.equal(lost.stdout, "");
    assert.match(lost.stderr, /ignoring/);
  }));
