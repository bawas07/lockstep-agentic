// Tests for the deterministic lockstep-init helpers (issue #5): managed
// AGENTS.md block, @AGENTS.md import, .gitignore transitions and the optional
// pre-push hook. Hermetic: temp dirs only; the CLI never writes.
import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import {
  ManagedBlockError,
  ensureImport,
  managedBlock,
  prePushKind,
  prePushScript,
  removeManagedBlock,
  updateGitignore,
  upsertManagedBlock,
} from "../plugins/lockstep/init/managed.mjs";

const PLUGIN = fileURLToPath(new URL("../plugins/lockstep", import.meta.url));
const HELPER = `${PLUGIN}/init/managed.mjs`;
const PRE_PUSH = `${PLUGIN}/git/pre-push`;

function withTemp(fn) {
  const dir = mkdtempSync(join(tmpdir(), "lockstep-init-"));
  try {
    return fn(dir);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

function run(args, input) {
  return spawnSync(process.execPath, [HELPER, ...args], { input, encoding: "utf8", timeout: 10000 });
}

test("managedBlock has versioned markers and the activation text", () => {
  const block = managedBlock();
  assert.match(block, /^<!-- lockstep:begin v2 -->$/m);
  assert.match(block, /^<!-- lockstep:end -->$/m);
  assert.match(block, /Claude Code: the Skill tool/);
  assert.match(block, /oh-my-pi: `\/skill:lockstep`/);
  assert.match(block, /resume, compaction, clear or fork, load the `lockstep-resume` skill/);
  assert.match(block, /oh-my-pi: `\/skill:lockstep-resume`/);
});

test("upsert appends the block, keeps outside text and is idempotent", () => {
  const once = upsertManagedBlock("hello\n");
  assert.equal(once, `hello\n\n${managedBlock()}\n`);
  assert.equal(upsertManagedBlock(once), once);
  assert.ok(once.startsWith("hello\n"));

  const empty = upsertManagedBlock("");
  assert.equal(empty, `${managedBlock()}\n`);
  assert.equal(upsertManagedBlock(empty), empty);
});

test("upsert replaces an older version in place without touching the rest", () => {
  const old = ["before", "", "<!-- lockstep:begin v3 -->", "old text", "<!-- lockstep:end -->", "", "after", ""].join("\n");
  const updated = upsertManagedBlock(old);
  assert.ok(updated.startsWith("before\n\n<!-- lockstep:begin v2 -->"));
  assert.ok(updated.endsWith("<!-- lockstep:end -->\n\nafter\n"));
  assert.doesNotMatch(updated, /old text|begin v3/);
  assert.equal(upsertManagedBlock(updated), updated);
});

test("remove drops the block and the blank line it introduced", () => {
  assert.equal(removeManagedBlock(`hello\n\n${managedBlock()}\n`), "hello\n");
  assert.equal(removeManagedBlock(`${managedBlock()}\n`), "");
  assert.equal(removeManagedBlock("no block\n"), "no block\n");
  const middle = `a\n\n${managedBlock()}\n\nb\n`;
  assert.equal(removeManagedBlock(middle), "a\nb\n");
});

test("malformed markers throw instead of guessing", () => {
  const beginOnly = "<!-- lockstep:begin v2 -->\n";
  const duplicate = `${managedBlock()}\n${managedBlock()}\n`;
  const reversed = ["<!-- lockstep:end -->", "<!-- lockstep:begin v2 -->", ""].join("\n");
  for (const text of [beginOnly, duplicate, reversed]) {
    assert.throws(() => upsertManagedBlock(text), ManagedBlockError);
    assert.throws(() => removeManagedBlock(text), ManagedBlockError);
  }
});

test("CRLF files stay CRLF", () => {
  const merged = upsertManagedBlock("hello\r\n");
  assert.ok(merged.includes("\r\n<!-- lockstep:begin v2 -->\r\n"));
  assert.doesNotMatch(merged, /[^\r]\n/);
  assert.equal(upsertManagedBlock(merged), merged);
  assert.equal(ensureImport("a\r\n"), "a\r\n@AGENTS.md\r\n");
});

test("ensureImport adds @AGENTS.md once, as its own line", () => {
  assert.equal(ensureImport(""), "@AGENTS.md\n");
  assert.equal(ensureImport("a\n"), "a\n@AGENTS.md\n");
  assert.equal(ensureImport("a"), "a\n@AGENTS.md\n");
  assert.equal(ensureImport("@AGENTS.md\n"), "@AGENTS.md\n");
  assert.equal(ensureImport("a\n@AGENTS.md\n"), "a\n@AGENTS.md\n");
  const bak = ensureImport("@AGENTS.md.bak\n");
  assert.equal(bak, "@AGENTS.md.bak\n@AGENTS.md\n");
  const inline = ensureImport("see @AGENTS.md for details\n");
  assert.equal(inline, "see @AGENTS.md for details\n@AGENTS.md\n");
  assert.equal(ensureImport("a\n", "@AGENTS.md"), "a\n@AGENTS.md\n");
});

test("gitignore adds and removes only its own line", () => {
  assert.equal(updateGitignore("", { ignoreState: true }), ".lockstep/\n");
  assert.equal(updateGitignore("node_modules/\n", { ignoreState: true }), "node_modules/\n.lockstep/\n");
  assert.equal(updateGitignore(".lockstep/\n", { ignoreState: true }), ".lockstep/\n");
  assert.equal(updateGitignore("/.lockstep/\n", { ignoreState: true }), "/.lockstep/\n");
  assert.equal(updateGitignore("node_modules/\n.lockstep/\nresults/\n", { ignoreState: false }), "node_modules/\nresults/\n");
  assert.equal(updateGitignore("node_modules/\n", { ignoreState: false }), "node_modules/\n");
  assert.equal(updateGitignore("a\n.lockstep/\nb", { ignoreState: false }), "a\nb");
  // Leading whitespace makes it a different (foreign) pattern.
  assert.equal(updateGitignore("  .lockstep/\n", { ignoreState: true }), "  .lockstep/\n.lockstep/\n");
  assert.equal(updateGitignore("  .lockstep/\n", { ignoreState: false }), "  .lockstep/\n");
  assert.equal(updateGitignore("\t.lockstep/\n", { ignoreState: false }), "\t.lockstep/\n");
});

test("pre-push hook: static script is the source, syntax-valid and refuses without a tty", () => {
  const script = readFileSync(PRE_PUSH, "utf8");
  assert.equal(prePushScript(), script);
  assert.match(script, /# lockstep managed pre-push hook \(v1\)/);
  assert.match(script, /<\/dev\/tty/);

  const syntax = spawnSync("/bin/sh", ["-n", PRE_PUSH], { encoding: "utf8" });
  assert.equal(syntax.status, 0, syntax.stderr);

  const refused = spawnSync("/bin/sh", [PRE_PUSH], { encoding: "utf8", timeout: 10000 });
  assert.equal(refused.status, 1);
  assert.match(refused.stderr, /Refusing \(no terminal\)/);

  assert.ok(statSync(PRE_PUSH).mode & 0o111, "the shipped hook is executable");
});

test("prePushKind tells absent, lockstep and foreign hooks apart", () => {
  assert.equal(prePushKind(undefined), "absent");
  assert.equal(prePushKind("#!/bin/sh\nnpm test\n"), "foreign");
  assert.equal(prePushKind(prePushScript()), "lockstep");
});

test("helper CLI prints merged files and never writes them", () =>
  withTemp((dir) => {
    const agents = join(dir, "AGENTS.md");
    writeFileSync(agents, "hello\n");
    const merged = run(["merge-agents", agents]);
    assert.equal(merged.status, 0, merged.stderr);
    assert.equal(merged.stdout, upsertManagedBlock("hello\n"));
    assert.equal(readFileSync(agents, "utf8"), "hello\n", "the file is untouched");

    const claude = join(dir, "CLAUDE.md");
    writeFileSync(claude, "x\n");
    const imported = run(["merge-claude", claude]);
    assert.equal(imported.stdout, "x\n@AGENTS.md\n");
    assert.equal(readFileSync(claude, "utf8"), "x\n");

    const ignore = join(dir, ".gitignore");
    writeFileSync(ignore, "node_modules/\n");
    const ignored = run(["merge-gitignore", ignore, "--ignore"]);
    assert.equal(ignored.stdout, "node_modules/\n.lockstep/\n");
    assert.equal(readFileSync(ignore, "utf8"), "node_modules/\n");

    const missing = run(["merge-agents", join(dir, "nope.md")]);
    assert.equal(missing.stdout, `${managedBlock()}\n`);
  }));

test("helper CLI prints the block, the script and the hook kind", () => {
  assert.equal(run(["block"]).stdout, `${managedBlock()}\n`);
  assert.equal(run(["pre-push-script"]).stdout, prePushScript());
  assert.equal(run(["pre-push-kind", PRE_PUSH]).stdout, "lockstep\n");
});

test("helper CLI rejects malformed markers and bad usage", () =>
  withTemp((dir) => {
    const file = join(dir, "AGENTS.md");
    writeFileSync(file, "<!-- lockstep:begin v2 -->\n");
    const malformed = run(["merge-agents", file]);
    assert.equal(malformed.status, 1);
    assert.match(malformed.stderr, /no end marker/);

    assert.equal(run(["merge-gitignore", file]).status, 2, "missing mode is a usage error");
  }));
