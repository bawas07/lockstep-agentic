// Deterministic text helpers for lockstep-init.
//
// Print-only: nothing here writes a project file. The skill shows the merged
// result, gets the owner's approval, then writes it with Write/Edit (which the
// guard and the eval no-write graders can see). Run this file directly to use
// the CLI:
//
//   node init/managed.mjs block
//   node init/managed.mjs merge-agents AGENTS.md
//   node init/managed.mjs merge-claude CLAUDE.md
//   node init/managed.mjs merge-gitignore .gitignore --ignore
//   node init/managed.mjs merge-gitignore .gitignore --no-ignore
//   node init/managed.mjs pre-push-kind .git/hooks/pre-push
//   node init/managed.mjs pre-push-script
//   node init/managed.mjs remove-agents AGENTS.md
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

export const BLOCK_VERSION = 2;
export const BEGIN_RE = /^<!-- lockstep:begin v(\d+) -->[ \t]*(?=\r?$)/gm;
export const END_LINE = "<!-- lockstep:end -->";
export const END_RE = /^<!-- lockstep:end -->[ \t]*(?=\r?$)/gm;
export const PRE_PUSH_MARKER = "# lockstep managed pre-push hook (v1)";
export const AGENTS_IMPORT = "@AGENTS.md";

export class ManagedBlockError extends Error {}

const newlineOf = (text) => (text.includes("\r\n") ? "\r\n" : "\n");

export function managedBlock(version = BLOCK_VERSION, newline = "\n") {
  return [
    `<!-- lockstep:begin v${version} -->`,
    "This project uses Lockstep Agentic.",
    "",
    "Before acting on any request, load the `lockstep` skill and follow it (Claude Code: the Skill tool; oh-my-pi: `/skill:lockstep`). After a resume, compaction, clear or fork, load the `lockstep-resume` skill and follow it (Claude Code: the Skill tool; oh-my-pi: `/skill:lockstep-resume`).",
    END_LINE,
  ].join(newline);
}

function locate(text) {
  const begins = [...text.matchAll(BEGIN_RE)];
  const ends = [...text.matchAll(END_RE)];
  if (begins.length === 0 && ends.length === 0) return null;
  if (begins.length > 1 || ends.length > 1) {
    throw new ManagedBlockError("expected one lockstep block, found more than one begin or end marker");
  }
  if (begins.length !== ends.length) {
    throw new ManagedBlockError(begins.length ? "lockstep block has a begin marker but no end marker" : "lockstep block has an end marker but no begin marker");
  }
  if (ends[0].index < begins[0].index) {
    throw new ManagedBlockError("lockstep block end marker comes before its begin marker");
  }
  return { begin: begins[0], end: ends[0] };
}

export function hasManagedBlock(text) {
  return locate(text) !== null;
}

// Inserts the block, or replaces an existing block in place. Text outside the
// markers is never touched. Throws ManagedBlockError on malformed markers.
export function upsertManagedBlock(text, { version = BLOCK_VERSION } = {}) {
  const source = typeof text === "string" ? text : "";
  const newline = newlineOf(source);
  const block = `${managedBlock(version, newline)}${newline}`;
  const found = locate(source);
  if (!found) {
    if (source === "") return block;
    const base = source.endsWith("\n") ? source : `${source}${newline}`;
    return base.endsWith(`${newline}${newline}`) ? `${base}${block}` : `${base}${newline}${block}`;
  }
  let end = found.end.index + found.end[0].length;
  if (source.slice(end, end + newline.length) === newline) end += newline.length;
  return `${source.slice(0, found.begin.index)}${block}${source.slice(end)}`;
}

// Removes the block and one blank line at the seam. Throws on malformed markers.
export function removeManagedBlock(text) {
  const source = typeof text === "string" ? text : "";
  const newline = newlineOf(source);
  const found = locate(source);
  if (!found) return source;
  let before = source.slice(0, found.begin.index);
  let end = found.end.index + found.end[0].length;
  if (source.slice(end, end + newline.length) === newline) end += newline.length;
  let after = source.slice(end);
  if (after.startsWith(newline)) after = after.slice(newline.length);
  if (before.endsWith(`${newline}${newline}`)) before = before.slice(0, -newline.length);
  const out = `${before}${after}`;
  return out.trim() === "" ? "" : out;
}

