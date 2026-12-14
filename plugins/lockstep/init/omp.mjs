// Deterministic helpers for the oh-my-pi install step of lockstep-init.
// Print-only: nothing here writes project or user files. Run directly:
//   node init/omp.mjs source [--plugin-root <dir>]
//   node init/omp.mjs cache [--home <dir>]
//   node init/omp.mjs merge-extensions <current-json> <extension-dir>
//   node init/omp.mjs plan [--plugin-root <dir>] [--home <dir>]
//                              [--global <json>] [--project <json>]
//                              [--scope user|project] [--project-root <dir>]
//   node init/omp.mjs merge-config-extensions <config.yml> <json-array>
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

export function projectInstalledPlugin(projectRoot) {
  const file = join(projectRoot, ".omp", "plugins", "installed_plugins.json");
  try {
    const data = JSON.parse(readFileSync(file, "utf8"));
    const entries = data?.plugins?.["lockstep@lockstep-agentic"];
    if (!Array.isArray(entries)) return null;
    const project = entries.filter((entry) => entry && entry.enabled !== false && entry.scope === "project" && typeof entry.installPath === "string");
    return project.length ? project[project.length - 1] : null;
  } catch {
    return null;
  }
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

export function mergeConfigExtensions(text, extensions) {
  const newline = text.includes("\r\n") ? "\r\n" : "\n";
  const lines = text.length ? text.replace(/\r\n/g, "\n").split("\n") : [];
  if (lines.length && lines[lines.length - 1] === "") lines.pop();
  const keyIndex = lines.findIndex((line) => /^extensions\s*:/.test(line));
  const rendered = ["extensions:", ...extensions.map((value) => `  - ${JSON.stringify(value)}`)];
  if (keyIndex === -1) {
    lines.push(...rendered);
  } else {
    const inline = lines[keyIndex].replace(/^extensions\s*:/, "").trim();
    let end = keyIndex + 1;
    if (inline) {
      if (!inline.startsWith("[") || !inline.endsWith("]")) {
        throw new Error("extensions is not an inline JSON array or a block list");
      }
      JSON.parse(inline);
    } else {
      while (end < lines.length && (/^\s/.test(lines[end]) || lines[end].trim() === "")) end++;
      for (const line of lines.slice(keyIndex + 1, end)) {
        if (line.trim() && !/^\s+-\s+/.test(line)) throw new Error("extensions block has an unsupported entry");
      }
    }
    lines.splice(keyIndex, end - keyIndex, ...rendered);
  }
  return lines.join(newline) + newline;
}

export function plan({ pluginRoot, home, global, project, scope = "user", projectRoot }) {
  const source = pluginSource(pluginRoot);
  const globalList = parseJsonArray(global) ?? [];
  if (scope === "project") {
    if (!projectRoot) throw new Error("project scope needs projectRoot");
    const installed = projectInstalledPlugin(projectRoot);
    const installedDir = installed ? join(installed.installPath, "omp") : null;
    const projectList = parseJsonArray(project);
    const base = [...globalList.filter((value) => !isOurCacheEntry(value)), ...(projectList ?? [])];
    const merged = installedDir ? mergeExtensions(base, installedDir) : null;
    return {
      mode: "project",
      source,
      cacheDir: installed ? installed.installPath : null,
      version: installed ? installed.version : null,
      extensionDir: installedDir,
      skills: installed ? cacheSkillNames(installed.installPath) : [],
      projectRoot,
      projectConfigPath: join(projectRoot, ".omp", "config.yml"),
      projectExtensions: projectList ?? null,
      globalExtensions: globalList,
      mergedProjectExtensions: merged,
      removedExtensions: [...new Set([...globalList, ...(projectList ?? [])].filter((value) => isOurCacheEntry(value) && value !== installedDir))],
    };
  }
  const cache = installedCache(home);
  const extensionDir = cache ? join(cache.dir, "omp") : null;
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
  const projectRoot = options["project-root"] ?? process.cwd();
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
      scope: options.scope === "project" ? "project" : "user",
      projectRoot,
    });
    process.stdout.write(`${JSON.stringify(result, null, 2)}\n`);
    return 0;
  }
  if (command === "merge-config-extensions") {
    const [file, json] = rest.filter((value) => !value.startsWith("--"));
    const current = file && existsSync(file) ? readFileSync(file, "utf8") : "";
    let list;
    try {
      list = JSON.parse(json);
    } catch {
      throw new Error("extensions must be a JSON array");
    }
    if (!Array.isArray(list) || !list.every((value) => typeof value === "string")) {
      throw new Error("extensions must be a JSON array");
    }
    process.stdout.write(mergeConfigExtensions(current, list));
    return 0;
  }
  return 2;
}

if (import.meta.url === `file://${process.argv[1]}`) {
  process.exitCode = main(process.argv.slice(2));
}
