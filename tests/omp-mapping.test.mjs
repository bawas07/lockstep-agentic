// omp tool_call mapping tests (#55). Pure: mapping + decide(), no omp imports.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { decideEvent, mapToolCall, ownerApproved } from "../plugins/lockstep/omp/mapping.mjs";

const RULES = JSON.parse(readFileSync(new URL("../plugins/lockstep/guard/rules.json", import.meta.url), "utf8"));
const CTX = { cwd: "/repo", home: "/home/u", platform: "linux", pluginRoot: "", xdgConfigHome: "/tmp/cfg" };
const event = (toolName, input = {}) => ({ toolName, input });
const decision = (toolName, input) => decideEvent(RULES, event(toolName, input), CTX).decision;
const bash = (command) => decision("bash", { command });

test("bash: secrets deny, gates ask, downloads allow", () => {
  assert.equal(bash("cat .env"), "deny");
  assert.equal(bash("git push"), "ask");
  assert.equal(bash("npx vercel deploy"), "ask");
  assert.equal(bash("npx eslint ."), "allow");
  assert.equal(bash("npm install"), "allow");
});

test("read: plain and file:// secret paths deny", () => {
  assert.equal(decision("read", { path: "/repo/.env" }), "deny");
  assert.equal(decision("read", { path: "/repo/src/app.ts" }), "allow");
  assert.equal(decision("read", { path: "file:///home/u/.ssh/id_rsa" }), "deny");
  assert.equal(decision("read", { path: "file:///repo/%2Eenv" }), "deny");
  assert.equal(decision("read", {}), "ask");
});

test("write: secret and user-config writes deny or ask", () => {
  assert.equal(decision("write", { path: "/repo/.env", content: "x" }), "deny");
  assert.equal(decision("write", { path: "file:///home/u/.aws/credentials", content: "x" }), "deny");
  assert.equal(decision("write", { path: "/tmp/cfg/lockstep/config.json", content: "x" }), "ask");
});

test("edit and ast_edit: every path shape is checked", () => {
  assert.equal(decision("edit", { path: "/repo/.env" }), "deny");
  assert.equal(decision("edit", { _path: "/repo/.env" }), "deny");
  assert.equal(decision("edit", { paths: ["/repo/src/a.ts", "/repo/.env"] }), "deny");
  assert.equal(decision("edit", { edits: [{ rename: "/home/u/.aws/credentials" }] }), "deny");
  assert.equal(decision("edit", { input: "*** Begin Patch\n*** Update File: /repo/x\n*** Move to: /home/u/.aws/credentials\n" }), "deny");
  assert.equal(decision("edit", {}), "ask");
  assert.equal(decision("ast_edit", { paths: ["/repo/.env"] }), "deny");
  assert.equal(decision("ast_edit", {}), "ask");
});

test("grep, glob and find check the search scope as a path and a glob", () => {
  assert.equal(decision("grep", { pattern: "PRIVATE", path: "/home/u/.ssh/*" }), "deny");
  assert.equal(decision("glob", { path: "/home/u/.ssh" }), "deny");
  assert.equal(decision("find", { query: "keys", path: "/home/u/.ssh" }), "deny");
  assert.equal(decision("grep", { pattern: "x", path: "/repo/src" }), "allow");
});

test("MCP: omp and Claude dialects both reach the write verb", () => {
  assert.equal(decision("mcp__github_delete_file", {}), "ask");
  assert.equal(decision("mcp__github_create_pull_request", {}), "ask");
  assert.equal(decision("mcp__slack_send_message", {}), "ask");
  assert.equal(decision("mcp__github__create_issue", {}), "ask");
  assert.equal(decision("mcp__github_get_issue", {}), "allow");
  assert.equal(decision("mcp__github_delete_file", { path: "/repo/.env" }), "deny");
  assert.equal(decision("mcp__github_delete_file", { path: "file:///repo/.env" }), "deny");
});

test("lsp: only read-only actions pass", () => {
  for (const action of ["diagnostics", "hover", "references", "symbols", "status"]) {
    assert.equal(decision("lsp", { action }), "allow", action);
  }
  for (const action of ["rename", "rename_file", "code_actions", "reload", "request"]) {
    assert.equal(decision("lsp", { action }), "ask", action);
  }
});

test("allow-listed tools pass; everything else asks", () => {
  for (const tool of ["ask", "todo", "wait", "goal", "web_search", "task"]) assert.equal(decision(tool), "allow", tool);
  for (const tool of ["eval", "computer", "init_experiment", "log_experiment", "run_experiment", "update_notes", "debug", "mystery_tool"]) {
    assert.equal(decision(tool), "ask", tool);
  }
});

test("every configured omp tool produces a decision", () => {
  const inventory = [
    "ask", "ast_edit", "bash", "debug", "edit", "eval", "find", "glob", "goal", "grep",
    "init_experiment", "log_experiment", "lsp", "propose", "read", "reject", "resolve",
    "run_experiment", "task", "todo", "update_notes", "wait", "web_search", "write",
  ];
  for (const tool of inventory) {
    const result = decideEvent(RULES, event(tool), CTX);
    assert.ok(["allow", "ask", "deny"].includes(result.decision), tool);
  }
});

test("ownerApproved blocks without UI, on timeout, or on No", () => {
  assert.equal(ownerApproved(true, true, false), true);
  assert.equal(ownerApproved(true, false, false), false);
  assert.equal(ownerApproved(true, true, true), false);
  assert.equal(ownerApproved(false, true, false), false);
  assert.equal(ownerApproved(true, undefined, false), false);
});

test("mapToolCall returns both path and glob for a search scope", () => {
  const mapped = mapToolCall(event("grep", { pattern: "x", path: "/home/u/.ssh/*" }), CTX);
  assert.deepEqual(mapped.calls, [["Grep", { path: "/home/u/.ssh/*", glob: "/home/u/.ssh/*" }]]);
});
