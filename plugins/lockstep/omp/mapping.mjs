// omp tool_call -> decide() mapping (#55). Pure: no omp imports, node-testable.
import { decide, fileUrlSecretPath } from "../guard/core.mjs";

const ALLOW_TOOLS = new Set(["ask", "todo", "wait", "goal", "web_search", "task"]);

export const LSP_READONLY_ACTIONS = new Set([
  "diagnostics",
  "definition",
  "type_definition",
  "implementation",
  "references",
  "hover",
  "symbols",
  "status",
  "capabilities",
]);

const RANK = { allow: 0, ask: 1, deny: 2 };

function normalizePath(value, ctx) {
  if (typeof value !== "string") return value;
  return fileUrlSecretPath(value, ctx) ?? value;
}

function collectEditPaths(input) {
  const out = [];
  const add = (value) => {
    if (typeof value === "string" && value) out.push(value);
    else if (Array.isArray(value)) {
      for (const item of value) if (typeof item === "string" && item) out.push(item);
    }
  };
  add(input.path);
  add(input._path);
  add(input.paths);
  if (Array.isArray(input.edits)) {
    for (const edit of input.edits) {
      if (edit && typeof edit === "object" && !Array.isArray(edit)) add(edit.rename);
    }
  }
  for (const key of ["input", "_input"]) {
    const text = input[key];
    if (typeof text !== "string") continue;
    for (const line of text.split("\n")) {
      const header = line.match(/^\*\*\* (?:Add|Update|Delete) File: (.+)$/) ?? line.match(/^\*\*\* Move to: (.+)$/);
      if (header) add(header[1].trim());
    }
  }
  return out;
}

function pushEdit(calls, value, ctx) {
  calls.push(["Edit", { file_path: normalizePath(value, ctx) }]);
}

function grepScopes(value) {
  return typeof value === "string" && value ? [value] : [];
}

function scopeCalls(calls, value, ctx) {
  for (const scope of grepScopes(value)) {
    const path = normalizePath(scope, ctx);
    calls.push(["Grep", { path, glob: path }]);
  }
}

export function mapToolCall(event, ctx) {
  const toolName = event && typeof event.toolName === "string" ? event.toolName : "";
  const input = event && event.input && typeof event.input === "object" && !Array.isArray(event.input) ? event.input : {};
  const calls = [];
  let askReason = null;

  if (toolName === "bash") {
    calls.push(["Bash", { command: input.command }]);
  } else if (toolName === "read" || toolName === "write") {
    if (typeof input.path !== "string" || !input.path) askReason = `${toolName} has no path to inspect`;
    else calls.push([toolName === "read" ? "Read" : "Write", { file_path: normalizePath(input.path, ctx) }]);
  } else if (toolName === "edit" || toolName === "ast_edit") {
    const paths = collectEditPaths(input);
    if (paths.length === 0) askReason = `${toolName} has no path to inspect`;
    else for (const path of paths) pushEdit(calls, path, ctx);
  } else if (toolName === "grep") {
    scopeCalls(calls, input.path, ctx);
  } else if (toolName === "glob") {
    scopeCalls(calls, input.path ?? input.pattern, ctx);
  } else if (toolName === "find") {
    scopeCalls(calls, input.path, ctx);
  } else if (toolName === "lsp") {
    if (!LSP_READONLY_ACTIONS.has(String(input.action))) askReason = `lsp ${String(input.action)} can write`;
  } else if (toolName.startsWith("mcp__")) {
    calls.push([toolName, input]);
  } else if (ALLOW_TOOLS.has(toolName)) {
    // read-only or interaction tool
  } else {
    askReason = `${toolName || "unknown tool"} has no guard mapping`;
  }

  return { calls, askReason };
}

export function decideEvent(rules, event, ctx) {
  const mapped = mapToolCall(event, ctx);
  if (mapped.askReason) return { decision: "ask", reason: mapped.askReason };
  let worst = { decision: "allow", reason: "" };
  for (const [tool, input] of mapped.calls) {
    const result = decide(tool, input, rules, ctx);
    const decision = typeof result === "string" ? result : result.decision;
    const reason = typeof result === "string" ? "" : result.reason ?? "";
    if (RANK[decision] > RANK[worst.decision]) worst = { decision, reason };
  }
  return worst;
}

export function ownerApproved(hasUI, confirmed, timedOut) {
  return hasUI === true && timedOut !== true && confirmed === true;
}
