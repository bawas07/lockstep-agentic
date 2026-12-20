// omp tool_call mapping tests (#55). Pure: mapping + decide(), no omp imports.
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { decideEvent, guardContext, guardEnv, mapToolCall, ownerApproved, splitPathList } from "../plugins/lockstep/omp/mapping.mjs";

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

test("edit payload paths: sloppy, hashline, magic and historical headers", () => {
  const sloppy = (path) => `@@:open ${path}\n@@:find\nold\n@@:rep\nnew\n`;
  assert.equal(decision("edit", { input: sloppy("src/a.ts") }), "allow");
  assert.equal(decision("edit", { input: sloppy("/repo/src/a.ts") }), "allow");
  assert.equal(decision("edit", { input: sloppy("/repo/.env") }), "deny");
  assert.equal(decision("edit", { input: sloppy('"/home/u/.aws/credentials"') }), "deny");
  assert.equal(decision("edit", { input: sloppy("all") }), "ask");
  assert.equal(decision("edit", { input: `@@:open src/a.ts\n@@:end\n@@:open /repo/.env\n` }), "allow");
  assert.equal(decision("edit", { input: `@@:open src/a.ts\n@@:open /repo/.env\n` }), "deny");

  const hashline = (path) => `[${path}#A1B2]\n1:old\n`;
  assert.equal(decision("edit", { input: hashline("src/a.ts") }), "allow");
  assert.equal(decision("edit", { input: hashline("/repo/.env") }), "deny");
  assert.equal(decision("edit", { input: hashline('"/repo/.env"') }), "deny");
  assert.equal(decision("edit", { input: `¶/repo/.env#abcd\n` }), "deny");

  assert.equal(decision("edit", { input: "# src/a.ts\n- rename x to y\n" }), "allow");
  assert.equal(decision("edit", { input: "# /home/u/.ssh/config\n- change port\n" }), "deny");
  assert.equal(decision("edit", { input: "```\n# /repo/.env\n```\n" }), "ask");
  assert.equal(decision("edit", { path: "foo", input: "# /repo/.env\n- change port\n[foo#ABCD]\n" }), "deny");
  assert.equal(decision("edit", { path: "foo", input: "# /repo/.env\n- change port\n¶foo#ABCD\n" }), "deny");

  assert.equal(decision("edit", { input: "*** Begin Patch\n*** Update File: /home/u/.aws/credentials\n" }), "deny");
  assert.equal(decision("edit", { input: '*** Begin Patch\n*** Add File: "x/.env\n+data\n*** End Patch\n' }), "deny");
  assert.equal(decision("edit", { input: '*** Edit File: /repo/.env all\n' }), "deny");
  assert.equal(decision("edit", { input: "nothing recognizable" }), "ask");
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
  assert.equal(decision("mcp__github_createpullrequest", {}), "ask");
  assert.equal(decision("mcp__slack_sendmessage", {}), "ask");
  assert.equal(decision("mcp__github_deletefile", {}), "ask");
  assert.equal(decision("mcp__srv_runcommand", {}), "ask");
  assert.equal(decision("mcp__github__create_issue", {}), "ask");
  assert.equal(decision("mcp__github_get_issue", {}), "allow");
  assert.equal(decision("mcp__github_delete_file", { path: "/repo/.env" }), "deny");
  assert.equal(decision("mcp__github_delete_file", { path: "file:///repo/.env" }), "deny");
});

