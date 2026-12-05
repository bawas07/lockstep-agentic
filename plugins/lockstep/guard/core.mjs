// Lockstep guard: decides allow | ask | deny for one tool call.
//
// Reads the filesystem only to follow symlinks and expand globs; never runs the
// command it inspects. Rules are data in rules.json.
//
// The guard is a best-effort safety net (DESIGN 8.2): it reads command text,
// not the programs a command runs. When the command name or a git/gh/glab
// subcommand is decided at run time (variables, substitutions, globs, aliases),
// it asks.

import { readdirSync, realpathSync } from "node:fs";
import { basename, dirname, isAbsolute, join, resolve } from "node:path";

export const MAX_COMMAND = 64 * 1024;
export const SHELL_TOOLS = ["Bash", "Monitor"];
export const PATH_TOOLS = ["Read", "Edit", "Write", "MultiEdit", "NotebookEdit"];
export const OTHER_TOOLS = ["Grep", "PowerShell"];

const SEVERITY = { allow: 0, ask: 1, deny: 2 };
const ALLOW = { decision: "allow", reason: "" };
const ask = (reason) => ({ decision: "ask", reason });
const deny = (reason) => ({ decision: "deny", reason });

const KEYWORDS = new Set(["if", "then", "else", "elif", "fi", "do", "done", "while", "until", "case", "esac", "!", "{", "}", "for", "select", "in"]);
const SHELLS = new Set(["bash", "sh", "zsh", "dash", "ksh", "mksh", "fish", "ash", "csh", "tcsh"]);
const STDIN_RUNNERS = new Set(["at", "batch"]);
const INTERPRETERS = new Set(["python", "python2", "python3", "node", "nodejs", "perl", "ruby", "deno", "bun", "php", "lua", "luajit", "osascript", "Rscript", "julia"]);
const AWKS = new Set(["awk", "gawk", "mawk", "nawk"]);
const SEDS = new Set(["sed", "gsed"]);
const GREPS = new Set(["grep", "egrep", "fgrep", "rg", "ag", "ack"]);
const INTERP_RISK =
  /\b(git\s+(push|commit|merge|pull|clone|fetch)|gh\s|glab\s|subprocess|child_process|os\.(system|popen|exec\w*|spawn\w*)|exec(Sync|File|FileSync)?\s*\(|spawn(Sync)?\s*\(|Popen|system\s*\(|proc_open|shell_exec|passthru|popen|do shell script|io\.popen|Deno\.(run|Command)|`|\|\s*getline)/;
const MUTATORS = new Set(["cp", "mv", "rm", "rmdir", "ln", "install", "truncate", "tee", "touch", "chmod", "chown", "dd", "rsync", "unlink", "shred"]);
const COPIERS = new Set(["cp", "mv", "ln", "install", "rsync"]);
const OUT_REDIRS = new Set([">", ">>", ">|", "&>", "&>>", "<>"]);
const GIT_ENV = /^(GIT_CONFIG\w*|GIT_SSH|GIT_SSH_COMMAND|GIT_EXTERNAL_DIFF|GIT_ASKPASS|GIT_EDITOR|GIT_PAGER|GIT_SEQUENCE_EDITOR|GIT_EXEC_PATH|GIT_TEMPLATE_DIR)=/;
const SAFE_PAGER_KEYS = /^(core\.pager|core\.editor|sequence\.editor|pager\..*|GIT_PAGER|GIT_EDITOR|GIT_SEQUENCE_EDITOR)$/i;

// GIT_PAGER=cat, core.editor=true ...: values that run nothing interesting.
function safeGitValue(key, value, R) {
  return SAFE_PAGER_KEYS.test(key) && R.safeGitPagers.includes(String(value).trim());
}

export class ParseError extends Error {}

// ---------------------------------------------------------------- utilities

export function worst(results) {
  let best = ALLOW;
  for (const r of results) if (SEVERITY[r.decision] > SEVERITY[best.decision]) best = r;
  return best;
}

const esc = (s) => s.replace(/[.+^${}()|[\]\\]/g, "\\$&");
const short = (s) => (s.length > 120 ? `${s.slice(0, 117)}...` : s);

// Rule globs: ** crosses "/", * and ? do not.
function globToRe(glob, flags = "") {
  let re = "";
  for (let i = 0; i < glob.length; i++) {
    const c = glob[i];
    if (c === "*") {
      if (glob[i + 1] === "*") {
        re += ".*";
        i++;
      } else re += "[^/]*";
    } else if (c === "?") re += "[^/]";
    else re += esc(c);
  }
  return new RegExp(`^${re}$`, flags);
}

const POSIX_CLASSES = { alpha: "a-zA-Z", digit: "0-9", alnum: "a-zA-Z0-9", upper: "A-Z", lower: "a-z", space: "\\s", punct: "!-/:-@[-`{-~", xdigit: "0-9a-fA-F", word: "\\w" };

// Shell globs in command words: * ? [...] including [!x] and [[:alpha:]].
function shellGlobToRe(glob, flags = "") {
  let re = "";
  for (let i = 0; i < glob.length; i++) {
    const c = glob[i];
    if (c === "*") re += "[^/]*";
    else if (c === "?") re += "[^/]";
    else if (c === "[") {
      let j = i + 1;
      if (glob[j] === "!" || glob[j] === "^") j++;
      if (glob[j] === "]") j++;
      let body = "";
      let closed = false;
      for (; j < glob.length; j++) {
        if (glob[j] === "[" && glob[j + 1] === ":") {
          const e = glob.indexOf(":]", j + 2);
          if (e !== -1) {
            body += POSIX_CLASSES[glob.slice(j + 2, e)] ?? "";
            j = e + 1;
            continue;
          }
        }
        if (glob[j] === "]") {
          closed = true;
          break;
        }
        body += glob[j] === "\\" ? "\\\\" : glob[j] === "^" ? "\\^" : glob[j];
      }
      if (!closed) re += "\\[";
      else {
        const neg = glob[i + 1] === "!" || glob[i + 1] === "^";
        const lead = glob[i + (neg ? 2 : 1)] === "]" ? "\\]" : "";
        re += `[${neg ? "^" : ""}${lead}${body}]`;
        i = j;
      }
    } else re += esc(c);
  }
  return new RegExp(`^${re}$`, flags);
}

const hasGlob = (s) => /[*?[]/.test(s);

// Expands {a,b} alternatives (no ranges), at most 64 results and 8 levels.
export function braceExpand(text, limit = 64, depth = 0) {
  if (depth > 8 || text.length > 4096) return [text];
  const m = text.match(/^(.*?)\{([^{}]*,[^{}]*)\}(.*)$/s);
  if (!m) return [text];
  const out = [];
  for (const alt of m[2].split(",")) {
    for (const e of braceExpand(`${m[1]}${alt}${m[3]}`, limit, depth + 1)) {
      out.push(e);
      if (out.length >= limit) return out;
    }
  }
  return out;
}

// ---------------------------------------------------------------- secrets

export function compileRules(rules, ctx) {
  const flags = ctx.platform === "darwin" || ctx.platform === "win32" ? "i" : "";
  const home = ctx.home;
  const homeAbs = rules.secrets.home.map((p) => (p.startsWith("~/") ? join(home, p.slice(2)) : p));
  return {
    ...rules,
    _flags: flags,
    _names: rules.secrets.names.map((g) => globToRe(g, flags)),
    _exempt: rules.secrets.exempt.map((g) => globToRe(g, flags)),
    _home: homeAbs.map((abs) => {
      const firstGlob = abs.search(/[*?]/);
      const dir = firstGlob === -1 ? dirname(abs) : abs.slice(0, abs.lastIndexOf("/", firstGlob));
      // The folder counts as secret too (grep -r TOKEN ~/.aws), except folders
      // that mostly hold ordinary settings.
      const broad = [home, "/proc", join(home, ".claude"), join(home, ".config")];
      return { abs, literal: firstGlob === -1, re: globToRe(abs, flags), dir: broad.includes(dir) ? null : dir };
    }),
    _homeExempt: (rules.secrets.homeExempt ?? []).map((p) => globToRe(p.startsWith("~/") ? join(home, p.slice(2)) : p, flags)),
    _sourceAllow: rules.sourceAllow.map((g) => globToRe(g, flags)),
    _scripts: rules.scripts.map((g) => globToRe(g)),
    _configRun: rules.git.configRunKeys.map((g) => globToRe(g.toLowerCase())),
  };
}

function secretMatch(p, R) {
  const base = basename(p);
  if (R._exempt.some((re) => re.test(base))) return false;
  if (R._homeExempt.some((re) => re.test(p))) return false;
  if (R._names.some((re) => re.test(base))) return true;
  const cmp = R._flags ? p.toLowerCase() : p;
  for (const h of R._home) {
    if (h.re.test(p)) return true;
    if (h.dir && cmp === (R._flags ? h.dir.toLowerCase() : h.dir)) return true;
  }
  return false;
}

function expandHome(text, home) {
  if (text === "~") return home;
  if (text.startsWith("~/")) return join(home, text.slice(2));
  const user = text.match(/^~([a-z_][\w-]*)(\/.*)?$/);
  if (user) return join(dirname(home), user[1], user[2] ?? "");
  return text.replace(/^\$\{?HOME\}?(?=\/|$)/, home);
}

function absPath(text, ctx, cwd) {
  const expanded = expandHome(text, ctx.home);
  if (/[$\u0000`]/.test(expanded)) return null;
  return isAbsolute(expanded) ? expanded : cwd ? resolve(cwd, expanded) : null;
}

// Follows symlinks for an existing path, or for the parent of a new file.
function realOf(p) {
  try {
    return realpathSync(p);
  } catch {
    try {
      return join(realpathSync(dirname(p)), basename(p));
    } catch {
      return p;
    }
  }
}

function secretPath(text, R, ctx, cwd) {
  const expanded = expandHome(text, ctx.home);
  if (/[$\u0000`]/.test(expanded)) return secretMatch(basename(expanded), R);
  const abs = isAbsolute(expanded) ? expanded : cwd ? resolve(cwd, expanded) : expanded;
  if (secretMatch(abs, R)) return true;
  if (isAbsolute(abs)) {
    const real = realOf(abs);
    if (real !== abs && secretMatch(real, R)) return true;
  }
  return false;
}

// Expands a glob path level by level against the disk. Returns the matching
// paths, or null when a level cannot be read (unknown or missing folder).
function expandGlobPath(abs, flags, limit = 300) {
  const parts = abs.split("/");
  let bases = [parts[0] === "" ? "/" : parts[0]];
  for (let i = 1; i < parts.length; i++) {
    const part = parts[i];
    if (part === "") continue;
    if (!hasGlob(part)) {
      bases = bases.map((b) => join(b, part));
      continue;
    }
    const re = shellGlobToRe(part, flags);
    const dotOk = part.startsWith(".");
    const next = [];
    for (const b of bases) {
      let entries;
      try {
        entries = readdirSync(b);
      } catch {
        return null;
      }
      for (const e of entries) {
        if ((dotOk || !e.startsWith(".")) && re.test(e)) next.push(join(b, e));
        if (next.length > limit) return null;
      }
    }
    bases = next;
  }
  return bases;
}

// A glob such as ".e*" or "~/.aws/*": does it name, or expand to, a secret?
// With a readable folder the files on disk decide; otherwise known secret
// names decide, unless the glob is generic enough to match ordinary names.
function secretGlob(text, R, ctx, cwd) {
  const expanded = expandHome(text, ctx.home);
  if (!hasGlob(expanded)) return secretPath(expanded, R, ctx, cwd);
  const abs = isAbsolute(expanded) ? expanded : cwd ? resolve(cwd, expanded) : null;
  if (abs) {
    const matches = expandGlobPath(abs, R._flags);
    if (matches) return matches.some((m) => secretPath(m, R, ctx, cwd));
  }
  const base = basename(expanded);
  const baseRe = shellGlobToRe(base, R._flags);
  const dotOk = base.startsWith(".");
  if (abs) {
    const fullRe = shellGlobToRe(abs, R._flags);
    if (R._home.some((h) => h.literal && (dotOk || !basename(h.abs).startsWith(".")) && fullRe.test(h.abs))) return true;
    // The glob text itself falls inside a secret pattern (e.g. /proc/*/environ).
    if (R._home.some((h) => !h.literal && h.re.test(abs))) return true;
  }
  if (R.secrets.decoys.some((d) => baseRe.test(d))) return false;
  return R.secrets.probes.some((p) => (dotOk || !p.startsWith(".")) && baseRe.test(p) && secretMatch(p, R));
}

// Globs given to recursive searchers (find -name, grep --include, rg -g, the
// Grep tool): they apply in every subfolder and "*" matches dotfiles, so the
// disk of the current folder proves nothing. Known secret names decide, unless
// the glob also matches ordinary names.
function secretOptionGlob(text, R) {
  const base = basename(text.replace(/\/+$/, "")) || text;
  if (!hasGlob(base)) return secretMatch(base, R);
  const re = shellGlobToRe(base, R._flags);
  if (R.secrets.decoys.some((d) => re.test(d))) return false;
  return R.secrets.probes.some((p) => re.test(p) && secretMatch(p, R));
}

// All the ways one word can name a file: as is, after "=", after "@"
// (curl -d @file, httpie f@file), before/after ":" (docker -v a:b, git rev:path),
// comma lists (--mount src=x,dst=y), attached short values (-d@.env, -T.env).
function argCandidates(word) {
  const t = word.text;
  if (!t || /^[a-z][a-z0-9+.-]*:\/\//i.test(t)) return [];
  const out = new Set();
  for (const w of word.brace ? braceExpand(t) : [t]) {
    let list = [];
    if (w.startsWith("-")) {
      const eq = w.indexOf("=");
      if (eq !== -1) list.push(w.slice(eq + 1));
      else if (!w.startsWith("--") && w.length > 2) list.push(w.slice(2));
    } else {
      list.push(w);
      const eq = w.indexOf("=");
      if (eq !== -1) list.push(w.slice(eq + 1));
    }
    list = list.flatMap((c) => [c, ...c.split(","), c.split(";")[0]]);
    list = list.flatMap((c) => (c.includes("=") && !c.startsWith("=") ? [c, c.slice(c.indexOf("=") + 1)] : [c]));
    for (const c of [...list]) {
      if (c.startsWith("@")) list.push(c.slice(1));
      else if (c.includes("@")) list.push(c.slice(c.indexOf("@") + 1));
      const colon = c.indexOf(":");
      if (colon > 0 && !c.includes("//")) list.push(c.slice(0, colon), c.slice(colon + 1));
      else if (colon === 0) list.push(c.slice(1));
    }
    for (const c of list) if (c) out.add(c);
  }
  return [...out];
}

export function isSecretWord(word, R, ctx, cwd, mode = "path") {
  for (const c of argCandidates(word)) {
    if (mode === "option") {
      if (secretOptionGlob(c, R)) return c;
      continue;
    }
    const globbed = (word.glob || word.brace) && hasGlob(c);
    if (globbed ? secretGlob(c, R, ctx, cwd) : secretPath(c, R, ctx, cwd)) return c;
  }
  return null;
}

// ---------------------------------------------------------------- protected paths

function isClaudeSettings(p) {
  return /^settings(\.local)?\.json$/.test(basename(p)) && basename(dirname(p)) === ".claude";
}

// The per-user guard preferences. Writing them can relax the guard, so an agent
// must get the owner's approval first; lockstep-init does this after the yes.
function lockstepUserConfigPath(ctx) {
  const base = ctx.xdgConfigHome || join(ctx.home, ".config");
  return join(base, "lockstep", "config.json");
}

function isLockstepUserConfig(p, ctx) {
  return p === lockstepUserConfigPath(ctx);
}

const trimSlash = (p) => p.replace(/[\\/]+$/, "");

function sourceCouldReplaceConfig(source) {
  const base = basename(source);
  if (base === "config.json") return true;
  if (!/[*?[{]/.test(base)) return false;
  for (const pattern of braceExpand(base, 1000)) {
    try {
      // braceExpand handles comma alternatives; ranges such as {a..z} stay
      // unresolved, so ask instead of guessing whether they can name config.json.
      if (pattern.includes("{")) return true;
      if (shellGlobToRe(pattern).test("config.json")) return true;
    } catch {
      return true;
    }
  }
  return false;
}

function isLockstepUserConfigDir(p, ctx) {
  const dir = dirname(lockstepUserConfigPath(ctx));
  return trimSlash(p) === trimSlash(dir) || trimSlash(p) === trimSlash(realOf(dir));
}

function isGitControl(p, ctx) {
  const parts = p.split("/");
  const gi = parts.lastIndexOf(".git");
  if (gi !== -1 && (parts[gi + 1] === "config" || parts[gi + 1] === "hooks")) return true;
  return p === join(ctx.home, ".gitconfig") || p === join(ctx.home, ".config", "git", "config");
}

function protectedWrite(text, ctx, cwd, { copyDest = false, sources = [], ancestor = false, ancestorAsk = false } = {}) {
  const abs = absPath(text, ctx, cwd);
  const p = abs ? realOf(abs) : text;
  const plugins = join(ctx.home, ".claude", "plugins");
  const pluginsReal = realOf(plugins);
  for (const q of new Set([p, abs].filter(Boolean))) {
    if (q === plugins || q.startsWith(`${plugins}/`) || q === pluginsReal || q.startsWith(`${pluginsReal}/`)) {
      return deny(`"${text}" is inside ~/.claude/plugins; the guard protects installed plugins, including itself`);
    }
    const isAncestor = isAbsolute(q) && (q === "/" || plugins.startsWith(`${q}/`) || pluginsReal.startsWith(`${q}/`));
    if (ancestor && isAncestor) return deny(`"${text}" contains ~/.claude/plugins; the guard protects installed plugins, including itself`);
    if (ancestorAsk && isAncestor) return ask(`writing into "${text}" can overwrite installed plugins; it needs the owner's approval`);
    const root = ctx.pluginRoot;
    if (root && (q === root || q.startsWith(`${root}/`)) && root.startsWith(`${plugins}/`)) {
      return deny(`"${text}" is part of the installed Lockstep plugin`);
    }
  }
  if (isClaudeSettings(p) || (abs && isClaudeSettings(abs))) return ask(`writing "${text}" can change permissions or hooks; it needs the owner's approval`);
  if (isLockstepUserConfig(p, ctx) || (abs && isLockstepUserConfig(abs, ctx))) {
    return ask(`writing "${text}" changes the Lockstep guard preferences; it needs the owner's approval`);
  }
  if (
    copyDest &&
    (isLockstepUserConfigDir(p, ctx) || (abs && isLockstepUserConfigDir(abs, ctx))) &&
    sources.some(sourceCouldReplaceConfig)
  ) {
    return ask(`copying "${text}" into the Lockstep guard preferences folder can replace config.json; it needs the owner's approval`);
  }
  if (copyDest && basename(p) === ".claude" && sources.some((s) => /^settings(\.local)?\.json$/.test(basename(s)))) {
    return ask(`copying settings into "${text}" can change permissions or hooks; it needs the owner's approval`);
  }
  if (isGitControl(p, ctx) || (abs && isGitControl(abs, ctx))) return ask(`writing "${text}" can change what git runs (config or hooks); it needs the owner's approval`);
  return null;
}

// ---------------------------------------------------------------- lexer

function matchParen(src, j) {
  let depth = 1;
  let k = j;
  while (k < src.length) {
    const ch = src[k];
    if (ch === "\\") {
      k += 2;
      continue;
    }
    if (ch === "'") {
      const e = src.indexOf("'", k + 1);
      if (e === -1) throw new ParseError("unclosed single quote");
      k = e + 1;
      continue;
    }
    if (ch === '"') {
      k++;
      while (k < src.length && src[k] !== '"') k += src[k] === "\\" ? 2 : 1;
      if (k >= src.length) throw new ParseError("unclosed double quote");
      k++;
      continue;
    }
    if (ch === "(") depth++;
    else if (ch === ")" && --depth === 0) return [src.slice(j, k), k + 1];
    k++;
  }
  throw new ParseError("unclosed $( or (");
}

function matchBrace(src, j) {
  let depth = 1;
  let k = j;
  while (k < src.length) {
    const ch = src[k];
    if (ch === "\\") {
      k += 2;
      continue;
    }
    if (ch === "'") {
      const e = src.indexOf("'", k + 1);
      if (e === -1) throw new ParseError("unclosed single quote");
      k = e + 1;
      continue;
    }
    if (ch === '"') {
      k++;
      while (k < src.length && src[k] !== '"') k += src[k] === "\\" ? 2 : 1;
      k++;
      continue;
    }
    if (ch === "$" && src[k + 1] === "(") {
      k = matchParen(src, k + 2)[1];
      continue;
    }
    if (ch === "{") depth++;
    else if (ch === "}" && --depth === 0) return [src.slice(j, k), k + 1];
    k++;
  }
  throw new ParseError("unclosed ${");
}

// Finds $(...), backticks and ${...} in text the shell expands like a
// double-quoted string (unquoted here-doc bodies, ${...} operands).
function collectSubs(text, subs) {
  let k = 0;
  while (k < text.length) {
    const ch = text[k];
    if (ch === "\\") {
      k += 2;
      continue;
    }
    if (ch === "$" && text[k + 1] === "(") {
      const [inner, e] = matchParen(text, k + 2);
      subs.push(inner);
      k = e;
      continue;
    }
    if (ch === "$" && text[k + 1] === "{") {
      const [inner, e] = matchBrace(text, k + 2);
      collectSubs(inner, subs);
      k = e;
      continue;
    }
    if (ch === "`") {
      const e = text.indexOf("`", k + 1);
      if (e === -1) throw new ParseError("unclosed backtick");
      subs.push(text.slice(k + 1, e));
      k = e + 1;
      continue;
    }
    k++;
  }
}

function decodeAnsiC(s) {
  return s.replace(/\\(x[0-9a-fA-F]{1,2}|u[0-9a-fA-F]{1,4}|U[0-9a-fA-F]{1,8}|[0-7]{1,3}|c.|.)/gs, (m, e) => {
    if (e[0] === "x" || e[0] === "u" || e[0] === "U") return String.fromCodePoint(Math.min(parseInt(e.slice(1), 16), 0x10ffff));
    if (/^[0-7]/.test(e)) return String.fromCharCode(parseInt(e, 8));
    if (e[0] === "c") return String.fromCharCode(e.charCodeAt(1) & 31);
    return { n: "\n", t: "\t", r: "\r", a: "\x07", b: "\b", e: "\x1b", E: "\x1b", f: "\f", v: "\v" }[e] ?? e;
  });
}

// Returns { tokens, subs }. Tokens: {t:"word", text, dynamic, glob, brace, quoted},
// {t:"op", v}, {t:"redir", op, fd}, {t:"heredoc", hd}. subs: inner scripts of
// $(...), backticks and <(...)/>(...), analysed recursively. The character
// \u0000 stands for "output of a substitution" and always makes a word dynamic,
// also when the text is lexed again (eval, bash -c, env -S, trap ...).
export function lex(src) {
  const tokens = [];
  const subs = [];
  const pending = [];
  const n = src.length;
  let i = 0;
  let word = null;
  const start = () => {
    if (!word) word = { t: "word", text: "", dynamic: false, glob: false, brace: false, quoted: false, sawBrace: false };
  };
  const end = () => {
    if (!word) return;
    if (word.text === "[" || word.text === "[[" || word.text === "]" || word.text === "]]") word.glob = false;
    if (word.sawBrace && /\{[^{}]*(,|\.\.)[^{}]*\}/.test(word.text)) word.brace = true;
    if (word.text.includes("\u0000")) word.dynamic = true;
    tokens.push(word);
    word = null;
  };

  function readDollar(j) {
    const nx = src[j + 1];
    if (nx === "(") {
      const [inner, k] = matchParen(src, j + 2);
      subs.push(inner);
      word.dynamic = true;
      word.text += "\u0000";
      return k;
    }
    if (nx === "{") {
      const [inner, k] = matchBrace(src, j + 2);
      collectSubs(inner, subs);
      word.text += `\${${inner}}`;
      word.dynamic = true;
      return k;
    }
    const m = src.slice(j + 1, j + 200).match(/^([A-Za-z_][A-Za-z0-9_]*|[0-9@*#?$!-])/);
    if (m) {
      word.text += `$${m[1]}`;
      word.dynamic = true;
      return j + 1 + m[1].length;
    }
    word.text += "$";
    return j + 1;
  }

  function readBacktick(j) {
    let k = j + 1;
    let s = "";
    while (k < n && src[k] !== "`") {
      if (src[k] === "\\") {
        s += src[k + 1] ?? "";
        k += 2;
      } else s += src[k++];
    }
    if (k >= n) throw new ParseError("unclosed backtick");
    subs.push(s);
    word.dynamic = true;
    word.text += "\u0000";
    return k + 1;
  }

  function readDouble(j) {
    while (j < n) {
      const ch = src[j];
      if (ch === '"') return j + 1;
      if (ch === "\\") {
        const nx = src[j + 1];
        if (nx === "\n") j += 2;
        else if (nx !== undefined && '$`"\\'.includes(nx)) {
          word.text += nx;
          j += 2;
        } else {
          word.text += ch;
          j++;
        }
        continue;
      }
      if (ch === "$") j = readDollar(j);
      else if (ch === "`") j = readBacktick(j);
      else word.text += src[j++];
    }
    throw new ParseError("unclosed double quote");
  }

  function readHeredocBodies(j) {
    for (const hd of pending.splice(0)) {
      const lines = [];
      while (j < n) {
        const e = src.indexOf("\n", j);
        const line = src.slice(j, e === -1 ? n : e);
        j = e === -1 ? n : e + 1;
        if ((hd.strip ? line.replace(/^\t+/, "") : line) === hd.delim) {
          hd.body = lines.join("\n");
          break;
        }
        lines.push(line);
      }
      if (hd.body === null) hd.body = lines.join("\n");
      if (!hd.quoted) collectSubs(hd.body, subs);
    }
    return j;
  }

  while (i < n) {
    const c = src[i];
    if (c === "\\") {
      if (src[i + 1] === "\n") {
        i += 2;
        continue;
      }
      start();
      word.text += src[i + 1] ?? "";
      i += 2;
      continue;
    }
    if (c === "'") {
      start();
      word.quoted = true;
      const j = src.indexOf("'", i + 1);
      if (j === -1) throw new ParseError("unclosed single quote");
      word.text += src.slice(i + 1, j);
      i = j + 1;
      continue;
    }
    if (c === "$" && src[i + 1] === "'") {
      start();
      word.quoted = true;
      let j = i + 2;
      let raw = "";
      while (j < n && src[j] !== "'") {
        if (src[j] === "\\") {
          raw += src.slice(j, j + 2);
          j += 2;
        } else raw += src[j++];
      }
      if (j >= n) throw new ParseError("unclosed $' quote");
      word.text += decodeAnsiC(raw);
      i = j + 1;
      continue;
    }
    if (c === '"') {
      start();
      word.quoted = true;
      i = readDouble(i + 1);
      continue;
    }
    if (c === "$") {
      start();
      i = readDollar(i);
      continue;
    }
    if (c === "`") {
      start();
      i = readBacktick(i);
      continue;
    }
    if (c === "#" && !word) {
      const j = src.indexOf("\n", i);
      i = j === -1 ? n : j;
      continue;
    }
    if (c === " " || c === "\t" || c === "\r") {
      end();
      i++;
      continue;
    }
    if (c === "\n") {
      end();
      tokens.push({ t: "op", v: "\n" });
      i++;
      if (pending.length) i = readHeredocBodies(i);
      continue;
    }
    if ((c === "<" || c === ">") && src[i + 1] === "(" && !word) {
      start();
      const [inner, j] = matchParen(src, i + 2);
      subs.push(inner);
      word.dynamic = true;
      word.text += "\u0000";
      i = j;
      continue;
    }
    if (c === "<" || c === ">" || (c === "&" && src[i + 1] === ">")) {
      let fd = null;
      if (word && /^\d+$/.test(word.text) && !word.quoted && !word.dynamic) {
        fd = word.text;
        word = null;
      } else end();
      const op = src.slice(i, i + 3).match(/^(&>>|&>|<<<|<<-|<<|<>|>>|>\||>&|<&|>|<)/)[1];
      i += op.length;
      tokens.push({ t: "redir", op, fd });
      if (op === "<<" || op === "<<-") {
        while (src[i] === " " || src[i] === "\t") i++;
        let d = "";
        let q = false;
        while (i < n && !/[\s;&|<>()]/.test(src[i])) {
          const ch = src[i];
          if (ch === "'" || ch === '"') {
            q = true;
            const j = src.indexOf(ch, i + 1);
            if (j === -1) throw new ParseError("unclosed quote in here-doc delimiter");
            d += src.slice(i + 1, j);
            i = j + 1;
          } else if (ch === "\\") {
            q = true;
            d += src[i + 1] ?? "";
            i += 2;
          } else d += src[i++];
        }
        const hd = { delim: d, strip: op === "<<-", quoted: q, body: null };
        pending.push(hd);
        tokens.push({ t: "heredoc", hd });
      }
      continue;
    }
    const op = ["&&", "||", "|&", ";;", ";", "|", "&", "(", ")"].find((o) => src.startsWith(o, i));
    if (op) {
      end();
      tokens.push({ t: "op", v: op });
      i += op.length;
      continue;
    }
    start();
    if (c === "*" || c === "?" || c === "[") word.glob = true;
    if (c === "{") word.sawBrace = true;
    word.text += c;
    i++;
  }
  end();
  for (const hd of pending) {
    if (hd.body === null) hd.body = "";
  }
  return { tokens, subs };
}

// Splits tokens into simple commands: {words, redirs, heredocs, pipeIn, pipeOut}.
export function segments(tokens) {
  const segs = [];
  const fresh = (pipeIn = false) => ({ words: [], redirs: [], heredocs: [], pipeIn, pipeOut: false });
  let cur = fresh();
  let target = null;
  for (const tok of tokens) {
    if (tok.t === "op") {
      const pipe = tok.v === "|" || tok.v === "|&";
      if (cur.words.length || cur.redirs.length) {
        cur.pipeOut = pipe;
        segs.push(cur);
      }
      cur = fresh(pipe);
      target = null;
    } else if (tok.t === "redir") {
      const r = { op: tok.op, fd: tok.fd, target: null };
      cur.redirs.push(r);
      target = tok.op === "<<" || tok.op === "<<-" ? null : r;
    } else if (tok.t === "heredoc") {
      cur.heredocs.push(tok.hd);
    } else if (target) {
      target.target = tok;
      target = null;
    } else cur.words.push(tok);
  }
  if (cur.words.length || cur.redirs.length) segs.push(cur);
  return segs;
}

// ---------------------------------------------------------------- analysis

export function analyzeScript(src, R, ctx, state, depth = 0) {
  if (depth > 8) return [ask("command is nested too deeply to inspect")];
  if (src.length > MAX_COMMAND) return [ask("command is too long to inspect")];
  let lexed;
  try {
    lexed = lex(src);
  } catch (err) {
    return [ask(`command could not be parsed (${err.message})`)];
  }
  const results = [];
  for (const sub of lexed.subs) results.push(...analyzeScript(sub, R, ctx, { ...state }, depth + 1));
  for (const seg of segments(lexed.tokens)) results.push(...analyzeSegment(seg, R, ctx, state, depth));
  return results;
}

const isOpt = (w) => w.text.startsWith("-") && w.text !== "-";
const ASSIGN = /^[A-Za-z_][A-Za-z0-9_]*(\[[^\]]*\])?\+?=/;

// Skips options, consuming a value for short flags in `shortValue` (also inside
// clusters such as -iu) and long flags in `longValue`. Returns the index of the
// first non-option word.
function skipOptions(words, shortValue = "", longValue = []) {
  let k = 0;
  while (k < words.length && isOpt(words[k])) {
    const t = words[k].text;
    k++;
    if (t === "--") break;
    if (t.startsWith("--")) {
      if (!t.includes("=") && longValue.includes(t)) k++;
      continue;
    }
    for (let c = 1; c < t.length; c++) {
      if (shortValue.includes(t[c])) {
        if (c === t.length - 1) k++;
        break;
      }
    }
  }
  return k;
}

// Value of a short or long flag, e.g. -c 'x', -cx, --command=x (and -c -- x).
function optionValue(words, shortFlag, longFlags = [], anywhere = false) {
  for (let k = 0; k < words.length; k++) {
    const t = words[k].text;
    if (t === "--") break;
    for (const lf of longFlags) {
      if (t === lf) return words[k + 1] ?? { text: "" };
      if (t.startsWith(`${lf}=`)) return { ...words[k], text: t.slice(lf.length + 1) };
    }
    if (shortFlag && /^-[A-Za-z]+/.test(t) && !t.startsWith("--")) {
      const at = t.indexOf(shortFlag, 1);
      if (at !== -1) {
        const rest = t.slice(at + 1);
        if (rest) return { ...words[k], text: rest };
        let v = k + 1;
        if (words[v]?.text === "--") v++;
        return words[v] ?? { text: "" };
      }
    }
    if (!t.startsWith("-") && !anywhere) break;
  }
  return null;
}

const WRAPPERS = {
  sudo: ["ughpCDrtUT", ["--user", "--group", "--host", "--prompt", "--close-from", "--chdir", "--role", "--type", "--other-user", "--command-timeout"]],
  doas: ["uC", []],
  nohup: ["", []],
  exec: ["a", []],
  time: ["fo", ["--format", "--output"]],
  stdbuf: ["ioe", ["--input", "--output", "--error"]],
  nice: ["n", ["--adjustment"]],
  ionice: ["cnp", ["--class", "--classdata", "--pid"]],
  chronic: ["", []],
  setsid: ["", []],
  unbuffer: ["", []],
  command: ["", []],
  builtin: ["", []],
  busybox: ["", []],
  strace: ["eoOpsuEPSXbI", []],
  ltrace: ["eopsuSnAD", []],
  chroot: ["", ["--userspec", "--groups"]],
  taskset: ["", []],
  numactl: ["", []],
  caffeinate: ["tw", []],
  catchsegv: ["", []],
  "with-contenv": ["", []],
  firejail: ["", []],
};

// Wrapper commands that run another command as a single string argument.
function splitResult(word, gitConfigEnv) {
  if (word && word.dynamic) return { dynamicSplit: true, gitConfigEnv };
  return { split: word ? word.text : "", gitConfigEnv };
}

function gitEnvRisk(text, R) {
  if (!GIT_ENV.test(text)) return false;
  const eq = text.indexOf("=");
  return !(R && safeGitValue(text.slice(0, eq), text.slice(eq + 1), R));
}

function unwrap(words, state, R) {
  let w = words;
  let gitConfigEnv = false;
  let claudeEnv = false;
  for (let guard = 0; guard < 30; guard++) {
    while (w.length && !w[0].quoted && KEYWORDS.has(w[0].text)) w = w.slice(1);
    if (w.length && w[0].text === "function" && !w[0].quoted) {
      w = w.slice(2);
      continue;
    }
    while (w.length && ASSIGN.test(w[0].text)) {
      if (gitEnvRisk(w[0].text, R)) gitConfigEnv = true;
      if (/^CLAUDE_/.test(w[0].text)) claudeEnv = true;
      w = w.slice(1);
    }
    if (!w.length) return { words: w, gitConfigEnv, claudeEnv };
    const name = basename(w[0].text);
    const rest = w.slice(1);
    // chroot DIR cmd, taskset MASK cmd: drop the first positional too.
    if (name === "chroot" || name === "taskset") {
      const k = skipOptions(rest, "", WRAPPERS[name][1]);
      w = rest.slice(k + 1);
      continue;
    }
    if (name === "env") {
      let k = 0;
      while (k < rest.length && (isOpt(rest[k]) || ASSIGN.test(rest[k].text))) {
        const t = rest[k].text;
        if (gitEnvRisk(t, R)) gitConfigEnv = true;
        if (/^CLAUDE_/.test(t)) claudeEnv = true;
        if (t === "--") {
          k++;
          break;
        }
        if (t.startsWith("--split-string")) {
          const v = t.includes("=") ? { ...rest[k], text: t.slice(t.indexOf("=") + 1) } : rest[k + 1];
          const tail = rest.slice(k + (t.includes("=") ? 1 : 2));
          if (v?.dynamic) return { dynamicSplit: true, gitConfigEnv };
          return { split: [v?.text ?? "", ...tail.map((x) => x.text)].join(" "), gitConfigEnv };
        }
        if (t.startsWith("-") && !t.startsWith("--")) {
          const s = t.indexOf("S");
          if (s !== -1) {
            const attached = t.slice(s + 1);
            const v = attached ? { ...rest[k], text: attached } : rest[k + 1];
            if (v?.dynamic) return { dynamicSplit: true, gitConfigEnv };
            return { split: [v?.text ?? "", ...rest.slice(k + (attached ? 1 : 2)).map((x) => x.text)].join(" "), gitConfigEnv };
          }
          k += /[uCaP]$/.test(t) ? 2 : 1;
          continue;
        }
        k += ["--unset", "--chdir", "--argv0"].includes(t) ? 2 : 1;
      }
      w = rest.slice(k);
      continue;
    }
    if (["export", "declare", "typeset", "local", "readonly"].includes(name)) {
      if (rest.some((x) => gitEnvRisk(x.text, R))) state.gitConfigEnv = true;
      return { words: [], gitConfigEnv, claudeEnv };
    }
    if (name === "command" && rest.some((x) => x.text === "-v" || x.text === "-V")) return { words: [], gitConfigEnv, claudeEnv };
    if (name === "coproc") {
      w = rest.length > 1 && rest[1].text === "{" ? rest.slice(1) : rest;
      continue;
    }
    if (name === "timeout") {
      const k = skipOptions(rest, "sk", ["--signal", "--kill-after"]);
      w = rest.slice(k + 1);
      continue;
    }
    if (name === "watch") {
      const k = skipOptions(rest, "nd", ["--interval", "--differences"]);
      const tail = rest.slice(k);
      if (tail.some((x) => x.dynamic)) return { dynamicSplit: true, gitConfigEnv };
      return { split: tail.map((x) => x.text).join(" "), gitConfigEnv };
    }
    if (name === "flock") {
      // flock [options] FILE (-c CMD | CMD...): -c counts only among flock's
      // options or directly after the lock file.
      const lead = optionValue(rest, "c", ["--command"]);
      if (lead !== null) return splitResult(lead, gitConfigEnv);
      const k = skipOptions(rest, "wEc", ["--timeout", "--conflict-exit-code", "--command"]);
      const after = rest.slice(k + 1);
      if (after[0] && (after[0].text === "-c" || after[0].text === "--command")) return splitResult(after[1], gitConfigEnv);
      w = after;
      continue;
    }
    if (name === "su" || name === "runuser" || name === "script") {
      // -c counts among the leading options, or (su USER -c CMD) right after the user.
      const lead = optionValue(rest, "c", ["--command"], name === "su");
      if (lead !== null) return splitResult(lead, gitConfigEnv);
      if (name === "su") return { words: [], gitConfigEnv, claudeEnv };
      if (name === "script") return { words: w, gitConfigEnv, claudeEnv };
      const k = skipOptions(rest, "ugs", ["--user", "--group", "--shell"]);
      const tail = rest.slice(k);
      // `runuser -u user cmd` runs cmd; `su user [-c cmd]` opens a shell or runs cmd.
      if (name === "runuser" && rest.slice(0, k).some((x) => x.text === "-u" || x.text.startsWith("--user"))) {
        w = tail;
        continue;
      }
      const afterUser = tail.slice(1);
      const c = optionValue(afterUser, "c", ["--command"]);
      if (c !== null) return splitResult(c, gitConfigEnv);
      return { words: [], gitConfigEnv, claudeEnv };
    }
    if (name === "trap") {
      const first = rest.find((x) => !isOpt(x));
      return splitResult(first, gitConfigEnv);
    }
    if (WRAPPERS[name]) {
      const [sv, lv] = WRAPPERS[name];
      w = rest.slice(skipOptions(rest, sv, lv));
      continue;
    }
    return { words: w, gitConfigEnv, claudeEnv };
  }
  return { words: w, gitConfigEnv, claudeEnv };
}

// Positional words after skipping options (and listed option values) and "+toolchain".
function positionals(args, valueFlags = []) {
  const out = [];
  for (let k = 0; k < args.length; k++) {
    const t = args[k].text;
    if (t === "--") {
      out.push(...args.slice(k + 1));
      break;
    }
    if (isOpt(args[k])) {
      if (!t.includes("=") && valueFlags.includes(t)) k++;
      continue;
    }
    if (t.startsWith("+")) continue;
    out.push(args[k]);
  }
  return out;
}

// Leading positionals that may be the subcommand: a positional is a candidate
// until one appears that is not directly after an option (which might have
// taken it as a value). Listed value flags always consume their value.
// Returns { pos, count }: all positionals, and how many leading ones are candidates.
function leadCandidates(args, valueFlags = []) {
  const pos = positionals(args, valueFlags);
  let count = 0;
  let afterOpt = false;
  for (let k = 0; k < args.length; k++) {
    const a = args[k];
    const t = a.text;
    if (t === "--") break;
    if (isOpt(a)) {
      if (!t.includes("=") && valueFlags.includes(t)) {
        k++;
        afterOpt = false;
        continue;
      }
      afterOpt = !t.includes("=") && (t.startsWith("--") || t.length === 2);
      continue;
    }
    if (t.startsWith("+")) continue;
    count++;
    if (!afterOpt) break;
    afterOpt = false;
  }
  return { pos, count: Math.min(count, pos.length) };
}

function gitSub(args, R) {
  let k = 0;
  const withValue = new Set(["-C", "-c", "--git-dir", "--work-tree", "--namespace", "--super-prefix", "--config-env", "--exec-path", "--list-cmds"]);
  while (k < args.length && args[k].text.startsWith("-")) {
    const t = args[k].text;
    let cfg = null;
    if (t === "-c" || t === "--config-env") cfg = args[k + 1]?.text ?? "";
    else if (t.startsWith("--config-env=")) cfg = t.slice(13);
    else if (/^-c./.test(t)) cfg = t.slice(2);
    if (cfg !== null && configRuns(cfg, R)) return { runsConfig: cfg };
    if (/^--(upload-pack|receive-pack|exec)(=|$)/.test(t)) return { runsConfig: t };
    k += withValue.has(t) && !t.includes("=") ? 2 : 1;
  }
  return { sub: args[k], rest: args.slice(k + 1) };
}

// Git config keys whose value git runs as a command (aliases with "!", hooks, pagers ...).
function configRuns(keyOrPair, R, value) {
  const eq = keyOrPair.indexOf("=");
  const key = (eq === -1 ? keyOrPair : keyOrPair.slice(0, eq)).toLowerCase();
  const val = value ?? (eq === -1 ? null : keyOrPair.slice(eq + 1));
  if (val !== null && safeGitValue(key, val, R)) return false;
  return R._configRun.some((re) => re.test(key));
}

function apiWrites(args) {
  return args.some((a, k) => {
    const t = a.text;
    if (/^(-X|--method)$/.test(t)) return !/^get$/i.test(args[k + 1]?.text ?? "");
    if (/^-X./.test(t)) return !/^-Xget$/i.test(t);
    if (/^--method=/.test(t)) return !/^--method=get$/i.test(t);
    return /^(-f|-F|--field|--raw-field|--input)$/.test(t) || /^(-f|-F).+/.test(t) || /^--(field|raw-field|input)=/.test(t) || t === "graphql";
  });
}

function secretArgs(name, args, seg, line, R, ctx, cwd) {
  const out = [];
  const texts = args.map((a) => a.text);
  // grep/rg/ag and jq/yq: the first positional is a search pattern or filter,
  // not a file, unless it is given with -e/-f/--regexp/--file/--from-file.
  let patternIdx = -1;
  const filterFirst = GREPS.has(name) || ["jq", "yq", "gojq", "jaq"].includes(name);
  if (filterFirst && !texts.some((t) => /^(-e|-f|--regexp|--file|--from-file)(=|$)/.test(t) || (GREPS.has(name) && /^-[A-Za-z]*[ef]$/.test(t)))) {
    const valueFlags = new Set(["-A", "-B", "-C", "-m", "--max-count", "-t", "--type", "-T", "--type-not", "-j", "--threads", "--context", "--after-context", "--before-context", "-g", "--glob", "--iglob", "--include", "--exclude", "--exclude-dir", "--ignore-file", "--max-depth", "-d"]);
    for (let k = 0; k < args.length; k++) {
      if (isOpt(args[k])) {
        if (valueFlags.has(args[k].text)) k++;
        continue;
      }
      patternIdx = k;
      break;
    }
  }
  const findLike = name === "find" && (texts.some((t) => ["-exec", "-execdir", "-ok", "-okdir"].includes(t)) || seg.pipeOut);
  const dashDash = texts.indexOf("--");
  let skipRest = false;
  for (let k = 0; k < args.length; k++) {
    const a = args[k];
    const t = a.text;
    const prev = args[k - 1]?.text;
    if (k === patternIdx) continue;
    if (skipRest) continue;
    if (GREPS.has(name) && (prev === "-e" || prev === "--regexp")) continue;
    // Loading a secret into a program (owner decision): --env-file, --secret src=, dotenv -e.
    if (R.envLoadFlags.some((f) => t.startsWith(`${f}=`) || prev === f)) continue;
    if (["dotenv", "dotenvx", "dotenv-cli"].includes(name) && (prev === "-e" || prev === "-f" || t.startsWith("-e"))) continue;
    // git log -S/-G/--grep/--author values are search strings.
    if (name === "git" && (/^(-S|-G|--grep|--author|--committer|--format|--pretty)/.test(t) || ["-S", "-G", "--grep", "--author", "--committer"].includes(prev))) continue;
    if (name === "zip" && t === "-x") {
      skipRest = true;
      continue;
    }
    if (/^--(exclude|ignore)/.test(t) || ["--exclude", "--exclude-dir", "--exclude-from", "--ignore", "--ignore-file"].includes(prev)) continue;
    const globOpt = ["--include", "-g", "--glob", "--iglob", "--include-dir"].includes(prev) || /^--(include|glob|iglob)=/.test(t);
    const gitSpec = name === "git" && dashDash !== -1 && k > dashDash;
    const asGlob = globOpt || gitSpec || (findLike && ["-name", "-iname", "-path", "-ipath", "-wholename"].includes(prev));
    if (isOpt(a) && !t.includes("=") && t.startsWith("--")) continue;
    const word = /^--(include|glob|iglob)=/.test(t) ? { ...a, text: t.slice(t.indexOf("=") + 1), glob: true } : a;
    const hit = isSecretWord(word, R, ctx, cwd, asGlob && hasGlob(word.text) ? "option" : "path");
    if (hit) out.push(deny(`"${short(line)}" uses the secret file "${hit}"`));
  }
  return out;
}

function analyzeSegment(seg, R, ctx, state, depth) {
  const results = [];
  const cwd = state.cwd;

  for (const r of seg.redirs) {
    if (!r.target || r.op === ">&" || r.op === "<&" || r.op === "<<<") continue;
    if (/^\/dev\/(tcp|udp)\//.test(r.target.text)) results.push(ask(`redirection to "${r.target.text}" opens a network connection; it needs the owner's approval`));
    const hit = isSecretWord(r.target, R, ctx, cwd);
    if (hit) results.push(deny(`redirection uses the secret file "${hit}"`));
    if (OUT_REDIRS.has(r.op)) {
      const p = protectedWrite(r.target.text, ctx, cwd);
      if (p) results.push(p);
    }
  }

  const un = unwrap(seg.words, state, R);
  if (un.dynamicSplit) return [...results, ask("a wrapper runs a command decided at run time")];
  if (un.split !== undefined) return [...results, ...analyzeScript(un.split, R, ctx, state, depth + 1)];
  const words = un.words;
  if (!words.length) return results;

  const cmdWord = words[0];
  const line = words.map((x) => x.text.replace(/\u0000/g, "$(…)")).join(" ");
  if (cmdWord.dynamic || cmdWord.glob || cmdWord.brace) return [...results, ask(`the command name in "${short(line)}" is decided at run time`)];
  let name = basename(cmdWord.text);
  const ver = name.match(/^(pip|python)(\d+(\.\d+)*)$/);
  if (ver) name = ver[1] === "pip" ? "pip" : "python3";
  if (name === "pip3") name = "pip";
  const args = words.slice(1);
  const texts = args.map((a) => a.text);

  if (name === "cd" || name === "pushd") {
    const target = args.find((a) => !isOpt(a));
    if (!target) state.cwd = ctx.home;
    else if (target.glob || target.brace) {
      const abs = absPath(target.text, ctx, cwd);
      const m = abs ? expandGlobPath(abs, R._flags) : null;
      state.cwd = m && m.length === 1 ? m[0] : null;
    } else if (target.dynamic && !/^\$\{?HOME\}?/.test(target.text)) state.cwd = null;
    else state.cwd = absPath(target.text, ctx, cwd);
    return results;
  }

  // Secret arguments.
  let checkArgs = !R.namesOnly.includes(name);
  if (name === "git") {
    const g = gitSub(args, R);
    if (g.sub && R.git.namesOnly.includes(g.sub.text)) checkArgs = false;
  }
  if (checkArgs) results.push(...secretArgs(name, args, seg, line, R, ctx, cwd));

  // Writes to protected paths (Claude settings, git config/hooks, installed plugins).
  const inPlace = (SEDS.has(name) || name === "perl") && texts.some((t) => /^-[A-Za-z]*i/.test(t) || t.startsWith("--in-place"));
  if (MUTATORS.has(name) || inPlace) {
    const nonOpt = args.filter((a) => !isOpt(a));
    const dest = COPIERS.has(name) ? (optionValue(args, "t", ["--target-directory"])?.text ?? nonOpt.at(-1)?.text) : null;
    const sources = nonOpt.map((a) => a.text);
    for (const a of args) {
      const t = name === "dd" && a.text.startsWith("of=") ? a.text.slice(3) : a.text;
      if (isOpt(a) && !(name === "dd")) continue;
      // cp/ln/install/rsync only read their sources; mv moves them away.
      if (COPIERS.has(name) && name !== "mv" && t !== dest) continue;
      const removes = ["rm", "rmdir", "unlink", "shred", "chmod", "chown"].includes(name) || (name === "mv" && t !== dest);
      const p = protectedWrite(t, ctx, cwd, { copyDest: t === dest, sources, ancestor: removes });
      if (p) results.push(p);
    }
    if (dest && !args.some((a) => a.text === dest)) {
      const p = protectedWrite(dest, ctx, cwd, { copyDest: true, sources });
      if (p) results.push(p);
    }
  }

  // Other ways to write files: archive extraction, patch, find -delete.
  const extractTo = (() => {
    if (name === "tar" && texts.some((t) => /^(-[A-Za-z]*x|x[A-Za-z]*$|--extract|--get)/.test(t))) return optionValue(args, "C", ["--directory"], true)?.text ?? ".";
    if (name === "unzip") return optionValue(args, "d", [], true)?.text ?? ".";
    if (name === "patch") return optionValue(args, "d", ["--directory"], true)?.text ?? null;
    return null;
  })();
  if (extractTo) {
    const p = protectedWrite(extractTo, ctx, cwd, { ancestorAsk: true });
    if (p) results.push(p);
  }
  if (name === "patch") {
    for (const a of args.filter((x) => !isOpt(x))) {
      const p = protectedWrite(a.text, ctx, cwd);
      if (p) results.push(p);
    }
  }
  if (name === "find" && texts.includes("-delete")) {
    for (const a of args) {
      if (a.text.startsWith("-") || a.text === "!" || a.text === "(") break;
      const p = protectedWrite(a.text, ctx, cwd, { ancestor: true });
      if (p) results.push(p);
    }
  }

  results.push(commandRule(name, args, texts, line, seg, R, ctx, state, depth, un));
  return results;
}

// Token printers: the first word after the command is a leading candidate, the
// rest follow in order; flags may be clustered (-th) or carry a value
// (--show-token=true); argMatch requires an argument such as "-o yaml".
function tokenPrinter(name, args, R) {
  const texts = args.map((a) => a.text);
  const { pos, count } = leadCandidates(args);
  const p = pos.map((a) => a.text);
  const hasFlag = (f) =>
    texts.some((t) => t === f || t.startsWith(`${f}=`) || (/^-[a-z]$/i.test(f) && /^-[A-Za-z]+$/.test(t) && !t.startsWith("--") && t.includes(f[1])));
  for (const tp of R.tokenPrinters) {
    const words = tp.prefix.split(" ");
    if (words[0] !== name) continue;
    let ok = words.length === 1;
    for (let i = 0; i < count && !ok; i++) {
      if (p[i] !== words[1]) continue;
      let k = 2;
      for (let j = i + 1; j < p.length && k < words.length; j++) if (p[j] === words[k]) k++;
      ok = k === words.length;
    }
    if (!ok) continue;
    if (tp.flags && !tp.flags.some(hasFlag)) continue;
    if (tp.argMatch && !texts.some((t) => new RegExp(tp.argMatch, "i").test(t))) continue;
    return tp.prefix;
  }
  return null;
}

function matchesVerb(list, pos, all) {
  for (const v of list) {
    if (v.startsWith("--")) {
      if (all.some((t) => t === v || t.startsWith(`${v}=`))) return v;
      continue;
    }
    const parts = v.split(" ");
    const res = parts.map((p) => globToRe(p));
    for (let i = 0; i + parts.length <= pos.length; i++) {
      if (res.every((re, j) => re.test(pos[i + j]))) return v;
    }
  }
  return null;
}

const RUNNER_VERBS = new Set(["run", "exec", "x", "dlx"]);
const CONTAINER_RUNNERS = new Set(["docker", "podman", "nerdctl", "docker-compose", "podman-compose"]);

// Commands that run another command: as one string (tmux 'git push'), or as
// words at a command position (first positional, after "--", after a runner
// verb such as run/exec, skipping one folder argument). Only bare words count.
function embeddedCommand(name, args, line, R, ctx, state, depth) {
  if (R.dataCommands.includes(name) || R.namesOnly.includes(name) || depth > 6) return null;
  if (R.stringRunners.includes(name)) {
    for (const a of args) {
      if (!a.quoted || !/\s/.test(a.text)) continue;
      const r = worst(analyzeScript(a.text, R, ctx, { ...state }, depth + 1));
      if (r.decision !== "allow") return r;
    }
  }
  const starts = new Set();
  let first = -1;
  for (let k = 0; k < args.length; k++) {
    const t = args[k].text;
    if (t === "--") {
      starts.add(k + 1);
      break;
    }
    if (isOpt(args[k])) continue;
    if (first === -1) {
      first = k;
      starts.add(k);
    }
    if (RUNNER_VERBS.has(t)) {
      starts.add(k + 1);
      const nx = args[k + 1]?.text ?? "";
      if (nx === "." || nx.includes("/")) starts.add(k + 2);
    }
  }
  // docker/podman exec|run [options] CONTAINER CMD..., docker compose exec|run SERVICE CMD...
  if (CONTAINER_RUNNERS.has(name)) {
    const valueFlags = new Set(["-u", "--user", "-w", "--workdir", "-e", "--env", "-v", "--volume", "--name", "-p", "--publish", "--entrypoint", "--network", "--net", "-l", "--label", "--env-file", "--mount", "--platform", "--pull", "-f", "--file", "--project-name", "--profile", "--index", "--cpus", "-m", "--memory", "--hostname", "-h", "--add-host", "--device", "--gpus", "--restart", "--log-driver", "--detach-keys"]);
    let k = 0;
    const pos = [];
    for (; k < args.length; k++) {
      const t = args[k].text;
      if (isOpt(args[k])) {
        if (!t.includes("=") && valueFlags.has(t)) k++;
        continue;
      }
      pos.push(k);
    }
    const verbAt = pos.findIndex((i) => args[i].text === "exec" || args[i].text === "run");
    if (verbAt !== -1) {
      // pos[verbAt+1] is the container/service/image; the command follows.
      for (const i of [pos[verbAt + 2], pos[verbAt + 3]]) if (i !== undefined) starts.add(i);
    }
  }
  const guardedName = (w) =>
    ["git", "gh", "glab", "hub", "claude", "eval", "source"].includes(w) ||
    R.alwaysAsk.includes(w) ||
    R.deploy[w] ||
    R.installs[w] ||
    SHELLS.has(w) ||
    INTERPRETERS.has(w) ||
    AWKS.has(w);
  for (const k of [...starts].sort((a, b) => a - b)) {
    const a = args[k];
    if (!a || a.quoted || a.dynamic || isOpt(a) || a.text.includes("/")) continue;
    if (!guardedName(a.text)) continue;
    const r = worst(analyzeSegment({ words: args.slice(k), redirs: [], heredocs: [], pipeIn: false, pipeOut: false }, R, ctx, { ...state }, depth + 1));
    if (r.decision !== "allow") return { ...r, reason: `${r.reason} (run through ${name})` };
  }
  return null;
}

function commandRule(name, args, texts, line, seg, R, ctx, state, depth, un) {
  const needs = (what) => ask(`"${short(line)}" ${what} needs the owner's approval`);
  const helpOnly = texts.some((t) => t === "--help" || t === "-h");

  if (name.startsWith("docker-credential-") && texts.includes("get")) return deny(`"${short(line)}" prints stored registry credentials`);
  const opt = R.optionalInstalls;
  if (opt?.enabled && opt.commands[name] && !helpOnly) {
    const hit = matchesVerb(opt.commands[name], positionals(args, ["-C", "-chdir"]).map((a) => a.text), texts);
    if (hit) return needs(`(${name} ${hit} downloads dependencies)`);
  }
  const printer = tokenPrinter(name, args, R);
  if (printer) return deny(`"${short(line)}" prints a secret token (${printer})`);

  if (name === "claude") {
    const pos = positionals(args).map((a) => a.text);
    if (pos[0] === "plugin" && !["list", "details", "validate", "help"].includes(pos[1] ?? "")) return needs("(changes plugins)");
    if (pos[0] === "mcp" && !["list", "get", "help"].includes(pos[1] ?? "")) return needs("(changes MCP servers)");
    if (pos[0] === "config" && !["get", "list", "help"].includes(pos[1] ?? "")) return needs("(changes Claude config)");
    const clusterP = texts.some((t) => /^-[A-Za-z]+$/.test(t) && t.includes("p"));
    if (un.claudeEnv || clusterP || texts.some((t) => R.claudeAskFlags.includes(t.split("=")[0]))) return needs("(starts another Claude agent)");
    return ALLOW;
  }

  if (name === "git" || name === "hub") {
    if (un.gitConfigEnv || state.gitConfigEnv) return ask(`"${short(line)}" runs git with config set through environment variables; the guard cannot see what it runs`);
    const g = gitSub(args, R);
    if (g.runsConfig) return ask(`"${short(line)}" sets git config that runs commands (${g.runsConfig})`);
    if (!g.sub) return ALLOW;
    if (g.sub.dynamic || g.sub.glob || g.sub.brace) return ask(`the ${name} subcommand in "${short(line)}" is decided at run time`);
    if (helpOnly) return ALLOW;
    const sub = g.sub.text;
    if (/^credential-/.test(sub) && g.rest.some((a) => a.text === "get")) return deny(`"${short(line)}" prints stored git credentials`);
    const gitDir = optionValue(args, "C");
    if (gitDir && !["status", "log", "diff", "show", "ls-files", "rev-parse", "branch", "describe", "blame", "grep", "cat-file"].includes(sub)) {
      const prot = protectedWrite(gitDir.text, ctx, state.cwd);
      if (prot && prot.decision === "deny") return prot;
    }
    if (name === "hub" && R.hubAsk.includes(sub)) return needs(`(hub ${sub})`);
    if (R.git.ask.includes(sub)) return needs(`(${name} ${sub})`);
    const restTexts = g.rest.map((a) => a.text);
    const cfgPos = restTexts.filter((t) => !t.startsWith("-"));
    const cfgWrite = cfgPos.length >= 2 || restTexts.some((t) => ["--edit", "-e", "--add", "--replace-all"].includes(t));
    if (sub === "config" && cfgWrite && configRuns(cfgPos[0] ?? "", R, cfgPos[1])) {
      return needs("(git config for a key that runs commands)");
    }
    if (restTexts.some((t) => /^--(upload-pack|receive-pack|exec|extcmd|tool-cmd)(=|$)/.test(t))) return needs(`(${name} ${sub} running another command)`);
    const withList = R.git.askWith[sub];
    if (withList && withList.some((f) => restTexts.some((t) => t === f || t.startsWith(`${f}=`)))) return needs(`(${name} ${sub})`);
    return ALLOW;
  }

  if (name === "gh" || name === "glab") {
    if (helpOnly || !texts.length) return ALLOW;
    const cfg = R[name];
    const pos = positionals(args, ["-R", "--repo", "-H", "--hostname", "-g", "--group"]);
    const [noun, verb] = pos;
    if (!noun) return ALLOW;
    if (noun.dynamic || verb?.dynamic) return ask(`the ${name} command in "${short(line)}" is decided at run time`);
    if (noun.text === "api") return apiWrites(args) ? needs(`(${name} api write)`) : ALLOW;
    if (cfg.readNouns.includes(noun.text)) return ALLOW;
    if (verb && cfg.readVerbs.includes(verb.text)) return ALLOW;
    return needs(`(${name} ${noun.text}${verb ? ` ${verb.text}` : ""})`);
  }

  if (name === "rsync" && args.some((a) => !isOpt(a) && (/^[^/\s:]+:/.test(a.text) || a.text.startsWith("rsync://")))) {
    return needs("(rsync to or from a remote host)");
  }

  if (R.alwaysAsk.includes(name)) {
    if (helpOnly || (texts.length === 1 && texts[0] === "--version")) return ALLOW;
    return needs(`(${name})`);
  }

  const deployVerbs = R.deploy[name];
  if (deployVerbs) {
    const pos = positionals(args, ["-n", "--namespace", "--context", "-C", "-f", "--file", "--kube-context", "--project", "--region", "--profile", "--output", "-o"]).map((a) => a.text);
    const hit = matchesVerb(deployVerbs, pos, texts);
    if (hit && !helpOnly) return needs(`(${name} ${hit})`);
    return embeddedCommand(name, args, line, R, ctx, state, depth) ?? ALLOW;
  }

  // Package scripts named deploy*/release*/publish*.
  if (["npm", "pnpm", "yarn", "bun"].includes(name)) {
    let pos = positionals(args, R.installs[name]?.valueFlags ?? []).map((a) => a.text);
    if (name === "yarn" && pos[0] === "workspace") pos = pos.slice(2);
    if (name === "pnpm" && pos[0] === "--filter") pos = pos.slice(2);
    const script = ["run", "run-script"].includes(pos[0]) ? pos[1] : name === "npm" ? null : pos[0];
    if (script && R._scripts.some((re) => re.test(script))) return needs(`(${name} script ${script})`);
  }

  const inst = R.installs[name];
  if (inst) {
    if (helpOnly) return ALLOW;
    const lead = leadCandidates(args, inst.valueFlags);
    let pos = lead.pos.map((a) => a.text);
    let count = lead.count;
    for (const [word, n] of Object.entries(inst.skip ?? {})) {
      if (pos[0] === word) {
        pos = pos.slice(1 + n);
        count = pos.length ? 1 : 0;
      }
    }
    const infoOnly = texts.some((t) => ["--version", "-v", "-V", "--help", "-h"].includes(t));
    if (!pos.length && inst.bare && !infoOnly) return needs(`(${name} install)`);
    // An unlisted option may have taken a value, so every leading candidate counts.
    for (let start = 0; start < count; start++) {
      for (const v of inst.verbs) {
        const [a, b] = v.split(" ");
        if (pos[start] === a && (!b || (b === "*" ? pos.length > start + 1 : pos[start + 1] === b))) return needs(`(${name} ${v.replace(" *", "")})`);
      }
    }
    for (const [verb, flags] of Object.entries(inst.askWith ?? {})) {
      if (pos[0] !== verb) continue;
      if (flags.includes("@") && pos.slice(1).some((t) => /^[^-].*@/.test(t))) return needs(`(${name} ${verb} downloads a module)`);
      if (texts.some((t) => flags.some((f) => f !== "@" && (t === f || t.startsWith(`${f}=`))))) return needs(`(${name} ${verb} with ${flags[0]})`);
    }
    if (!INTERPRETERS.has(name)) return embeddedCommand(name, args, line, R, ctx, state, depth) ?? ALLOW;
  }

  if (INTERPRETERS.has(name)) return interpreterRule(name, args, texts, line, seg, R, ctx, state);
  if (AWKS.has(name)) return awkRule(args, line, R, ctx, state);
  if (SEDS.has(name)) return sedRule(args, line, R, ctx, state);

  if (SHELLS.has(name) || STDIN_RUNNERS.has(name) || name === "source" || name === ".") {
    const isShell = SHELLS.has(name);
    if (isShell) {
      const c = optionValue(args, "c");
      if (c !== null) {
        if (c.dynamic) return ask(`"${short(line)}" runs shell code decided at run time`);
        return worst(analyzeScript(c.text, R, ctx, { ...state }, depth + 1));
      }
      if (args.length && args.every((a) => ["--version", "--help", "-h"].includes(a.text))) return ALLOW;
    }
    const files = args.filter((a) => !isOpt(a));
    const bodies = [...seg.heredocs.map((h) => h.body), ...seg.redirs.filter((r) => r.op === "<<<" && r.target).map((r) => r.target.text)];
    const stdin = STDIN_RUNNERS.has(name) || !files.length || files[0].text === "/dev/stdin" || files[0].text === "-";
    if (stdin && bodies.length && !seg.pipeIn) return worst(bodies.flatMap((b) => analyzeScript(b, R, ctx, { ...state }, depth + 1)));
    if (!isShell && !STDIN_RUNNERS.has(name) && files.length && !files[0].dynamic) {
      const p = absPath(files[0].text, ctx, state.cwd) ?? files[0].text;
      if (R._sourceAllow.some((re) => re.test(p))) return ALLOW;
    }
    return ask(`"${short(line)}" runs a shell script the guard cannot inspect`);
  }

  if (name === "eval") {
    if (args.some((a) => a.dynamic)) return ask(`"${short(line)}" evaluates code decided at run time`);
    return worst(analyzeScript(texts.join(" "), R, ctx, state, depth + 1));
  }

  if (name === "xargs" || name === "parallel") {
    const k = skipOptions(args, "nLPIidEsaj", ["--max-args", "--max-procs", "--delimiter", "--arg-file", "--replace", "--jobs"]);
    const inner = args.slice(k);
    if (!inner.length) return ALLOW;
    return innerCommand(inner, line, R, ctx, state, depth);
  }

  if (name === "find") {
    const out = [];
    for (let k = 0; k < texts.length; k++) {
      if (["-exec", "-execdir", "-ok", "-okdir"].includes(texts[k])) {
        let e = k + 1;
        while (e < texts.length && texts[e] !== ";" && texts[e] !== "+") e++;
        out.push(innerCommand(args.slice(k + 1, e), line, R, ctx, state, depth));
        k = e;
      }
    }
    return worst(out);
  }

  return embeddedCommand(name, args, line, R, ctx, state, depth) ?? ALLOW;
}

function interpreterRule(name, args, texts, line, seg, R, ctx, state) {
  const needs = (what) => ask(`"${short(line)}" ${what} needs the owner's approval`);
  const mIdx = texts.findIndex((t) => t === "-m" || /^-m[A-Za-z_]/.test(t));
  if (mIdx !== -1 && name.startsWith("python")) {
    const mod = texts[mIdx] === "-m" ? texts[mIdx + 1] ?? "" : texts[mIdx].slice(2);
    const after = texts[mIdx] === "-m" ? args.slice(mIdx + 2) : args.slice(mIdx + 1);
    if (/^pip3?$/.test(mod)) {
      const pos = positionals(after, ["-i", "--index-url", "--extra-index-url"]).map((a) => a.text);
      return [pos[0], pos[1]].some((s) => s && R.installs.pip.verbs.includes(s)) ? needs(`(pip install)`) : ALLOW;
    }
    if (mod === "twine") return needs("(twine)");
    return ALLOW;
  }
  // Code given inline (-c, -e, -pe, --eval=..., -r, deno eval) or read from stdin.
  let codeWords = null;
  for (let k = 0; k < args.length; k++) {
    const t = texts[k];
    if (/^--(eval|print|command)(=|$)/.test(t)) {
      codeWords = t.includes("=") ? [{ ...args[k], text: t.slice(t.indexOf("=") + 1) }, ...args.slice(k + 1)] : args.slice(k + 1);
      break;
    }
    if (/^-[A-Za-z]*[cepEr]$/.test(t)) {
      codeWords = args.slice(k + 1);
      break;
    }
    if (name === "deno" && t === "eval") {
      codeWords = args.slice(k + 1);
      break;
    }
    if (!t.startsWith("-")) break;
  }
  const scriptArg = args.find((a) => !isOpt(a));
  const fromStdin = codeWords === null && (!scriptArg || scriptArg.text === "-" || scriptArg.text === "/dev/stdin");
  let code = codeWords ? codeWords.map((w) => w.text).join(" ") : "";
  if (fromStdin) {
    if (seg.pipeIn) return ask(`"${short(line)}" runs code piped into ${name}; the guard cannot inspect it`);
    const bodies = [...seg.heredocs.map((h) => h.body), ...seg.redirs.filter((r) => r.op === "<<<" && r.target).map((r) => r.target.text)];
    code += bodies.join("\n");
    if (!code && seg.redirs.some((r) => r.op === "<" && r.target)) return ask(`"${short(line)}" runs ${name} code from a file redirected into it`);
  }
  if (!code) return ALLOW;
  if ((codeWords ?? []).some((w) => w.dynamic) || code.includes("\u0000")) return ask(`"${short(line)}" runs inline code decided at run time`);
  for (const q of code.matchAll(/['"]([^'"\n]{1,300})['"]/g)) {
    const hit = isSecretWord({ text: q[1], glob: false, brace: false }, R, ctx, state.cwd);
    if (hit) return deny(`"${short(line)}" reads the secret file "${hit}" in inline code`);
  }
  if (INTERP_RISK.test(code)) return ask(`"${short(line)}" runs inline code that may push, call gh/glab or start processes`);
  return ALLOW;
}

function awkRule(args, line, R, ctx, state) {
  const k = skipOptions(args, "vFf", ["--assign", "--field-separator", "--file"]);
  if (args.slice(0, k).some((a) => a.text === "-f" || a.text.startsWith("--file"))) return ALLOW;
  const program = args[k];
  if (!program) return ALLOW;
  if (program.dynamic) return ask(`"${short(line)}" runs awk code decided at run time`);
  const code = program.text.replace(/>{1,2}\s*"\/dev\/(stderr|stdout)"/g, "").replace(/"(?:\\.|[^"\\])*"/g, '""');
  if (/system\s*\(|\|\s*getline|\|&|\bprintf?\b[^;}]*\|\s*(""|\w)|\bprintf?\b[^;}]*>\s*(""|\w)/.test(code)) {
    return ask(`"${short(line)}" runs awk code that can start processes or write files`);
  }
  for (const q of program.text.matchAll(/"([^"\n]{1,300})"/g)) {
    const hit = isSecretWord({ text: q[1], glob: false, brace: false }, R, ctx, state.cwd);
    if (hit) return deny(`"${short(line)}" reads the secret file "${hit}" in awk code`);
  }
  return ALLOW;
}

// sed addresses: line numbers, $, /regex/ (with I/M), each optionally a range.
const SED_ADDR = String.raw`(?:\d+(?:~\d+)?|\$|/(?:\\.|[^/\\\n])*/[IM]*)`;
const SED_PREFIX = String.raw`(?:^|[;\n{}])\s*(?:${SED_ADDR}(?:\s*,\s*${SED_ADDR})?)?\s*!?\s*`;
const SED_E = new RegExp(`${SED_PREFIX}e(?:\\s|;|$)`);
const SED_RW = new RegExp(`${SED_PREFIX}[rRwW]\\s+([^;\\n}]+)`, "g");
const SED_SE = /s(.)(?:\\.|(?!\1)[^\\])*\1(?:\\.|(?!\1)[^\\])*\1[gpiImM0-9]*e/;
const SED_SW = /s(.)(?:\\.|(?!\1)[^\\])*\1(?:\\.|(?!\1)[^\\])*\1[gpiImM0-9e]*w\s*([^;\n}]+)/g;

function sedRule(args, line, R, ctx, state) {
  const scripts = [];
  for (let k = 0; k < args.length; k++) {
    const t = args[k].text;
    if (t === "-e" || t === "--expression") scripts.push(args[++k]);
    else if (/^--expression=/.test(t)) scripts.push({ ...args[k], text: t.slice(13) });
    else if (t === "-f" || t === "--file") k++;
    else if (!t.startsWith("-") && !scripts.length) scripts.push(args[k]);
    else if (!t.startsWith("-")) break;
  }
  for (const s of scripts.filter(Boolean)) {
    if (s.dynamic) return ask(`"${short(line)}" runs a sed script decided at run time`);
    const text = s.text;
    if (SED_E.test(text) || SED_SE.test(text)) {
      return ask(`"${short(line)}" uses sed's e command, which runs shell commands`);
    }
    for (const m of text.matchAll(SED_SW)) {
      const hit = isSecretWord({ text: m[2].trim(), glob: false, brace: false }, R, ctx, state.cwd);
      if (hit) return deny(`"${short(line)}" writes the secret file "${hit}" through sed`);
    }
    for (const m of text.matchAll(SED_RW)) {
      const hit = isSecretWord({ text: m[1].trim(), glob: false, brace: false }, R, ctx, state.cwd);
      if (hit) return deny(`"${short(line)}" reads or writes the secret file "${hit}" through sed`);
    }
  }
  return ALLOW;
}

// A command run by xargs / find -exec: its arguments are completed at run time,
// so a guarded family always asks.
function innerCommand(words, line, R, ctx, state, depth) {
  const name = basename(words[0]?.text ?? "");
  const guarded =
    ["git", "gh", "glab", "hub", "eval", "source", ".", "claude"].includes(name) ||
    R.installs[name] ||
    R.deploy[name] ||
    R.alwaysAsk.includes(name) ||
    SHELLS.has(name) ||
    INTERPRETERS.has(name) ||
    AWKS.has(name) ||
    SEDS.has(name);
  if (guarded) return ask(`"${short(line)}" runs ${name} with arguments decided at run time`);
  const seg = { words, redirs: [], heredocs: [], pipeIn: false, pipeOut: false };
  return worst(analyzeSegment(seg, R, ctx, { ...state }, depth + 1));
}

// ---------------------------------------------------------------- tools

function splitWords(name) {
  return name
    .replace(/([a-z0-9])([A-Z])/g, "$1_$2")
    .toLowerCase()
    .split(/[_\-.]+/)
    .filter(Boolean);
}

const plainWord = (text) => ({ text, glob: false, brace: false });

function mcpVerb(tool, R) {
  const verbs = R.mcpWriteVerbs;
  const words = splitWords(tool);
  const hit = words.find((w) => verbs.includes(w));
  if (hit) return hit;
  // One run-together word such as "createpullrequest": only longer verbs count,
  // at the start or the end.
  if (words.length === 1) return verbs.find((v) => v.length >= 5 && words[0] !== v && (words[0].startsWith(v) || words[0].endsWith(v)));
  return null;
}

export function decide(toolName, toolInput, rules, ctx) {
  const R = rules._names ? rules : compileRules(rules, ctx);
  const input = toolInput && typeof toolInput === "object" ? toolInput : {};
  const cwd = ctx.cwd || null;

  if (SHELL_TOOLS.includes(toolName)) {
    const cmd = input.command;
    if (typeof cmd !== "string") return ask(`${toolName} call has no command to inspect`);
    return worst(analyzeScript(cmd, R, ctx, { cwd }));
  }

  if (toolName === "PowerShell") return ask("PowerShell commands are not inspected by the guard; they need the owner's approval");

  if (PATH_TOOLS.includes(toolName)) {
    const p = input.file_path ?? input.notebook_path;
    if (typeof p !== "string") return ALLOW;
    const hit = isSecretWord(plainWord(p), R, ctx, cwd);
    if (hit) return deny(`"${p}" is a secret file`);
    if (toolName !== "Read") {
      const prot = protectedWrite(p, ctx, cwd);
      if (prot) return prot;
    }
    return ALLOW;
  }

  if (toolName === "Grep") {
    for (const key of ["path", "glob"]) {
      const v = input[key];
      if (typeof v !== "string") continue;
      const hit = key === "glob" ? isSecretWord({ text: v, glob: true, brace: v.includes("{") }, R, ctx, null, "option") : isSecretWord(plainWord(v), R, ctx, cwd);
      if (hit) return deny(`Grep ${key} "${v}" targets secret files`);
    }
    return ALLOW;
  }

  if (R.askTools.includes(toolName)) return ask(`${toolName} is an external action; it needs the owner's approval`);

  if (toolName.startsWith("mcp__")) {
    const tool = toolName.split("__").slice(2).join("_");
    const verb = mcpVerb(tool, R);
    const paths = [];
    for (const key of R.mcpPathKeys) {
      const v = input[key];
      if (typeof v === "string") paths.push(v);
      else if (Array.isArray(v)) paths.push(...v.filter((x) => typeof x === "string").slice(0, 100));
    }
    for (const raw of paths) {
      const v = raw.replace(/^file:\/\//, "");
      const hit = isSecretWord(plainWord(v), R, ctx, cwd);
      if (hit) return deny(`MCP tool ${toolName} targets the secret file "${hit}"`);
      if (verb) {
        const prot = protectedWrite(v, ctx, cwd);
        if (prot && prot.decision === "deny") return prot;
      }
    }
    if (verb) return ask(`MCP tool ${toolName} looks like a write ("${verb}"); it needs the owner's approval`);
    return ALLOW;
  }

  return ALLOW;
}

// Every tool name the guard handles; hooks.json must match all of them.
export const HANDLED_TOOLS = [...SHELL_TOOLS, ...PATH_TOOLS, ...OTHER_TOOLS];
