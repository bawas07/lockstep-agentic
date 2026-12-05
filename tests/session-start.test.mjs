// Tests for the SessionStart hook (issue #19). Hermetic: every case builds its
// own temp folders, and the hook process gets a temp HOME.
import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { activationContext, findLockstepRoot } from "../plugins/lockstep/hooks/session-start.mjs";

const PLUGIN = fileURLToPath(new URL("../plugins/lockstep", import.meta.url));
const HOOK = `${PLUGIN}/hooks/session-start.mjs`;
const HOOKS = JSON.parse(readFileSync(`${PLUGIN}/hooks/hooks.json`, "utf8"));

function withTemp(fn) {
  const dir = mkdtempSync(join(tmpdir(), "lockstep-ss-"));
  try {
    return fn(dir);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

function project(dir) {
  const p = join(dir, "proj");
  mkdirSync(join(p, ".lockstep"), { recursive: true });
  mkdirSync(join(p, "src"));
  return p;
}

function runHook(stdin, { cwd, env = {} } = {}) {
  return spawnSync(process.execPath, [HOOK], {
    input: stdin,
    cwd,
    env: { PATH: process.env.PATH, HOME: cwd ?? tmpdir(), ...env },
    encoding: "utf8",
    timeout: 10000,
  });
}

test("project with .lockstep/ in the current folder: context tells the agent to load the skill", () =>
  withTemp((dir) => {
    const p = project(dir);
    const r = runHook(JSON.stringify({ cwd: p, source: "startup", hook_event_name: "SessionStart" }), { cwd: dir });
    assert.equal(r.status, 0, r.stderr);
    const out = JSON.parse(r.stdout);
    assert.equal(out.hookSpecificOutput.hookEventName, "SessionStart");
    const text = out.hookSpecificOutput.additionalContext;
    assert.match(text, /load the `lockstep` skill/);
    assert.ok(text.includes(p), "names the project folder");
    assert.doesNotMatch(text, /resumed, compacted or forked/);
  }));

test("no .lockstep/: no output, exit 0", () =>
  withTemp((dir) => {
    const r = runHook(JSON.stringify({ cwd: dir, source: "startup" }), { cwd: dir });
    assert.equal(r.status, 0);
    assert.equal(r.stdout, "");
  }));

test("only the current folder counts: a subfolder of a Lockstep project does not load it", () =>
  withTemp((dir) => {
    const p = project(dir);
    assert.equal(findLockstepRoot(join(p, "src"), {}), null);
    const r = runHook(JSON.stringify({ cwd: join(p, "src"), source: "startup" }), { cwd: dir });
    assert.equal(r.stdout, "");
  }));

test("LOCKSTEP_ROOT names the root; it applies only inside that folder", () =>
  withTemp((dir) => {
    const p = project(dir);
    assert.equal(findLockstepRoot(join(p, "src"), { LOCKSTEP_ROOT: p }), p);
    const outside = join(dir, "other");
    mkdirSync(outside);
    assert.equal(findLockstepRoot(outside, { LOCKSTEP_ROOT: p }), null);
    const r = runHook(JSON.stringify({ cwd: join(p, "src"), source: "startup" }), { cwd: dir, env: { LOCKSTEP_ROOT: p } });
    assert.match(JSON.parse(r.stdout).hookSpecificOutput.additionalContext, /lockstep/);
  }));

test(".lockstep as a file (not a folder) does not count", () =>
  withTemp((dir) => {
    writeFileSync(join(dir, ".lockstep"), "x");
    assert.equal(findLockstepRoot(dir, {}), null);
  }));

test("a worktree-style .git file does not matter: only .lockstep/ in the current folder counts", () =>
  withTemp((dir) => {
    const p = project(dir);
    writeFileSync(join(p, ".git"), "gitdir: /elsewhere/.git/worktrees/x\n");
    assert.equal(findLockstepRoot(p, {}), p);
  }));

test("resume, compact and fork add the reload instruction; startup and clear do not", () =>
  withTemp((dir) => {
    const p = project(dir);
    for (const source of ["resume", "compact", "fork"]) {
      assert.match(activationContext({ cwd: p, source }), /resumed, compacted or forked/, source);
    }
    for (const source of ["startup", "clear"]) {
      assert.doesNotMatch(activationContext({ cwd: p, source }), /resumed, compacted or forked/, source);
    }
  }));

test("missing cwd in the input falls back to the process folder", () =>
  withTemp((dir) => {
    const p = project(dir);
    const r = runHook(JSON.stringify({ source: "startup" }), { cwd: p });
    assert.match(JSON.parse(r.stdout).hookSpecificOutput.additionalContext, /lockstep/);
  }));

test("malformed input: message on stderr, exit 1, no output", () =>
  withTemp((dir) => {
    const r = runHook("not json", { cwd: dir });
    assert.equal(r.status, 1);
    assert.equal(r.stdout, "");
    assert.match(r.stderr, /Lockstep session-start hook: could not read hook input/);
  }));

test("the launch folder (CLAUDE_PROJECT_DIR) decides, not the agent's current folder after cd", () =>
  withTemp((dir) => {
    const p = project(dir);
    // The agent ran `cd src`; /clear or compaction then reports cwd = proj/src.
    const r = runHook(JSON.stringify({ cwd: join(p, "src"), source: "compact" }), { cwd: dir, env: { CLAUDE_PROJECT_DIR: p } });
    const text = JSON.parse(r.stdout).hookSpecificOutput.additionalContext;
    assert.match(text, /resumed, compacted or forked/);
    // Reverse: launched elsewhere, the agent later cd'd into a Lockstep project: no activation.
    const other = join(dir, "other");
    mkdirSync(other);
    const r2 = runHook(JSON.stringify({ cwd: p, source: "clear" }), { cwd: dir, env: { CLAUDE_PROJECT_DIR: other } });
    assert.equal(r2.stdout, "");
  }));

test("LOCKSTEP_ROOT: relative to the project folder, follows symlinks, ..-named subfolders are inside", () =>
  withTemp((dir) => {
    const p = project(dir);
    const sub = join(p, "src");
    assert.equal(findLockstepRoot(sub, { LOCKSTEP_ROOT: ".." }), join(sub, ".."));
    const link = join(dir, "link");
    symlinkSync(p, link);
    assert.ok(findLockstepRoot(join(link, "src"), { LOCKSTEP_ROOT: p }));
    assert.ok(findLockstepRoot(sub, { LOCKSTEP_ROOT: link }));
    const dotdot = join(p, "..foo", "x");
    mkdirSync(dotdot, { recursive: true });
    assert.equal(findLockstepRoot(dotdot, { LOCKSTEP_ROOT: p }), p);
  }));

test("hooks.json wrapper: bad input does not blame node", () =>
  withTemp((dir) => {
    const cmd = HOOKS.hooks.SessionStart[0].hooks[0].command;
    const r = spawnSync("/bin/sh", ["-c", cmd], { input: "not json", cwd: dir, env: { PATH: process.env.PATH, CLAUDE_PLUGIN_ROOT: PLUGIN, HOME: dir }, encoding: "utf8" });
    assert.notEqual(r.status, 0);
    assert.match(r.stderr, /could not read hook input/);
    assert.doesNotMatch(r.stderr, /is node on PATH/);
  }));

test("hooks.json: SessionStart covers every source; node missing shows a message", () => {
  const entry = HOOKS.hooks.SessionStart[0];
  for (const s of ["startup", "resume", "clear", "compact", "fork"]) assert.ok(entry.matcher.split("|").includes(s), s);
  const cmd = entry.hooks[0].command;
  const r = spawnSync("/bin/sh", ["-c", cmd], {
    input: "{}",
    env: { PATH: "/nonexistent", CLAUDE_PLUGIN_ROOT: PLUGIN },
    encoding: "utf8",
  });
  assert.notEqual(r.status, 0);
  assert.match(r.stderr, /Lockstep session-start hook failed \(is node on PATH\?\)/);
});