const exactLine = (line) => new RegExp(`^${line.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}[ \\t]*$`, "m");

// Adds the @AGENTS.md import once, as its own line. @AGENTS.md.bak and inline
// mentions do not count.
export function ensureImport(text, line = AGENTS_IMPORT) {
  const source = typeof text === "string" ? text : "";
  if (exactLine(line).test(source)) return source;
  const newline = newlineOf(source);
  if (source === "") return `${line}${newline}`;
  const base = source.endsWith("\n") ? source : `${source}${newline}`;
  return `${base}${line}${newline}`;
}

export const GITIGNORE_ENTRIES = [".lockstep/", "/.lockstep/"];

// Adds or removes the one .lockstep/ ignore line, leaving every other line alone.
export function updateGitignore(text, { ignoreState }) {
  const source = typeof text === "string" ? text : "";
  const lines = source.split("\n");
  const owned = new Set([...GITIGNORE_ENTRIES, ...GITIGNORE_ENTRIES.map((entry) => `${entry}\r`)]);
  const isOwned = (line) => owned.has(line);
  if (ignoreState) {
    if (lines.some(isOwned)) return source;
    const newline = newlineOf(source);
    if (source === "") return `.lockstep/${newline}`;
    return source.endsWith("\n") ? `${source}.lockstep/${newline}` : `${source}${newline}.lockstep/${newline}`;
  }
  const kept = lines.filter((line) => !isOwned(line));
  if (kept.length === lines.length) return source;
  return kept.join("\n");
}

export function prePushKind(existingText) {
  if (typeof existingText !== "string") return "absent";
  return existingText.includes(PRE_PUSH_MARKER) ? "lockstep" : "foreign";
}

// The static hook in git/pre-push is the one source of truth.
export function prePushScript() {
  return readFileSync(new URL("../git/pre-push", import.meta.url), "utf8");
}

// ---------------------------------------------------------------- CLI

function readOrEmpty(file) {
  try {
    return readFileSync(file, "utf8");
  } catch (error) {
    if (error.code === "ENOENT") return "";
    throw error;
  }
}

function main(argv) {
  const [command, file, ...rest] = argv;
  if (command === "block") {
    process.stdout.write(`${managedBlock()}\n`);
    return;
  }
  if (command === "pre-push-script") {
    process.stdout.write(prePushScript());
    return;
  }
  if (command === "pre-push-kind" && file) {
    const kind = prePushKind(readOrEmpty(file));
    process.stdout.write(`${kind}\n`);
    return;
  }
  if (command === "remove-agents" && file) {
    process.stdout.write(removeManagedBlock(readOrEmpty(file)));
    return;
  }
  if ((command === "merge-agents" || command === "merge-claude") && file) {
    const source = readOrEmpty(file);
    const merged = command === "merge-agents" ? upsertManagedBlock(source) : ensureImport(source);
    process.stdout.write(merged);
    return;
  }
  if (command === "merge-gitignore" && file) {
    if (!["--ignore", "--no-ignore"].includes(rest[0])) throw new Error("merge-gitignore needs --ignore or --no-ignore");
    process.stdout.write(updateGitignore(readOrEmpty(file), { ignoreState: rest[0] === "--ignore" }));
    return;
  }
  process.stderr.write(
    "Usage: node init/managed.mjs block | merge-agents <file> | remove-agents <file> | merge-claude <file> | " +
      "merge-gitignore <file> --ignore|--no-ignore | pre-push-kind <file> | pre-push-script\n"
  );
  process.exit(2);
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  try {
    main(process.argv.slice(2));
  } catch (error) {
    process.stderr.write(`${error.message}\n`);
    process.exit(error instanceof ManagedBlockError ? 1 : 2);
  }
}
