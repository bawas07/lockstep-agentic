// Tests for the project/user config validator, the guard preference merge and
// the user-config loader (issue #5). Hermetic: temp homes and XDG dirs only.
import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import {
  loadGuardRules,
  mergeGuardRules,
  userConfigPath,
  validateProjectConfig,
  validateUserConfig,
} from "../plugins/lockstep/guard/config.mjs";

const PLUGIN = fileURLToPath(new URL("../plugins/lockstep", import.meta.url));
const CONFIG_CLI = `${PLUGIN}/guard/config.mjs`;
const RULES = JSON.parse(readFileSync(`${PLUGIN}/guard/rules.json`, "utf8"));

const projectConfig = () => ({
  schemaVersion: 1,
  state: { dir: ".lockstep", commit: false },
  components: [
    {
      name: "api",
      path: "backend",
      type: "api",
      tracker: { kind: "github", project: "acme/api" },
      checks: { build: "npm run build", test: "npm test", browser: false },
      deploy: { environments: ["staging", "production"], command: "pipeline", rollback: "git revert", postCheck: "curl -fsS /health" },
    },
    {
      name: "web",
      repository: "https://github.com/acme/web.git",
      type: "web",
      tracker: { kind: "local", path: "issues", commit: false },
      checks: {},
      deploy: null,
    },
  ],
  delivery: { baseBranch: "main", branchPattern: "{type}/{issue}-{slug}", prStyle: "draft", mergeStyle: "squash", requirePipeline: true },
  knowledge: { kind: "wiki", path: "wiki" },
  limits: { t1_max_changed_lines: 50, max_fix_loops: 3 },
  review: { minEffort: "high", forbidden: ["*-flash"], rank: ["sonnet", "opus"] },
  agents: { claude: true, pi: false },
});

const userConfig = () => ({
  schemaVersion: 1,
  guard: { secrets: { homeExempt: ["~/.ssh/config"] }, optionalInstalls: { enabled: false } },
});

function invalidProject(mutate) {
  const value = projectConfig();
  mutate(value);
  return validateProjectConfig(value);
}

function hasError(result, path, pattern) {
  return result.errors.some((e) => e.path === path && (!pattern || pattern.test(e.message)));
}

