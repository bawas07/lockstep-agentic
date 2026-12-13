// Deterministic helpers for the oh-my-pi install step of lockstep-init.
// Print-only: nothing here writes project or user files. Run directly:
//   node init/omp.mjs source [--plugin-root <dir>]
//   node init/omp.mjs cache [--home <dir>]
//   node init/omp.mjs merge-extensions <current-json> <extension-dir>
//   node init/omp.mjs plan [--plugin-root <dir>] [--home <dir>]
//                              [--global <json>] [--project <json>]
import { existsSync, readFileSync, readdirSync, statSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { spawnSync } from "node:child_process";

export const CACHE_RE = /^lockstep-agentic___lockstep___(.+)$/;

function flags(args) {
  const out = {};
  for (let i = 0; i < args.length; i++) {
    const arg = args[i];
    if (!arg.startsWith("--")) continue;
    out[arg.slice(2)] = args[i + 1];
    i++;
  }
  return out;
}

export function pluginSource(pluginRoot, run = spawnSync) {
  const remote = run("git", ["-C", pluginRoot, "remote", "get-url", "origin"], { encoding: "utf8" });
  if (remote.status === 0 && remote.stdout.trim()) return remote.stdout.trim();
  // Marketplace installs have no .git; use the manifest repository instead.
  try {
    const manifest = JSON.parse(readFileSync(join(pluginRoot, ".claude-plugin", "plugin.json"), "utf8"));
    if (typeof manifest.repository === "string" && manifest.repository) return manifest.repository;
  } catch {}
  return pluginRoot;
}

export function installedCache(home) {
  const base = join(home, ".omp", "plugins", "cache", "plugins");
  if (!existsSync(base)) return null;
  const versions = readdirSync(base)
    .map((name) => ({ name, match: CACHE_RE.exec(name) }))
    .filter((entry) => entry.match && statSync(join(base, entry.name)).isDirectory())
    .sort((a, b) => a.match[1].localeCompare(b.match[1], undefined, { numeric: true }));
  if (versions.length === 0) return null;
  const latest = versions[versions.length - 1];
  return { dir: join(base, latest.name), version: latest.match[1] };
}

export function cacheSkillNames(cacheDir) {
  const dir = join(cacheDir, "skills");
  if (!existsSync(dir)) return [];
  return readdirSync(dir)
    .filter((name) => existsSync(join(dir, name, "SKILL.md")))
    .sort();
}

export function isOurCacheEntry(value) {
  return typeof value === "string" && /\/plugins\/cache\/plugins\/lockstep-agentic___lockstep___[^/]+\/omp$/.test(value);
}

export function mergeExtensions(current, extensionDir) {
  const list = Array.isArray(current) ? current.filter((value) => typeof value === "string") : [];
  const kept = [...new Set(list.filter((value) => value !== extensionDir && !isOurCacheEntry(value)))];
  return [...kept, extensionDir];
}

export function parseJsonArray(value) {
  if (value === undefined) return undefined;
  try {
    const parsed = JSON.parse(value);
    return Array.isArray(parsed) ? parsed.filter((item) => typeof item === "string") : [];
  } catch {
    return [];
  }
}

export function plan({ pluginRoot, home, global, project }) {
  const source = pluginSource(pluginRoot);
  const cache = installedCache(home);
  const extensionDir = cache ? join(cache.dir, "omp") : null;
  const globalList = parseJsonArray(global) ?? [];
  const projectList = parseJsonArray(project);
  const current = extensionDir ? mergeExtensions(globalList, extensionDir) : globalList;
  const removed = globalList.filter((value) => isOurCacheEntry(value) && value !== extensionDir);
  return {
    source,
    cacheDir: cache ? cache.dir : null,
    version: cache ? cache.version : null,
    extensionDir,
    skills: cache ? cacheSkillNames(cache.dir) : [],
    globalExtensions: globalList,
    mergedExtensions: current,
    removedExtensions: removed,
    projectExtensions: projectList ?? null,
    projectOverride: projectList !== undefined && (extensionDir === null || !projectList.includes(extensionDir)),
  };
}

function main(argv) {
  const [command, ...rest] = argv;
  const options = flags(rest);
  const home = options.home ?? homedir();
  const pluginRoot = options["plugin-root"] ?? process.env.CLAUDE_PLUGIN_ROOT ?? process.cwd();
  if (command === "source") {
    process.stdout.write(`${pluginSource(pluginRoot)}\n`);
    return 0;
  }
  if (command === "cache") {
    const cache = installedCache(home);
    process.stdout.write(cache ? `${cache.dir}\n` : "\n");
    return 0;
  }
  if (command === "merge-extensions") {
    const [current, dir] = rest.filter((value) => !value.startsWith("--"));
    if (!dir) return 2;
    process.stdout.write(`${JSON.stringify(mergeExtensions(parseJsonArray(current), dir))}\n`);
    return 0;
  }
  if (command === "plan") {
    const result = plan({
      pluginRoot,
      home,
      global: options.global,
      project: options.project,
    });
    process.stdout.write(`${JSON.stringify(result, null, 2)}\n`);
    return 0;
  }
  return 2;
}

if (import.meta.url === `file://${process.argv[1]}`) {
  process.exitCode = main(process.argv.slice(2));
}
