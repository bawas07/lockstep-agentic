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
  mergeConfigExtensions,
  mergeExtensions,
  plan,
  pluginSource,
  projectInstalledPlugin,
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
    "--scope=project",
    "merge-config-extensions",
    "this project only",
    "post-install",
    "same layers",
    "info/exclude",
    "config list --scope global",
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

test("projectInstalledPlugin reads only the project-scoped entry", () => {
  const root = mkdtempSync(join(tmpdir(), "omp-project-"));
  const dir = join(root, ".omp", "plugins");
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, "installed_plugins.json"), JSON.stringify({
    version: 2,
    plugins: {
      "lockstep@lockstep-agentic": [
        { scope: "user", installPath: "/user/cache", version: "0.3.0" },
        { scope: "project", installPath: "/project/cache", version: "0.4.0" },
      ],
    },
  }));
  assert.deepEqual(projectInstalledPlugin(root), { scope: "project", installPath: "/project/cache", version: "0.4.0" });
  assert.equal(projectInstalledPlugin(mkdtempSync(join(tmpdir(), "omp-none-"))), null);

  const user = mkdtempSync(join(tmpdir(), "omp-user-only-"));
  mkdirSync(join(user, ".omp", "plugins"), { recursive: true });
  writeFileSync(join(user, ".omp", "plugins", "installed_plugins.json"), JSON.stringify({
    plugins: { "lockstep@lockstep-agentic": [{ scope: "user", installPath: "/user/cache", version: "0.4.0" }] },
  }));
  assert.equal(projectInstalledPlugin(user), null);

  const disabled = mkdtempSync(join(tmpdir(), "omp-disabled-"));
  mkdirSync(join(disabled, ".omp", "plugins"), { recursive: true });
  writeFileSync(join(disabled, ".omp", "plugins", "installed_plugins.json"), JSON.stringify({
    plugins: { "lockstep@lockstep-agentic": [{ scope: "project", enabled: false, installPath: "/off" }] },
  }));
  assert.equal(projectInstalledPlugin(disabled), null);
});

test("project plan merges global others and the project layer, dropping stale Lockstep entries", () => {
  const root = mkdtempSync(join(tmpdir(), "omp-project-plan-"));
  const cache = join(root, "cache", "lockstep-agentic___lockstep___0.4.0");
  mkdirSync(join(cache, "skills", "lockstep"), { recursive: true });
  writeFileSync(join(cache, "skills", "lockstep", "SKILL.md"), "x");
  mkdirSync(join(cache, "omp"), { recursive: true });
  mkdirSync(join(root, ".omp", "plugins"), { recursive: true });
  writeFileSync(join(root, ".omp", "plugins", "installed_plugins.json"), JSON.stringify({
    plugins: { "lockstep@lockstep-agentic": [{ scope: "project", installPath: cache, version: "0.4.0" }] },
  }));
  const extensionDir = join(cache, "omp");
  const result = plan({
    pluginRoot: "/repo",
    home: root,
    global: JSON.stringify(["/other", STALE]),
    project: JSON.stringify(["/project", STALE]),
    scope: "project",
    projectRoot: root,
  });
  assert.equal(result.mode, "project");
  assert.equal(result.extensionDir, extensionDir);
  assert.deepEqual(result.mergedProjectExtensions, ["/other", "/project", extensionDir]);
  assert.deepEqual(result.removedExtensions, [STALE]);
  assert.deepEqual(result.skills, ["lockstep"]);
  assert.equal(result.projectConfigPath, join(root, ".omp", "config.yml"));
});

test("project plan after an upgrade replaces only the stale Lockstep entry", () => {
  const root = mkdtempSync(join(tmpdir(), "omp-project-upgrade-"));
  const cache = join(root, "cache", "lockstep-agentic___lockstep___0.5.0");
  mkdirSync(join(cache, "skills", "lockstep"), { recursive: true });
  writeFileSync(join(cache, "skills", "lockstep", "SKILL.md"), "x");
  mkdirSync(join(cache, "omp"), { recursive: true });
  mkdirSync(join(root, ".omp", "plugins"), { recursive: true });
  writeFileSync(join(root, ".omp", "plugins", "installed_plugins.json"), JSON.stringify({
    plugins: { "lockstep@lockstep-agentic": [{ scope: "project", installPath: cache, version: "0.5.0" }] },
  }));
  const stale = "/home/u/.omp/plugins/cache/plugins/lockstep-agentic___lockstep___0.4.0/omp";
  const result = plan({
    pluginRoot: "/repo",
    home: root,
    global: JSON.stringify(["/global", stale]),
    project: JSON.stringify(["/foreign", stale]),
    scope: "project",
    projectRoot: root,
  });
  assert.deepEqual(result.mergedProjectExtensions, ["/global", "/foreign", join(cache, "omp")]);
  assert.deepEqual(result.removedExtensions, [stale]);
});

test("project plan without an install reports no extension and no merged list", () => {
  const root = mkdtempSync(join(tmpdir(), "omp-project-fresh-"));
  const result = plan({ pluginRoot: "/repo", home: root, global: "[]", project: undefined, scope: "project", projectRoot: root });
  assert.equal(result.extensionDir, null);
  assert.equal(result.mergedProjectExtensions, null);
  assert.deepEqual(result.skills, []);
});

test("mergeConfigExtensions inserts, replaces and preserves the rest", () => {
  assert.equal(mergeConfigExtensions("", ["a"]), 'extensions:\n  - "a"\n');
  assert.equal(
    mergeConfigExtensions("model: x\nextensions:\n  - old\nproviders: []\n", ["a", "b"]),
    'model: x\nextensions:\n  - "a"\n  - "b"\nproviders: []\n',
  );
  assert.equal(mergeConfigExtensions('extensions: ["old"]\nmodel: x\n', ["a"]), 'extensions:\n  - "a"\nmodel: x\n');
  assert.equal(mergeConfigExtensions("model: x\r\n", ["a"]), 'model: x\r\nextensions:\r\n  - "a"\r\n');
  assert.throws(() => mergeConfigExtensions("extensions: old\n", ["a"]), /inline JSON array/);
});

test("helper CLI plans a project and merges the project config", () => {
  const root = mkdtempSync(join(tmpdir(), "omp-cli-project-"));
  const out = spawnSync(process.execPath, [HELPER, "plan", "--scope", "project", "--project-root", root, "--plugin-root", "/repo", "--global", "[]"], { encoding: "utf8" });
  assert.equal(out.status, 0);
  assert.equal(JSON.parse(out.stdout).mode, "project");
  const merged = spawnSync(process.execPath, [HELPER, "merge-config-extensions", join(root, "missing.yml"), JSON.stringify(["/x"])], { encoding: "utf8" });
  assert.equal(merged.status, 0);
  assert.equal(merged.stdout, 'extensions:\n  - "/x"\n');
  for (const bad of ["null", "not-json", JSON.stringify([1]), JSON.stringify({ a: 1 })]) {
    const out = spawnSync(process.execPath, [HELPER, "merge-config-extensions", join(root, "missing.yml"), bad], { encoding: "utf8" });
    assert.notEqual(out.status, 0, bad);
  }
});
