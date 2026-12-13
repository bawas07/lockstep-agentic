// omp install helpers (#64): pure merge/cache/plan, no writes.
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { managedBlock } from "../plugins/lockstep/init/managed.mjs";
import {
  cacheSkillNames,
  installedCache,
  isOurCacheEntry,
  mergeExtensions,
  plan,
  pluginSource,
} from "../plugins/lockstep/init/omp.mjs";

const HELPER = new URL("../plugins/lockstep/init/omp.mjs", import.meta.url).pathname;
const STALE = "/home/u/.omp/plugins/cache/plugins/lockstep-agentic___lockstep___0.1.0/omp";
const DIR = "/home/u/.omp/plugins/cache/plugins/lockstep-agentic___lockstep___0.2.0/omp";

test("mergeExtensions preserves unrelated entries, drops stale Lockstep entries, dedupes", () => {
  assert.deepEqual(mergeExtensions(["/a", STALE, "/a", DIR], DIR), ["/a", DIR]);
  assert.deepEqual(mergeExtensions([], DIR), [DIR]);
  assert.ok(isOurCacheEntry(STALE));
  assert.equal(isOurCacheEntry("/a"), false);
});

test("installedCache picks the newest version and lists its skills", () => {
  const home = mkdtempSync(join(tmpdir(), "omp-cache-"));
  const base = join(home, ".omp", "plugins", "cache", "plugins");
  for (const version of ["0.1.0", "0.10.0", "0.2.0"]) {
    const dir = join(base, `lockstep-agentic___lockstep___${version}`);
    mkdirSync(join(dir, "skills", "lockstep"), { recursive: true });
    writeFileSync(join(dir, "skills", "lockstep", "SKILL.md"), "x");
    mkdirSync(join(dir, "skills", "lockstep-plan"), { recursive: true });
    writeFileSync(join(dir, "skills", "lockstep-plan", "SKILL.md"), "x");
    mkdirSync(join(dir, "omp"), { recursive: true });
  }
  const cache = installedCache(home);
  assert.equal(cache.version, "0.10.0");
  assert.deepEqual(cacheSkillNames(cache.dir), ["lockstep", "lockstep-plan"]);
});

test("plan merges global entries, flags a project override and lists removals", () => {
  const home = mkdtempSync(join(tmpdir(), "omp-plan-"));
  const dir = join(home, ".omp", "plugins", "cache", "plugins", "lockstep-agentic___lockstep___0.2.0");
  mkdirSync(join(dir, "skills", "lockstep"), { recursive: true });
  writeFileSync(join(dir, "skills", "lockstep", "SKILL.md"), "x");
  mkdirSync(join(dir, "omp"), { recursive: true });
  const extensionDir = join(dir, "omp");
  const result = plan({
    pluginRoot: "/repo/plugins/lockstep",
    home,
    global: JSON.stringify(["/other", STALE]),
    project: JSON.stringify(["/only-project"]),
  });
  assert.equal(result.extensionDir, extensionDir);
  assert.deepEqual(result.mergedExtensions, ["/other", extensionDir]);
  assert.deepEqual(result.removedExtensions, [STALE]);
  assert.equal(result.projectOverride, true);
  assert.deepEqual(result.skills, ["lockstep"]);
  assert.equal(result.source, "/repo/plugins/lockstep");
});

test("plan without a project layer reports no override", () => {
  const home = mkdtempSync(join(tmpdir(), "omp-plan-"));
  const result = plan({ pluginRoot: "/repo", home, global: "[]", project: undefined });
  assert.equal(result.projectOverride, false);
  assert.equal(result.extensionDir, null);
});

test("pluginSource uses the manifest repository without a git remote", () => {
  const dir = mkdtempSync(join(tmpdir(), "omp-src-"));
  mkdirSync(join(dir, ".claude-plugin"));
  writeFileSync(join(dir, ".claude-plugin", "plugin.json"), JSON.stringify({ repository: "https://github.com/bawas07/lockstep-agentic" }));
  assert.equal(pluginSource(dir), "https://github.com/bawas07/lockstep-agentic");
  const bare = mkdtempSync(join(tmpdir(), "omp-src-"));
  assert.equal(pluginSource(bare), bare);
});

test("helper CLI prints plan JSON", () => {
  const home = mkdtempSync(join(tmpdir(), "omp-cli-"));
  const out = spawnSync(process.execPath, [HELPER, "plan", "--home", home, "--plugin-root", "/repo", "--global", "[]"], { encoding: "utf8" });
  assert.equal(out.status, 0);
  const parsed = JSON.parse(out.stdout);
  assert.equal(parsed.source, "/repo");
  assert.deepEqual(parsed.globalExtensions, []);
});

test("fresh install with a project extensions layer reports an override", () => {
  const home = mkdtempSync(join(tmpdir(), "omp-fresh-"));
  const result = plan({
    pluginRoot: "/repo",
    home,
    global: "[]",
    project: JSON.stringify(["/only-project"]),
  });
  assert.equal(result.extensionDir, null);
  assert.equal(result.projectOverride, true);
});

test("a no-op re-run lists no stale entry", () => {
  const home = mkdtempSync(join(tmpdir(), "omp-noop-"));
  const dir = join(home, ".omp", "plugins", "cache", "plugins", "lockstep-agentic___lockstep___0.2.0");
  mkdirSync(join(dir, "skills", "lockstep"), { recursive: true });
  writeFileSync(join(dir, "skills", "lockstep", "SKILL.md"), "x");
  mkdirSync(join(dir, "omp"), { recursive: true });
  const extensionDir = join(dir, "omp");
  const result = plan({
    pluginRoot: "/repo",
    home,
    global: JSON.stringify([extensionDir]),
    project: JSON.stringify([extensionDir]),
  });
  assert.deepEqual(result.removedExtensions, []);
  assert.deepEqual(result.mergedExtensions, [extensionDir]);
  assert.equal(result.projectOverride, false);
});

test("init, schema and the activation fixture name the v2 omp install", () => {
  const root = fileURLToPath(new URL("../plugins/lockstep", import.meta.url));
  const init = readFileSync(join(root, "skills", "lockstep-init", "SKILL.md"), "utf8");
  for (const needle of [
    "--global",
    "--project",
    "omp config set extensions",
    "post-install",
    "omp plugin marketplace list",
    "omp plugin list --json",
    "Selecting oh-my-pi runs",
    "not deferred",
  ]) {
    assert.ok(init.includes(needle), needle);
  }
  const schema = readFileSync(join(root, "config.schema.json"), "utf8");
  assert.match(schema, /oh-my-pi \(the supported second runtime\)/);
  assert.doesNotMatch(schema, /arrive in the oh-my-pi phase/);

  const block = managedBlock();
  const body = block.split("\n").slice(1, -1).join("\n");
  const prompt = readFileSync(join(root, "evals/activation/agents-md-instruction/prompt.md"), "utf8");
  const injected = prompt.split("append_system_prompt: |\n")[1].split("\n---")[0];
  const promptText = injected
    .split("\n")
    .map((line) => (line.startsWith("  ") ? line.slice(2) : line))
    .join("\n")
    .trimEnd();
  assert.equal(promptText, body);
  const fixture = readFileSync(join(root, "evals/activation/agents-md-instruction/fixture.sh"), "utf8");
  assert.ok(fixture.includes(`<!-- lockstep:begin v2 -->\n${body}\n<!-- lockstep:end -->`));
});
