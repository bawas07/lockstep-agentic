// Lockstep configuration: validation and the per-user guard preferences.
//
// Project config: <project>/.lockstep/config.json (schema in config.schema.json).
// User config:    ~/.config/lockstep/config.json ($XDG_CONFIG_HOME respected).
//
// The user config is the only place that can relax the guard (secrets.homeExempt,
// optionalInstalls.enabled and the #33 switches downloads / remote / pipedShell,
// globally or per project root). A project file is committed and shared, so it
// must never weaken another user's guard. The guard asks before anything writes
// the user config (core.mjs), so init can only do it with the owner's approval.
//
// Dependency-free and Node >= 18 only.
import { readFileSync, realpathSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, isAbsolute, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

export const PROJECT_SCHEMA_VERSION = 1;
export const USER_SCHEMA_VERSION = 1;

export const USER_CONFIG_DIR = "lockstep";
export const USER_CONFIG_FILE = "config.json";

const COMPONENT_TYPES = ["api", "web", "mobile", "cli", "library", "infra", "other"];
const TRACKER_KINDS = ["local", "github", "gitlab", "asana", "jira", "none"];
const HOSTED_TRACKERS = ["github", "gitlab", "asana", "jira"];
const MERGE_STYLES = ["squash", "merge", "rebase"];
const PR_STYLES = ["draft", "ready"];
const KNOWLEDGE_KINDS = ["none", "wiki", "docs"];
const EFFORTS = ["low", "medium", "high", "xhigh"];
const CHECK_KEYS = ["build", "lint", "typecheck", "test", "e2e", "browser"];
// Guard categories the owner may switch off (#33); gates, integrity and secrets are locked.
export const GUARD_SWITCHES = ["downloads", "remote", "pipedShell"];
const SWITCH_VALUES = ["ask", "allow"];

const isObject = (v) => v !== null && typeof v === "object" && !Array.isArray(v);
const isString = (v) => typeof v === "string";
const isNonEmptyString = (v) => isString(v) && v.trim() !== "";
const isBoolean = (v) => typeof v === "boolean";
const isPositiveInt = (v) => Number.isInteger(v) && v >= 1;
const hasOwn = (o, k) => Object.prototype.hasOwnProperty.call(o, k);
const where = (path, key) => (path ? `${path}.${key}` : key);

function err(errors, path, message) {
  errors.push({ path: path || "(root)", message });
}

// Rejects keys the schema does not know, so a typo cannot silently disable a setting.
function onlyKeys(value, path, allowed, errors) {
  for (const key of Object.keys(value)) {
    if (!allowed.includes(key)) err(errors, failPath(path, key), `unknown key "${key}"`);
  }
}

const failPath = (path, key) => where(path, key);

function requireKeys(value, path, required, errors) {
  for (const key of required) {
    if (!hasOwn(value, key)) err(errors, failPath(path, key), `missing required key "${key}"`);
  }
}

function expectString(value, path, errors, { nonEmpty = true } = {}) {
  if (!isString(value)) return err(errors, path, "must be a string");
  if (nonEmpty && value.trim() === "") err(errors, path, "must not be empty");
}

function expectBoolean(value, path, errors) {
  if (!isBoolean(value)) err(errors, path, "must be true or false");
}

function expectEnum(value, path, allowed, errors) {
  if (!allowed.includes(value)) err(errors, path, `must be one of: ${allowed.join(", ")}`);
}

function expectStringArray(value, path, errors, { nonEmpty = false } = {}) {
  if (!Array.isArray(value)) return err(errors, path, "must be an array of strings");
  if (nonEmpty && value.length === 0) err(errors, path, "must not be empty");
  value.forEach((item, i) => expectString(item, `${path}[${i}]`, errors));
}

// Returns { ok, errors }. errors: [{ path, message }], path as JSON-ish keys.
export function validateProjectConfig(value) {
  const errors = [];
  if (!isObject(value)) {
    err(errors, "", "must be a JSON object");
    return { ok: false, errors };
  }
  onlyKeys(value, "", ["schemaVersion", "state", "components", "delivery", "knowledge", "limits", "review", "agents"], errors);
  requireKeys(value, "", ["schemaVersion", "state", "components", "delivery", "knowledge", "limits", "review", "agents"], errors);

  if (hasOwn(value, "schemaVersion") && value.schemaVersion !== PROJECT_SCHEMA_VERSION) {
    err(errors, "schemaVersion", `must be ${PROJECT_SCHEMA_VERSION}`);
  }

  if (hasOwn(value, "state")) validateState(value.state, "state", errors);
  if (hasOwn(value, "components")) validateComponents(value.components, "components", errors);
  if (hasOwn(value, "delivery")) validateDelivery(value.delivery, "delivery", errors);
  if (hasOwn(value, "knowledge")) validateKnowledge(value.knowledge, "knowledge", errors);
  if (hasOwn(value, "limits")) validateLimits(value.limits, "limits", errors);
  if (hasOwn(value, "review")) validateReview(value.review, "review", errors);
  if (hasOwn(value, "agents")) validateAgents(value.agents, "agents", errors);

  return { ok: errors.length === 0, errors };
}

function validateState(value, path, errors) {
  if (!isObject(value)) return err(errors, path, "must be an object");
  onlyKeys(value, path, ["dir", "commit"], errors);
  requireKeys(value, path, ["dir", "commit"], errors);
  if (hasOwn(value, "dir") && value.dir !== ".lockstep") err(errors, where(path, "dir"), 'must be ".lockstep"');
  if (hasOwn(value, "commit")) expectBoolean(value.commit, where(path, "commit"), errors);
}

function isRelativeInsideProject(p) {
  if (p === ".") return true;
  if (/^[A-Za-z]:/.test(p) || /^[\\/]/.test(p)) return false;
  return !p.split(/[\\/]/).includes("..");
}

function validateComponents(value, path, errors) {
  if (!Array.isArray(value)) return err(errors, path, "must be an array");
  if (value.length === 0) err(errors, path, "must have at least one component");
  const names = new Set();
  value.forEach((component, i) => {
    const p = `${path}[${i}]`;
    if (!isObject(component)) return err(errors, p, "must be an object");
    onlyKeys(component, p, ["name", "type", "path", "repository", "tracker", "checks", "deploy"], errors);
    requireKeys(component, p, ["name", "type", "tracker", "checks"], errors);
    if (hasOwn(component, "name")) {
      expectString(component.name, where(p, "name"), errors);
      if (isString(component.name)) {
        if (names.has(component.name)) err(errors, where(p, "name"), `duplicate component name "${component.name}"`);
        names.add(component.name);
      }
    }
    if (hasOwn(component, "type")) expectEnum(component.type, where(p, "type"), COMPONENT_TYPES, errors);
    const hasPath = hasOwn(component, "path");
    const hasRepo = hasOwn(component, "repository");
    if (hasPath && hasRepo) err(errors, p, "use exactly one of path (in this project) or repository (another repo)");
    if (!hasPath && !hasRepo) err(errors, p, "needs path (in this project) or repository (another repo)");
    if (hasPath) {
      expectString(component.path, where(p, "path"), errors);
      if (isString(component.path) && !isRelativeInsideProject(component.path)) {
        err(errors, where(p, "path"), "must be a relative path inside the project (no absolute path, no \"..\")");
      }
    }
    if (hasRepo) expectString(component.repository, where(p, "repository"), errors);
    if (hasOwn(component, "tracker")) validateTracker(component.tracker, where(p, "tracker"), errors);
    if (hasOwn(component, "checks")) validateChecks(component.checks, where(p, "checks"), errors);
    if (hasOwn(component, "deploy") && component.deploy !== null) validateDeploy(component.deploy, where(p, "deploy"), errors);
  });
}

function validateTracker(value, path, errors) {
  if (!isObject(value)) return err(errors, path, "must be an object");
  onlyKeys(value, path, ["kind", "path", "commit", "project"], errors);
  requireKeys(value, path, ["kind"], errors);
  if (!hasOwn(value, "kind")) return;
  expectEnum(value.kind, where(path, "kind"), TRACKER_KINDS, errors);
  if (value.kind === "local") {
    requireKeys(value, path, ["path", "commit"], errors);
    if (hasOwn(value, "path")) expectString(value.path, where(path, "path"), errors);
    if (hasOwn(value, "commit")) expectBoolean(value.commit, where(path, "commit"), errors);
    if (hasOwn(value, "project")) err(errors, where(path, "project"), 'is only for hosted trackers, not "local"');
  } else if (HOSTED_TRACKERS.includes(value.kind)) {
    requireKeys(value, path, ["project"], errors);
    if (hasOwn(value, "project")) expectString(value.project, where(path, "project"), errors);
    if (hasOwn(value, "path")) err(errors, where(path, "path"), 'is only for kind "local"');
    if (hasOwn(value, "commit")) err(errors, where(path, "commit"), 'is only for kind "local"');
  } else if (value.kind === "none") {
    for (const key of ["path", "commit", "project"]) {
      if (hasOwn(value, key)) err(errors, where(path, key), 'is not allowed when kind is "none"');
    }
  }
}

function validateChecks(value, path, errors) {
  if (!isObject(value)) return err(errors, path, "must be an object");
  onlyKeys(value, path, CHECK_KEYS, errors);
  for (const key of CHECK_KEYS) {
    if (!hasOwn(value, key)) continue;
    if (key === "browser") expectBoolean(value.browser, where(path, key), errors);
    else expectString(value[key], where(path, key), errors);
  }
}

function validateDeploy(value, path, errors) {
  if (!isObject(value)) return err(errors, path, "must be null or an object");
  onlyKeys(value, path, ["environments", "command", "rollback", "postCheck"], errors);
  requireKeys(value, path, ["environments"], errors);
  if (hasOwn(value, "environments")) expectStringArray(value.environments, where(path, "environments"), errors, { nonEmpty: true });
  for (const key of ["command", "rollback", "postCheck"]) {
    if (hasOwn(value, key)) expectString(value[key], where(path, key), errors);
  }
}

function validateDelivery(value, path, errors) {
  if (!isObject(value)) return err(errors, path, "must be an object");
  onlyKeys(value, path, ["baseBranch", "branchPattern", "prStyle", "mergeStyle", "requirePipeline"], errors);
  requireKeys(value, path, ["baseBranch", "branchPattern", "prStyle", "mergeStyle", "requirePipeline"], errors);
  for (const key of ["baseBranch", "branchPattern"]) {
    if (hasOwn(value, key)) expectString(value[key], where(path, key), errors);
  }
  if (hasOwn(value, "prStyle")) expectEnum(value.prStyle, where(path, "prStyle"), PR_STYLES, errors);
  if (hasOwn(value, "mergeStyle")) expectEnum(value.mergeStyle, where(path, "mergeStyle"), MERGE_STYLES, errors);
  if (hasOwn(value, "requirePipeline")) expectBoolean(value.requirePipeline, where(path, "requirePipeline"), errors);
}

function validateKnowledge(value, path, errors) {
  if (!isObject(value)) return err(errors, path, "must be an object");
  onlyKeys(value, path, ["kind", "path"], errors);
  requireKeys(value, path, ["kind"], errors);
  if (!hasOwn(value, "kind")) return;
  expectEnum(value.kind, where(path, "kind"), KNOWLEDGE_KINDS, errors);
  if (value.kind === "none") {
    if (hasOwn(value, "path")) err(errors, where(path, "path"), 'is not allowed when kind is "none"');
  } else {
    requireKeys(value, path, ["path"], errors);
    if (hasOwn(value, "path")) expectString(value.path, where(path, "path"), errors);
  }
}

function validateLimits(value, path, errors) {
  if (!isObject(value)) return err(errors, path, "must be an object");
  onlyKeys(value, path, ["t1_max_changed_lines", "max_fix_loops"], errors);
  requireKeys(value, path, ["t1_max_changed_lines", "max_fix_loops"], errors);
  for (const key of ["t1_max_changed_lines", "max_fix_loops"]) {
    if (hasOwn(value, key) && !isPositiveInt(value[key])) err(errors, where(path, key), "must be an integer >= 1");
  }
}

function validateReview(value, path, errors) {
  if (!isObject(value)) return err(errors, path, "must be an object");
  onlyKeys(value, path, ["minEffort", "forbidden", "rank"], errors);
  requireKeys(value, path, ["minEffort", "forbidden", "rank"], errors);
  if (hasOwn(value, "minEffort")) expectEnum(value.minEffort, where(path, "minEffort"), EFFORTS, errors);
  if (hasOwn(value, "forbidden")) expectStringArray(value.forbidden, where(path, "forbidden"), errors);
  if (hasOwn(value, "rank")) expectStringArray(value.rank, where(path, "rank"), errors);
}

function validateAgents(value, path, errors) {
  if (!isObject(value)) return err(errors, path, "must be an object");
  onlyKeys(value, path, ["claude", "pi"], errors);
  requireKeys(value, path, ["claude", "pi"], errors);
  for (const key of ["claude", "pi"]) {
    if (hasOwn(value, key)) expectBoolean(value[key], where(path, key), errors);
  }
}

// Per-user guard preferences. No project config may carry this shape.
export function validateUserConfig(value) {
  const errors = [];
  if (!isObject(value)) {
    err(errors, "", "must be a JSON object");
    return { ok: false, errors };
  }
  onlyKeys(value, "", ["schemaVersion", "guard"], errors);
  requireKeys(value, "", ["schemaVersion", "guard"], errors);
  if (hasOwn(value, "schemaVersion") && value.schemaVersion !== USER_SCHEMA_VERSION) {
    err(errors, "schemaVersion", `must be ${USER_SCHEMA_VERSION}`);
  }
  if (hasOwn(value, "guard")) {
    const guard = value.guard;
    if (!isObject(guard)) err(errors, "guard", "must be an object");
    else {
      onlyKeys(guard, "guard", ["secrets", "optionalInstalls", ...GUARD_SWITCHES, "projects"], errors);
      validateSwitches(guard, "guard", errors);
      if (hasOwn(guard, "projects")) {
        if (!isObject(guard.projects)) err(errors, "guard.projects", "must be an object keyed by absolute project root");
        else {
          for (const [root, value] of Object.entries(guard.projects)) {
            const p = `guard.projects[${JSON.stringify(root)}]`;
            if (!isAbsolute(root)) err(errors, p, "must be keyed by an absolute project root");
            else if (root.split(/[\\/]/).includes("..")) err(errors, p, 'must not contain ".."');
            if (!isObject(value)) {
              err(errors, p, "must be an object");
              continue;
            }
            onlyKeys(value, p, GUARD_SWITCHES, errors);
            validateSwitches(value, p, errors);
          }
        }
      }
      if (hasOwn(guard, "secrets")) {
        if (!isObject(guard.secrets)) err(errors, "guard.secrets", "must be an object");
        else {
          onlyKeys(guard.secrets, "guard.secrets", ["homeExempt"], errors);
          if (hasOwn(guard.secrets, "homeExempt")) {
            expectStringArray(guard.secrets.homeExempt, "guard.secrets.homeExempt", errors);
            if (Array.isArray(guard.secrets.homeExempt)) {
              guard.secrets.homeExempt.forEach((entry, i) => {
                const p = `guard.secrets.homeExempt[${i}]`;
                if (typeof entry !== "string") return;
                if (!entry.startsWith("~/") || entry.length <= 2) {
                  return err(errors, p, 'must be a home path starting with "~/"');
                }
                if (entry.split("/").includes("..")) err(errors, p, 'must not contain ".."');
              });
            }
          }
        }
      }
      if (hasOwn(guard, "optionalInstalls")) {
        if (!isObject(guard.optionalInstalls)) err(errors, "guard.optionalInstalls", "must be an object");
        else {
          onlyKeys(guard.optionalInstalls, "guard.optionalInstalls", ["enabled"], errors);
          if (hasOwn(guard.optionalInstalls, "enabled")) {
            expectBoolean(guard.optionalInstalls.enabled, "guard.optionalInstalls.enabled", errors);
          }
        }
      }
    }
  }
  return { ok: errors.length === 0, errors };
}

function validateSwitches(value, path, errors) {
  for (const key of GUARD_SWITCHES) {
    if (hasOwn(value, key)) expectEnum(value[key], where(path, key), SWITCH_VALUES, errors);
  }
}

export function userConfigPath(env = process.env) {
  const xdg = isNonEmptyString(env.XDG_CONFIG_HOME) ? env.XDG_CONFIG_HOME : join(env.HOME || homedir(), ".config");
  return join(xdg, USER_CONFIG_DIR, USER_CONFIG_FILE);
}

const realOrNull = (p) => {
  try {
    return realpathSync(p);
  } catch {
    return null;
  }
};

// The switches for this session: the entry for the launch folder
// (CLAUDE_PROJECT_DIR, matched exactly after resolving symlinks; never an
// ancestor and never the agent's cwd), else the global value, else the rules
// default (downloads allow, remote and pipedShell ask; #40). A launch folder that
// cannot be resolved gets the global values.
export function resolveSwitches(rules, guard, projectDir) {
  const out = { ...(rules.switches ?? {}) };
  for (const key of GUARD_SWITCHES) if (SWITCH_VALUES.includes(guard?.[key])) out[key] = guard[key];
  const projects = isObject(guard?.projects) ? guard.projects : null;
  const launch = projects && isNonEmptyString(projectDir) ? realOrNull(projectDir) : null;
  if (launch) {
    for (const [root, value] of Object.entries(projects)) {
      if ((realOrNull(root) ?? resolve(root)) !== launch || !isObject(value)) continue;
      for (const key of GUARD_SWITCHES) if (SWITCH_VALUES.includes(value[key])) out[key] = value[key];
    }
  }
  return out;
}

// Replaces only the per-user preferences and preserves everything else in
// rules.json (notably optionalInstalls.commands and homeExemptExample).
export function mergeGuardRules(rules, userConfig, projectDir) {
  if (!userConfig || !isObject(userConfig.guard)) return rules;
  const guard = userConfig.guard;
  const hasHomeExempt = Array.isArray(guard.secrets?.homeExempt);
  const hasOptional = isBoolean(guard.optionalInstalls?.enabled);
  const switches = resolveSwitches(rules, guard, projectDir);
  const switchesChanged = GUARD_SWITCHES.some((k) => switches[k] !== rules.switches?.[k]);
  if (!hasHomeExempt && !hasOptional && !switchesChanged) return rules;
  const merged = {
    ...rules,
    ...(hasHomeExempt ? { secrets: { ...rules.secrets, homeExempt: [...guard.secrets.homeExempt] } } : {}),
    ...(hasOptional ? { optionalInstalls: { ...rules.optionalInstalls, enabled: guard.optionalInstalls.enabled } } : {}),
    ...(switchesChanged ? { switches } : {}),
  };
  return merged;
}

// Reads and applies the user config. A missing file is normal; a malformed or
// invalid one is ignored with a warning and the shipped defaults apply (empty
// homeExempt, optional installs ask, downloads allow, remote and pipedShell
// ask). Known risk (#40): a user's `downloads: ask` is lost in that case.
export function loadGuardRules(rules, { env = process.env, warn = () => {} } = {}) {
  const file = userConfigPath(env);
  let text;
  try {
    text = readFileSync(file, "utf8");
  } catch (error) {
    if (error.code !== "ENOENT") warn(`Lockstep: ignoring ${file}: ${error.message}`);
    return rules;
  }
  let parsed;
  try {
    parsed = JSON.parse(text);
  } catch (error) {
    warn(`Lockstep: ignoring ${file}: invalid JSON (${error.message})`);
    return rules;
  }
  const result = validateUserConfig(parsed);
  if (!result.ok) {
    const first = result.errors[0];
    warn(`Lockstep: ignoring ${file}: ${first.path}: ${first.message}`);
    return rules;
  }
  return mergeGuardRules(rules, parsed, env.CLAUDE_PROJECT_DIR);
}

// ---------------------------------------------------------------- CLI

function readInput(file) {
  return readFileSync(file === "-" ? 0 : file, "utf8");
}

function validateFile(file, kind) {
  let value;
  try {
    value = JSON.parse(readInput(file));
  } catch (error) {
    process.stderr.write(`invalid JSON: ${error.message}\n`);
    process.exit(1);
  }
  const result = kind === "user" ? validateUserConfig(value) : validateProjectConfig(value);
  if (result.ok) {
    process.stdout.write("OK\n");
    return;
  }
  for (const error of result.errors) process.stdout.write(`${error.path}: ${error.message}\n`);
  process.exit(1);
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const [command, file] = process.argv.slice(2);
  if (command === "user-path") {
    process.stdout.write(`${userConfigPath()}\n`);
  } else if ((command === "validate-project" || command === "validate-user") && file) {
    validateFile(file, command === "validate-user" ? "user" : "project");
  } else {
    process.stderr.write(
      "Usage: node guard/config.mjs validate-project <file|-> | validate-user <file|-> | user-path\n"
    );
    process.exit(2);
  }
}
