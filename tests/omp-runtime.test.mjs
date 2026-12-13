// Fake-pi harness for the omp guard runtime (#57 item 3).
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createGuard } from "../plugins/lockstep/omp/runtime.mjs";

const RULES = JSON.parse(readFileSync(new URL("../plugins/lockstep/guard/rules.json", import.meta.url), "utf8"));

function fakePi() {
  const handlers = new Map();
  return {
    on(name, handler) {
      handlers.set(name, handler);
    },
    async fire(name, event, ctx) {
      const handler = handlers.get(name);
      return handler ? handler(event, ctx) : undefined;
    },
  };
}

function workspace(makeGuardConfig) {
  const root = mkdtempSync(join(tmpdir(), "omp-run-"));
  const home = join(root, "home");
  const cfg = join(root, "cfg");
  const launch = join(root, "launch");
  const live = join(root, "live");
  mkdirSync(home);
  mkdirSync(join(cfg, "lockstep"), { recursive: true });
  mkdirSync(launch);
  mkdirSync(live);
  const guard = makeGuardConfig?.(launch, live);
  if (guard) writeFileSync(join(cfg, "lockstep", "config.json"), JSON.stringify({ schemaVersion: 1, guard }));
  return { home, cfg, launch, live };
}

function boot(ws) {
  const pi = fakePi();
  createGuard({
    pi,
    rules: RULES,
    baseEnv: { HOME: ws.home, XDG_CONFIG_HOME: ws.cfg },
    homeFallback: ws.home,
    platformName: "linux",
    log: () => {},
  });
  return pi;
}

test("the launch folder applies its project switches after a cwd change", async () => {
  const ws = workspace((launch) => ({ projects: { [launch]: { downloads: "ask" } } }));
  const pi = boot(ws);
  await pi.fire("session_start", {}, { cwd: ws.launch });
  const result = await pi.fire("tool_call", { toolName: "bash", input: { command: "npx eslint ." } }, { cwd: ws.live, hasUI: false });
  assert.equal(result?.block, true);
});

test("a config for another folder does not apply to this session", async () => {
  const ws = workspace((_launch, live) => ({ projects: { [live]: { downloads: "ask" } } }));
  const pi = boot(ws);
  await pi.fire("session_start", {}, { cwd: ws.launch });
  const result = await pi.fire("tool_call", { toolName: "bash", input: { command: "npx eslint ." } }, { cwd: ws.live, hasUI: false });
  assert.equal(result, undefined);
});

test("defaults allow downloads and deny secrets without UI", async () => {
  const ws = workspace();
  const pi = boot(ws);
  await pi.fire("session_start", {}, { cwd: ws.launch });
  assert.equal(await pi.fire("tool_call", { toolName: "bash", input: { command: "npm install" } }, { cwd: ws.live, hasUI: false }), undefined);
  const denied = await pi.fire("tool_call", { toolName: "read", input: { path: ".env" } }, { cwd: ws.live, hasUI: false });
  assert.equal(denied?.block, true);
});