test("lsp: only read-only actions pass, and their file is checked", () => {
  for (const action of ["diagnostics", "hover", "references", "symbols", "status"]) {
    assert.equal(decision("lsp", { action, file: "/repo/src/a.ts" }), "allow", action);
  }
  assert.equal(decision("lsp", { action: "hover", file: "/home/u/.ssh/config" }), "deny");
  assert.equal(decision("lsp", { action: "hover", file: "file:///repo/.env" }), "deny");
  assert.equal(decision("lsp", { action: "hover", file: "**/.env" }), "deny");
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

test("glob checks the combined path+pattern scope", () => {
  assert.equal(decision("glob", { path: "src", pattern: "**/.env" }), "deny");
  assert.equal(decision("glob", { path: "src", pattern: "/home/u/.ssh/*" }), "deny");
  assert.equal(decision("glob", { path: "/home/u", pattern: ".ssh/*" }), "deny");
  assert.equal(decision("glob", { path: "/home/u/.config", pattern: "gh/hosts.yml" }), "deny");
  assert.equal(decision("glob", { path: "src", pattern: "**/*.ts" }), "allow");
});

test("brackets do not hide a semicolon list", () => {
  assert.equal(decision("grep", { pattern: "x", path: "[foo;/home/u/.ssh/config" }), "deny");
  assert.equal(decision("read", { path: "[foo;/home/u/.ssh/config" }), "deny");
  assert.equal(decision("glob", { path: "[foo;.env" }), "deny");
  assert.equal(decision("find", { path: "src/[a;/home/u/.ssh/config" }), "deny");
  assert.deepEqual(splitPathList("[foo;/home/u/.ssh/config"), ["[foo", "/home/u/.ssh/config"]);
});

test("a literal path with spaces stays one scope", () => {
  const dir = mkdtempSync(join(tmpdir(), "omp-map-"));
  writeFileSync(join(dir, "my .env notes.md"), "x");
  mkdirSync(join(dir, "src"));
  const secret = join(dir, ".env");
  writeFileSync(secret, "x");
  const ctx = { ...CTX, cwd: dir };
  assert.equal(decideEvent(RULES, event("read", { path: "my .env notes.md" }), ctx).decision, "allow");
  assert.equal(decideEvent(RULES, event("glob", { path: "my .env notes.md" }), ctx).decision, "allow");
  assert.equal(decideEvent(RULES, event("write", { path: "new .env notes.md", content: "x" }), ctx).decision, "allow");
  assert.equal(decideEvent(RULES, event("read", { path: `src ${secret}` }), ctx).decision, "deny");
  assert.equal(decideEvent(RULES, event("glob", { path: `src ${secret}` }), ctx).decision, "deny");
});

test("launch folder drives project switches, live cwd stays on the guard ctx", () => {
  assert.equal(guardEnv({ HOME: "/home/u" }, "/launch", "/live").CLAUDE_PROJECT_DIR, "/launch");
  assert.equal(guardEnv({ HOME: "/home/u" }, undefined, "/live").CLAUDE_PROJECT_DIR, "/live");
  const ctx = guardContext({ HOME: "/home/u" }, "/live", "/fallback", "linux");
  assert.equal(ctx.cwd, "/live");
  assert.equal(ctx.home, "/home/u");
  assert.equal(ctx.xdgConfigHome, "/home/u/.config");
  const xdg = guardContext({ HOME: "/home/u", XDG_CONFIG_HOME: "/cfg" }, "/live", "/fallback", "linux");
  assert.equal(xdg.xdgConfigHome, "/cfg");
});

test("delimited and array path lists are split and each part checked", () => {
  assert.equal(decision("grep", { pattern: "x", path: "src;/home/u/.ssh/*" }), "deny");
  assert.equal(decision("grep", { pattern: "x", path: '["/repo/.env"]' }), "deny");
  assert.equal(decision("grep", { pattern: "x", path: ["/repo/src", "/repo/.env"] }), "deny");
  assert.equal(decision("read", { path: "src/app.ts;/home/u/.ssh/config" }), "deny");
  assert.equal(decision("read", { path: '["/repo/.env"]' }), "deny");
  assert.equal(decision("write", { path: "/repo/a.txt;/home/u/.aws/credentials", content: "x" }), "deny");
  assert.deepEqual(splitPathList("*.{env,js}"), ["*.{env,js}"]);
  assert.deepEqual(splitPathList('["/a","/b"]'), ["/a", "/b"]);
});

test("selector, backslash and @-prefixed parts still resolve and fan out", () => {
  const dir = mkdtempSync(join(tmpdir(), "omp-sel-"));
  mkdirSync(join(dir, "src"));
  writeFileSync(join(dir, ".env"), "x");
  writeFileSync(join(dir, "src/app.ts"), "x");
  writeFileSync(join(dir, "src/x.ts"), "x");
  const ctx = { ...CTX, cwd: dir };
  const cases = [
    ".env src/app.ts:1-20",
    '".env src/app.ts:1-20"',
    ".env src\\app.ts",
    `.env "@${join(dir, "src/app.ts")}"`,
    ".env src/*.ts:1-5,10-20",
    ".env src/app.ts:1-30,:-30",
  ];
  for (const path of cases) {
    assert.equal(decideEvent(RULES, event("read", { path }), ctx).decision, "deny", path);
  }
});

test("a literal name containing delimiter parts wins over fan-out", () => {
  const dir = mkdtempSync(join(tmpdir(), "omp-lit-"));
  for (const name of ["a .env b", "a", ".env", "b"]) writeFileSync(join(dir, name), "x");
  const ctx = { ...CTX, cwd: dir };
  assert.equal(decideEvent(RULES, event("read", { path: "a .env b" }), ctx).decision, "allow");
});

test("outer double quotes are stripped at every fan-out level", () => {
  assert.equal(decision("grep", { pattern: "x", path: '"src;/repo/.env"' }), "deny");
  assert.equal(decision("read", { path: '"src/app.ts;/repo/.env"' }), "deny");
  assert.equal(decision("read", { path: '"file:///repo/.env"' }), "deny");
  assert.equal(decision("grep", { pattern: "x", path: '"/repo/.env";src' }), "deny");
  assert.equal(decision("grep", { pattern: "x", path: ['"/repo/.env"'] }), "deny");
  assert.equal(decision("grep", { pattern: "x", path: '""src;/repo/.env""' }), "deny");
  assert.equal(decision("grep", { pattern: "x", path: ' " "src;/repo/.env" " ' }), "deny");
  assert.equal(decision("read", { path: '"src/app.ts"' }), "allow");
  assert.deepEqual(splitPathList('"src;/repo/.env"'), ["src", "/repo/.env"]);
});

test("mapToolCall returns both path and glob for a search scope", () => {
  const mapped = mapToolCall(event("grep", { pattern: "x", path: "/home/u/.ssh/*" }), CTX);
  assert.deepEqual(mapped.calls, [["Grep", { path: "/home/u/.ssh/*", glob: "/home/u/.ssh/*" }]]);
});
