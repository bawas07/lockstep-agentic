// omp tool_call -> decide() mapping (#55). Pure: no omp imports, node-testable.
import { existsSync } from "node:fs";
import { resolve } from "node:path";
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

export function guardEnv(base, launchDir, cwd) {
  return { ...base, CLAUDE_PROJECT_DIR: launchDir ?? cwd };
}

export function guardContext(env, cwd, homeFallback, platformName) {
  const home = typeof env.HOME === "string" && env.HOME ? env.HOME : homeFallback;
  return {
    cwd,
    home,
    platform: platformName,
    pluginRoot: "",
    xdgConfigHome: typeof env.XDG_CONFIG_HOME === "string" && env.XDG_CONFIG_HOME ? env.XDG_CONFIG_HOME : `${home}/.config`,
  };
}

function normalizePath(value, ctx) {
  return fileUrlSecretPath(value, ctx) ?? value;
}

function splitTopLevel(text, isSeparator) {
  const out = [];
  let depth = 0;
  let current = "";
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (ch === "\\" && i + 1 < text.length) {
      current += ch + text[++i];
      continue;
    }
    // omp's splitter tracks only brace depth: commas/whitespace inside {...} stay.
    if (ch === "{") depth++;
    else if (ch === "}") depth = Math.max(0, depth - 1);
    if (depth === 0 && isSeparator(ch)) {
      if (current.trim()) out.push(current.trim());
      current = "";
      continue;
    }
    current += ch;
  }
  if (current.trim()) out.push(current.trim());
  return out;
}

// omp's normalizePathLikeInput strips one outer double-quote pair before
// splitting (and normalizes every part/element); mirror it so quoted lists
// cannot hide a secret scope (#57 item 1). Doubled pairs need both stages.
function stripOuterQuotes(text) {
  return text.length > 1 && text.startsWith('"') && text.endsWith('"') ? text.slice(1, -1) : text;
}

function literalExists(value, ctx) {
  const cwd = ctx && typeof ctx.cwd === "string" ? ctx.cwd : process.cwd();
  try {
    return existsSync(resolve(cwd, value));
  } catch {
    return false;
  }
}

function normalizeDelimitedPart(value) {
  // omp's normalizePathLikeInput + expandPath (normalizeAtPrefix, de-colon,
  // normalizePathSeparators) before stat-ing a part.
  const text = stripOuterQuotes(value.trim());
  return text
    .replace(/^:(?=[/\\~]|\.\.?[/\\]|[A-Za-z]:)/, "")
    .replace(/^@(?=[/\\~])/, "")
    .replace(/\\/g, "/");
}