function withTemp(fn) {
  const dir = mkdtempSync(join(tmpdir(), "lockstep-config-"));
  try {
    return fn(dir);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

function envFor(dir) {
  return { HOME: join(dir, "home"), XDG_CONFIG_HOME: join(dir, "xdg") };
}

function writeUserConfig(env, value) {
  const file = userConfigPath(env);
  mkdirSync(join(file, ".."), { recursive: true });
  writeFileSync(file, typeof value === "string" ? value : JSON.stringify(value));
  return file;
}

test("valid project config is accepted", () => {
  const result = validateProjectConfig(projectConfig());
  assert.deepEqual(result.errors, []);
  assert.equal(result.ok, true);
  const root = projectConfig();
  root.components[0].path = ".";
  assert.deepEqual(validateProjectConfig(root).errors, []);
  const dotted = projectConfig();
  dotted.components[0].path = "packages/foo..bar";
  assert.deepEqual(validateProjectConfig(dotted).errors, []);
});

test("a project config cannot carry guard preferences", () => {
  const result = invalidProject((c) => {
    c.guard = userConfig().guard;
  });
  assert.ok(hasError(result, "guard", /unknown key/));
});

test("invalid project configs are rejected with a JSON-ish path and a reason", () => {
  const cases = [
    [(c) => (c.schemaVersion = 2), "schemaVersion", /must be 1/],
    [(c) => (c.state.dir = "state"), "state.dir", /\.lockstep/],
    [(c) => (c.state.commit = "yes"), "state.commit", /true or false/],
    [(c) => (c.components = []), "components", /at least one/],
    [(c) => (c.components[0].path = "x", c.components[0].repository = "y"), "components[0]", /exactly one/],
    [(c) => delete c.components[0].path, "components[0]", /needs path/],
    [(c) => (c.components[1].name = "api"), "components[1].name", /duplicate/],
    [(c) => (c.components[0].type = "desktop"), "components[0].type", /must be one of/],
    [(c) => delete c.components[1].tracker.commit, "components[1].tracker.commit", /missing required key "commit"/],
    [(c) => delete c.components[0].tracker.project, "components[0].tracker.project", /missing required key "project"/],
    [(c) => (c.components[0].tracker.path = "x"), "components[0].tracker.path", /only for kind "local"/],
    [(c) => (c.components[0].tracker = { kind: "none", path: "x" }), "components[0].tracker.path", /not allowed/],
    [(c) => (c.components[0].checks.browser = "yes"), "components[0].checks.browser", /true or false/],
    [(c) => (c.components[0].deploy.environments = []), "components[0].deploy.environments", /must not be empty/],
    [(c) => (c.delivery.prStyle = "drafty"), "delivery.prStyle", /must be one of/],
    [(c) => (c.delivery.mergeStyle = "ff"), "delivery.mergeStyle", /must be one of/],
    [(c) => (c.knowledge = { kind: "wiki" }), "knowledge.path", /missing required key "path"/],
    [(c) => (c.knowledge = { kind: "none", path: "x" }), "knowledge.path", /not allowed/],
    [(c) => (c.limits.t1_max_changed_lines = 0), "limits.t1_max_changed_lines", />= 1/],
    [(c) => (c.review.minEffort = "max"), "review.minEffort", /must be one of/],
    [(c) => (c.agents.pi = "yes"), "agents.pi", /true or false/],
    [(c) => (c.components[0].path = "../outside"), "components[0].path", /relative path inside/],
    [(c) => (c.components[0].path = "/tmp/api"), "components[0].path", /relative path inside/],
    [(c) => (c.components[0].path = "C:\\api"), "components[0].path", /relative path inside/],
    [(c) => (c.components[0].path = "C:api"), "components[0].path", /relative path inside/],
    [(c) => (c.components[0].path = "a/../b"), "components[0].path", /relative path inside/],
    [(c) => (c.extra = true), "extra", /unknown key/],
  ];
  for (const [mutate, path, pattern] of cases) {
    const result = invalidProject(mutate);
    assert.equal(result.ok, false, path);
    assert.ok(hasError(result, path, pattern), `${path}: ${JSON.stringify(result.errors)}`);
  }
});

test("missing and wrong-typed required objects are reported, not thrown", () => {
  for (const value of [null, [], "x", 1]) {
    assert.equal(validateProjectConfig(value).ok, false);
  }
  const result = invalidProject((c) => {
    c.limits = null;
    c.review = [];
  });
  assert.ok(hasError(result, "limits", /must be an object/));
  assert.ok(hasError(result, "review", /must be an object/));
});

test("valid user config is accepted; guard paths must be home-relative without ..", () => {
  assert.deepEqual(validateUserConfig(userConfig()).errors, []);
  const cases = [
    [(u) => (u.schemaVersion = 2), "schemaVersion", /must be 1/],
    [(u) => (u.guard.secrets.homeExempt = ["/etc/passwd"]), "guard.secrets.homeExempt[0]", /starting with "~\/"/],
    [(u) => (u.guard.secrets.homeExempt = ["~/../etc/passwd"]), "guard.secrets.homeExempt[0]", /\.\./],
    [(u) => (u.guard.secrets.homeExempt = [42]), "guard.secrets.homeExempt[0]", /must be a string/],
    [(u) => (u.guard.optionalInstalls.enabled = "no"), "guard.optionalInstalls.enabled", /true or false/],
    [(u) => (u.guard.extra = true), "guard.extra", /unknown key/],
    [(u) => (u.extra = true), "extra", /unknown key/],
  ];
  for (const [mutate, path, pattern] of cases) {
    const value = userConfig();
    mutate(value);
    const result = validateUserConfig(value);
    assert.equal(result.ok, false, path);
    assert.ok(hasError(result, path, pattern), `${path}: ${JSON.stringify(result.errors)}`);
  }
});

test("merge replaces only the two preferences and keeps the rest of rules.json", () => {
  const merged = mergeGuardRules(RULES, userConfig());
  assert.deepEqual(merged.secrets.homeExempt, ["~/.ssh/config"]);
  assert.deepEqual(merged.secrets.homeExemptExample, RULES.secrets.homeExemptExample);
  assert.equal(merged.optionalInstalls.enabled, false);
  assert.deepEqual(merged.optionalInstalls.commands, RULES.optionalInstalls.commands);
  assert.deepEqual(merged.optionalInstalls.commands.go, ["mod download", "mod tidy"]);
  assert.equal(RULES.optionalInstalls.enabled, true, "the base rules are not mutated");
  assert.deepEqual(RULES.secrets.homeExempt, []);
});

test("merge with enabled: true still keeps the optional-install command table", () => {
  const value = userConfig();
  value.guard.optionalInstalls.enabled = true;
  const merged = mergeGuardRules(RULES, value);
  assert.equal(merged.optionalInstalls.enabled, true);
  assert.deepEqual(merged.optionalInstalls.commands, RULES.optionalInstalls.commands);
});

test("merge with no usable preferences returns the base rules unchanged", () => {
  assert.equal(mergeGuardRules(RULES, null), RULES);
  assert.equal(mergeGuardRules(RULES, { schemaVersion: 1, guard: {} }), RULES);
});

test("userConfigPath uses XDG_CONFIG_HOME, else the home folder", () => {
  assert.equal(userConfigPath({ HOME: "/home/u" }), "/home/u/.config/lockstep/config.json");
  assert.equal(userConfigPath({ HOME: "/home/u", XDG_CONFIG_HOME: "/cfg" }), "/cfg/lockstep/config.json");
});

test("loadGuardRules applies a valid user config", () =>
  withTemp((dir) => {
    const env = envFor(dir);
    writeUserConfig(env, userConfig());
    const merged = loadGuardRules(RULES, { env, warn: () => {} });
    assert.deepEqual(merged.secrets.homeExempt, ["~/.ssh/config"]);
    assert.equal(merged.optionalInstalls.enabled, false);
  }));

test("loadGuardRules falls back to the strict defaults on a missing file", () =>
  withTemp((dir) => {
    const warnings = [];
    const merged = loadGuardRules(RULES, { env: envFor(dir), warn: (m) => warnings.push(m) });
    assert.equal(merged, RULES);
    assert.deepEqual(warnings, []);
  }));

test("loadGuardRules ignores malformed JSON and invalid configs with a warning", () =>
  withTemp((dir) => {
    const env = envFor(dir);
    const file = writeUserConfig(env, "{nope");
    const warnings = [];
    assert.equal(loadGuardRules(RULES, { env, warn: (m) => warnings.push(m) }), RULES);
    assert.match(warnings[0], /invalid JSON/);
    assert.ok(warnings[0].includes(file));

    writeUserConfig(env, { schemaVersion: 1, guard: { secrets: { homeExempt: ["/etc/passwd"] } } });
    warnings.length = 0;
    assert.equal(loadGuardRules(RULES, { env, warn: (m) => warnings.push(m) }), RULES);
    assert.match(warnings[0], /homeExempt\[0\]: must be a home path/);
  }));

test("a project config written at the user path is ignored, not applied", () =>
  withTemp((dir) => {
    writeUserConfig(envFor(dir), projectConfig());
    const warnings = [];
    assert.equal(loadGuardRules(RULES, { env: envFor(dir), warn: (m) => warnings.push(m) }), RULES);
    assert.match(warnings[0], /unknown key "state"/);
  }));

test("validator CLI: exits 0 on a valid config and 1 with path: message on an invalid one", () => {
  const ok = spawnSync(process.execPath, [CONFIG_CLI, "validate-project", "-"], { input: JSON.stringify(projectConfig()), encoding: "utf8" });
  assert.equal(ok.status, 0, ok.stderr);
  assert.equal(ok.stdout, "OK\n");

  const bad = projectConfig();
  bad.delivery.mergeStyle = "ff";
  const fail = spawnSync(process.execPath, [CONFIG_CLI, "validate-project", "-"], { input: JSON.stringify(bad), encoding: "utf8" });
  assert.equal(fail.status, 1);
  assert.match(fail.stdout, /delivery\.mergeStyle: must be one of/);

  const invalidJson = spawnSync(process.execPath, [CONFIG_CLI, "validate-user", "-"], { input: "{", encoding: "utf8" });
  assert.equal(invalidJson.status, 1);
  assert.match(invalidJson.stderr, /invalid JSON/);
});

test("the schema path pattern and the validator agree", () => {
  const schema = JSON.parse(readFileSync(`${PLUGIN}/config.schema.json`, "utf8"));
  const re = new RegExp(schema.$defs.component.properties.path.pattern);
  const cases = [".", "backend/api", "packages/foo..bar", "../outside", "/tmp/api", "C:\\api", "C:api", "a/../b"];
  for (const path of cases) {
    const value = projectConfig();
    value.components[0].path = path;
    const valid = validateProjectConfig(value).ok;
    assert.equal(re.test(path), valid, `${path}: schema=${re.test(path)} validator=${valid}`);
  }
});

test("validator CLI: user-path prints the resolved file", () => {
  const r = spawnSync(process.execPath, [CONFIG_CLI, "user-path"], {
    env: { PATH: process.env.PATH, HOME: "/home/u", XDG_CONFIG_HOME: "/cfg" },
    encoding: "utf8",
  });
  assert.equal(r.status, 0, r.stderr);
  assert.equal(r.stdout, "/cfg/lockstep/config.json\n");
});