function partResolves(value, ctx) {
  // omp's delimitedPathPartResolves stats parseSearchPath(splitPathAndSel(...)).basePath.
  const part = normalizeDelimitedPart(value);
  if (part.startsWith("~") || /^[a-z][a-z0-9+.-]*:\/\//i.test(part)) return true;
  const peeled = part.replace(/:[^/]*$/, "");
  const base = (text) => {
    const segments = text.split("/");
    const glob = segments.findIndex((seg) => /[*?[{]/.test(seg));
    return glob === 0 ? "." : glob > 0 ? segments.slice(0, glob).join("/") : text;
  };
  return literalExists(base(part), ctx) || (peeled !== "" && literalExists(base(peeled), ctx));
}

// omp splits semicolons unconditionally, but only takes comma ("some" parts
// resolve), whitespace ("all"), or mixed ("all") when the parts look real;
// check every mode that could win, not just the first.
function delimiterParts(text, ctx) {
  const split = (isSeparator) => splitTopLevel(text, isSeparator).map(normalizeDelimitedPart).filter(Boolean);
  const comma = split((ch) => ch === ",");
  const whitespace = split((ch) => /\s/.test(ch));
  const mixed = split((ch) => ch === "," || /\s/.test(ch));
  const out = new Set();
  if (comma.length > 1 && comma.some((part) => partResolves(part, ctx))) for (const part of comma) out.add(part);
  if (whitespace.length > 1 && whitespace.every((part) => partResolves(part, ctx))) for (const part of whitespace) out.add(part);
  if (mixed.length > 1 && mixed.every((part) => partResolves(part, ctx))) for (const part of mixed) out.add(part);
  return out.size ? [...out] : null;
}

// omp fans a path field out into `;` lists, JSON/real arrays, and (when the
// whole value is not a literal path) commas/whitespace at top level. Mirror it
// so every executed part is checked, without splitting real filenames.
export function splitPathList(value, ctx) {
  const out = [];
  const add = (entry) => {
    if (Array.isArray(entry)) {
      for (const item of entry) add(item);
      return;
    }
    if (typeof entry !== "string") return;
    const text = stripOuterQuotes(stripOuterQuotes(entry.trim()).trim());
    if (!text) return;
    if (text.startsWith("[") && text.endsWith("]")) {
      try {
        const parsed = JSON.parse(text);
        if (Array.isArray(parsed)) {
          for (const item of parsed) add(item);
          return;
        }
      } catch {}
    }
    const semicolonParts = splitTopLevel(text, (ch) => ch === ";");
    if (semicolonParts.length > 1) {
      for (const part of semicolonParts) add(part);
      return;
    }
    if (literalExists(text, ctx)) {
      out.push(text);
      return;
    }
    const delimited = delimiterParts(text, ctx);
    if (delimited) {
      for (const part of delimited) out.push(part);
      return;
    }
    out.push(text);
  };
  add(value);
  return out;
}

const SLOPPY_OR_PATCH_START = /^(?:[ \t]*\r?\n)*@@:(?:begin(?=\r?\n|$)|open(?= |\r?\n|$))/;
const STARRED_PATCH_START = /^(?:[ \t]*\r?\n)*(?:\*{3}[ \t]+Begin Patch[ \t]*\r?\n(?:[ \t]*\r?\n)*)?\*{3}[ \t]+(Edit|Add|Update|Delete)[ \t]+File:/i;

function decodeHeaderPath(raw) {
  const trimmed = raw.trim();
  if (!trimmed) return undefined;
  if (!trimmed.startsWith('"')) return trimmed;
  try {
    const parsed = JSON.parse(trimmed);
    return typeof parsed === "string" && parsed ? parsed : undefined;
  } catch {
    return undefined;
  }
}

function patchDialect(text) {
  if (SLOPPY_OR_PATCH_START.test(text)) return "sloppy";
  const match = STARRED_PATCH_START.exec(text);
  if (!match) return undefined;
  return match[1].toLowerCase() === "edit" ? "historical" : "apply_patch";
}

function sloppyPaths(text, all) {
  for (const rawLine of text.split("\n")) {
    const line = rawLine.endsWith("\r") ? rawLine.slice(0, -1) : rawLine;
    if (line === "@@:end") break;
    if (!line.startsWith("@@:open ")) continue;
    const raw = line.slice(8).trim();
    if (/(?:^|\s)all$/i.test(raw)) continue;
    const path = decodeHeaderPath(raw);
    if (path) all.add(path);
  }
}

function hashlinePaths(text, all) {
  const stripped = text.startsWith("\uFEFF") ? text.slice(1) : text;
  for (const rawLine of stripped.split("\n")) {
    const line = rawLine.trimEnd();
    let body;
    if (line.startsWith("[") && line.endsWith("]")) {
      body = line.slice(1, -1);
    } else {
      const trimmed = line.trimStart();
      if (!trimmed.startsWith("¶")) continue;
      let i = 0;
      while (trimmed[i] === "¶") i++;
      body = trimmed.slice(i);
    }
    const trimmedBody = body.trim();
    if (!trimmedBody) continue;
    const tag = /#[0-9a-fA-F]{4}$/u.exec(trimmedBody);
    const rawPath = tag ? trimmedBody.slice(0, tag.index) : trimmedBody;
    if (!rawPath) continue;
    const first = rawPath[0];
    const last = rawPath[rawPath.length - 1];
    all.add(rawPath.length >= 2 && (first === '"' || first === "'") && first === last ? rawPath.slice(1, -1) : rawPath);
  }
}

function magicPaths(text, all) {
  let fenced = false;
  for (const line of text.split("\n")) {
    if (/^\s*```/.test(line)) {
      fenced = !fenced;
      continue;
    }
    if (fenced) continue;
    const header = /^# +(\S.*?)\s*$/.exec(line);
    if (header) all.add(header[1]);
  }
}

function payloadPaths(text) {
  const out = [];
  const seen = new Set();
  const all = { add: (value) => { if (value && !seen.has(value)) { seen.add(value); out.push(value); } } };
  const dialect = patchDialect(text);
  if (dialect === "sloppy") {
    sloppyPaths(text, all);
    return out;
  }
  if (dialect === "historical") {
    for (const match of text.matchAll(/(?:^|\n)\*{3}[ \t]+Edit[ \t]+File:[ \t]*([^\n]+)/gi)) {
      const path = decodeHeaderPath(match[1].trim().replace(/\s+all$/i, ""));
      if (path) all.add(path);
    }
    return out;
  }
  if (dialect === "apply_patch") {
    for (const line of text.split("\n")) {
      const header = /^\*\*\* (?:Add|Update|Delete) File:[ \t]*(.+)$/.exec(line)
        ?? /^\*\*\* Move to:[ \t]*(.+)$/.exec(line);
      if (header) all.add(header[1].trim());
    }
    return out;
  }
  hashlinePaths(text, all);
  magicPaths(text, all);
  return out;
}

function collectEditPaths(input, ctx) {
  const out = [];
  const add = (value) => {
    for (const part of splitPathList(value, ctx)) out.push(part);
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
    for (const path of payloadPaths(text)) add(path);
  }
  return out;
}

function scopeCalls(calls, value, ctx) {
  for (const scope of splitPathList(value, ctx)) {
    const path = normalizePath(scope, ctx);
    calls.push(["Grep", { path, glob: path }]);
  }
}

// omp joins every non-absolute/non-~/non-URL pattern under every base
// (globSearchPath); check the combined scopes, not the keys separately.
function globScopes(input, ctx) {
  const base = typeof input.path === "string" ? input.path : undefined;
  const pattern = typeof input.pattern === "string" ? input.pattern : undefined;
  if (pattern === undefined) return base === undefined ? [] : splitPathList(base, ctx);
  const patterns = pattern.split(";").map((part) => part.trim()).filter(Boolean);
  const bases = base === undefined ? [] : base.split(";").map((part) => part.trim()).filter(Boolean);
  if (bases.length === 0) return patterns;
  const out = [];
  for (const dir of bases) {
    for (const p of patterns) {
      const standalone = /^\//.test(p) || p.startsWith("~") || /^[a-z][a-z0-9+.-]*:\/\//i.test(p);
      out.push(standalone ? p : `${dir.replace(/[\\/]+$/, "")}/${p}`);
    }
  }
  return out;
}

export function mapToolCall(event, ctx) {
  const toolName = event && typeof event.toolName === "string" ? event.toolName : "";
  const input = event && event.input && typeof event.input === "object" && !Array.isArray(event.input) ? event.input : {};
  const calls = [];
  let askReason = null;

  if (toolName === "bash") {
    calls.push(["Bash", { command: input.command }]);
  } else if (toolName === "read" || toolName === "write") {
    const parts = splitPathList(input.path, ctx);
    if (parts.length === 0) askReason = `${toolName} has no path to inspect`;
    else for (const part of parts) calls.push([toolName === "read" ? "Read" : "Write", { file_path: normalizePath(part, ctx) }]);
  } else if (toolName === "edit" || toolName === "ast_edit") {
    const paths = collectEditPaths(input, ctx);
    if (paths.length === 0) askReason = `${toolName} has no path to inspect`;
    else for (const path of paths) calls.push(["Edit", { file_path: normalizePath(path, ctx) }]);
  } else if (toolName === "grep") {
    scopeCalls(calls, input.path, ctx);
  } else if (toolName === "glob") {
    for (const scope of globScopes(input, ctx)) scopeCalls(calls, scope, ctx);
  } else if (toolName === "find") {
    scopeCalls(calls, input.path, ctx);
  } else if (toolName === "lsp") {
    const action = String(input.action);
    if (!LSP_READONLY_ACTIONS.has(action)) askReason = `lsp ${action} can write`;
    else if (typeof input.file === "string" && input.file) {
      for (const part of splitPathList(input.file, ctx)) {
        const path = normalizePath(part, ctx);
        calls.push(["Read", { file_path: path }]);
        calls.push(["Grep", { path, glob: path }]);
      }
    }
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
