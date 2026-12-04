// Checks the frontmatter of every skill (plugins/lockstep/skills/*/SKILL.md)
// and agent (plugins/lockstep/agents/*.md). `claude plugin validate --strict`
// does not catch malformed frontmatter such as `name: [bad`, so this test does.
//
// Supported frontmatter subset (anything else is rejected with a reason):
// - The file starts with a `---` line and the frontmatter ends at the next `---` line.
// - One `key: value` per line, keys at column 0. Blank lines and `#` comment lines are ignored.
// - Values are plain text (may contain colons and commas, and may wrap onto indented
//   continuation lines, which are joined with spaces), "double" or 'single' quoted text
//   (a trailing `# comment` is allowed), inline lists `[a, b]`, multi-line text started
//   with `>` or `|` followed by indented lines, or a block list: `key:` followed by
//   `- item` lines (indented or at column 0).
// - Rejected, each with a reason: inline maps `{...}`, nested lists, tabs used for
//   indentation, duplicate keys, unclosed quotes or brackets, text after a closing quote
//   or `]` (e.g. `argument-hint: [issue] optional`; quote it instead), and plain values
//   starting with a YAML special character (`- `, `*`, `&`, `!`, `%`, `@`, backtick).
//
// Required fields:
// - Skills: name (lowercase letters, digits, single hyphens, max 64, equal to the folder name)
//   and description (non-empty text, max 1024).
// - Agents: name (same rules, equal to the file name without .md), description, tools.

import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = fileURLToPath(new URL("..", import.meta.url));
const PLUGIN = join(ROOT, "plugins", "lockstep");
const NAME_RE = /^[a-z0-9]+(-[a-z0-9]+)*$/;

// Lists a folder, ignoring hidden files such as .DS_Store.
const list = (dir) => readdirSync(dir).filter((e) => !e.startsWith("."));

function unquote(v) {
  if (v.length >= 2 && ((v[0] === '"' && v.at(-1) === '"') || (v[0] === "'" && v.at(-1) === "'"))) {
    return v.slice(1, -1);
  }
  return v;
}

// Parses one single-line value. Returns a string, or an array for an inline [a, b] list.
function parseScalar(raw, where) {
  if (raw.startsWith("{")) throw new Error(`${where}: inline maps are not supported`);
  if (raw.startsWith("[")) {
    if (!raw.endsWith("]")) throw new Error(`${where}: unclosed [ (or text after the closing ])`);
    const inner = raw.slice(1, -1).trim();
    return inner === "" ? [] : inner.split(",").map((s) => parseScalar(s.trim(), where));
  }
  if (raw.startsWith('"') || raw.startsWith("'")) {
    const close = raw.indexOf(raw[0], 1);
    if (close === -1) throw new Error(`${where}: unclosed quote`);
    const rest = raw.slice(close + 1);
    if (rest !== "" && !/^\s+#/.test(rest)) throw new Error(`${where}: text after the closing quote`);
    return raw.slice(1, close);
  }
  if (/^(- |-$|[*&!%@`])/.test(raw)) {
    throw new Error(`${where}: value starts with a YAML special character; wrap it in quotes`);
  }
  return raw.replace(/\s+#.*$/, "");
}

export function parseFrontmatter(text) {
  const lines = text.replace(/\r\n/g, "\n").split("\n");
  if (lines[0] !== "---") throw new Error("frontmatter must start on line 1 with ---");
  const end = lines.indexOf("---", 1);
  if (end === -1) throw new Error("frontmatter has no closing --- line");
  const data = {};
  let i = 1;
  while (i < end) {
    const line = lines[i];
    const n = i + 1;
    if (line.trim() === "" || line.startsWith("#")) {
      i++;
      continue;
    }
    if (/^\s/.test(line) || line.startsWith("- ")) {
      throw new Error(`line ${n}: indented or "- " line without a key above it`);
    }
    const m = line.match(/^([A-Za-z][A-Za-z0-9_-]*):(?:[ ]+(.*))?$/);
    if (!m) throw new Error(`line ${n}: not a "key: value" line: ${JSON.stringify(line)}`);
    const key = m[1];
    const where = `line ${n} ("${key}")`;
    if (Object.hasOwn(data, key)) throw new Error(`line ${n}: duplicate key "${key}"`);
    const raw = (m[2] ?? "").trim();
    i++;
    // Collect the lines that belong to this key: blank or indented lines, and,
    // when the key has no value, "- item" lines at column 0.
    const block = [];
    while (i < end) {
      const l = lines[i];
      const belongs = l === "" || /^\s/.test(l) || (raw === "" && /^- /.test(l));
      if (!belongs) break;
      if (l.startsWith("\t")) throw new Error(`line ${i + 1}: tabs are not allowed for indentation`);
      block.push(l);
      i++;
    }
    while (block.length && block.at(-1).trim() === "") block.pop();
    const content = block.filter((l) => l.trim() !== "");

    if (/^[>|][+-]?$/.test(raw)) {
      if (!content.length) throw new Error(`${where}: starts a multi-line value but has no indented lines`);
      const parts = block.map((l) => l.trim());
      data[key] = raw[0] === ">" ? parts.filter(Boolean).join(" ") : parts.join("\n");
      continue;
    }
    if (raw === "") {
      if (!content.length) {
        data[key] = "";
        continue;
      }
      if (!content.every((l) => /^\s*- /.test(l))) {
        throw new Error(`${where}: lines under an empty key must all be "- item" list entries`);
      }
      data[key] = content.map((l) => {
        const v = parseScalar(l.replace(/^\s*- /, "").trim(), where);
        if (Array.isArray(v)) throw new Error(`${where}: nested lists are not supported`);
        return v;
      });
      continue;
    }
    const value = parseScalar(raw, where);
    if (content.length) {
      // A plain value wrapped onto indented continuation lines: join with spaces.
      if (typeof value !== "string" || /^["']/.test(raw)) {
        throw new Error(`${where}: only plain text can continue on indented lines; use > or | instead`);
      }
      if (content.some((l) => /^\s*- /.test(l))) {
        throw new Error(`${where}: has a value and "- item" lines; use one or the other`);
      }
      data[key] = [value, ...content.map((l) => l.trim())].join(" ");
      continue;
    }
    data[key] = value;
  }
  return data;
}

export function splitTools(value) {
  if (Array.isArray(value)) return value.map((s) => s.trim()).filter(Boolean);
  const out = [];
  let depth = 0;
  let cur = "";
  for (const ch of String(value)) {
    if (ch === "(") depth++;
    if (ch === ")") depth = Math.max(0, depth - 1);
    if (ch === "," && depth === 0) {
      out.push(cur.trim());
      cur = "";
    } else cur += ch;
  }
  out.push(cur.trim());
  return out.filter(Boolean);
}

function checkName(data, expected, problems) {
  const name = data.name;
  if (typeof name !== "string" || name === "") return problems.push("name is required and must be text");
  if (!NAME_RE.test(name) || name.length > 64) {
    problems.push(`name "${name}" must be lowercase letters, digits and single hyphens, max 64 characters`);
  }
  if (name !== expected) problems.push(`name "${name}" must equal "${expected}"`);
}

function checkDescription(data, problems) {
  const d = data.description;
  if (typeof d !== "string" || d.trim() === "") return problems.push("description is required and must be non-empty text");
  if (d.length > 1024) problems.push(`description is ${d.length} characters; max is 1024`);
}

export function checkSkill(data, folder) {
  const problems = [];
  checkName(data, folder, problems);
  checkDescription(data, problems);
  if ("allowed-tools" in data && splitTools(data["allowed-tools"]).length === 0) {
    problems.push("allowed-tools is present but empty");
  }
  return problems;
}

export function checkAgent(data, base) {
  const problems = [];
  checkName(data, base, problems);
  checkDescription(data, problems);
  if (!("tools" in data) || splitTools(data.tools).length === 0) problems.push("tools is required and must list at least one tool");
  return problems;
}

function checkFile(path, checker, expected) {
  let data;
  try {
    data = parseFrontmatter(readFileSync(path, "utf8"));
  } catch (err) {
    return [err.message];
  }
  return checker(data, expected);
}

// ---- Checks on the real plugin ----

test("skills folder: every entry is a folder with SKILL.md, and lockstep exists", () => {
  const dir = join(PLUGIN, "skills");
  const entries = list(dir);
  const problems = [];
  for (const e of entries) {
    const p = join(dir, e);
    if (!statSync(p).isDirectory()) problems.push(`skills/${e} is not a folder`);
    else if (!readdirSync(p).includes("SKILL.md")) problems.push(`skills/${e}/ has no SKILL.md (exact case)`);
  }
  if (!entries.includes("lockstep")) problems.push("skills/lockstep/ is missing");
  assert.deepEqual(problems, []);
});

test("every skill has valid frontmatter", () => {
  const dir = join(PLUGIN, "skills");
  const skills = list(dir).filter((e) => existsSync(join(dir, e, "SKILL.md")));
  assert.ok(skills.length >= 1, "no skills found; the test is looking in the wrong place");
  const problems = skills.flatMap((s) =>
    checkFile(join(dir, s, "SKILL.md"), checkSkill, s).map((p) => `skills/${s}/SKILL.md: ${p}`),
  );
  assert.deepEqual(problems, []);
});

test("every agent has valid frontmatter (when agents/ exists)", (t) => {
  const dir = join(PLUGIN, "agents");
  if (!existsSync(dir)) return t.skip("no agents/ folder yet");
  const entries = list(dir);
  const problems = [];
  for (const e of entries) {
    if (!e.endsWith(".md") || !statSync(join(dir, e)).isFile()) {
      problems.push(`agents/${e} is not a .md file`);
      continue;
    }
    problems.push(...checkFile(join(dir, e), checkAgent, e.slice(0, -3)).map((p) => `agents/${e}: ${p}`));
  }
  assert.deepEqual(problems, []);
});

// ---- Regression cases for the parser and checks ----

const fm = (body) => `---\n${body}\n---\n\n# Body\n`;
const skill = (body, folder = "demo") => {
  try {
    return checkSkill(parseFrontmatter(body), folder);
  } catch (err) {
    return [err.message];
  }
};
const agent = (body, base = "demo") => {
  try {
    return checkAgent(parseFrontmatter(body), base);
  } catch (err) {
    return [err.message];
  }
};

const MUST_FAIL = [
  ["name: [bad", skill(fm("name: [bad\ndescription: x")), /unclosed \[/],
  ["unclosed quote", skill(fm('name: demo\ndescription: "x')), /unclosed quote/],
  ["duplicate key", skill(fm("name: demo\ndescription: a\ndescription: b")), /duplicate key/],
  ["missing description", skill(fm("name: demo")), /description is required/],
  ["empty description", skill(fm("name: demo\ndescription:")), /description is required/],
  ["missing name", skill(fm("description: x")), /name is required/],
  ["name with capitals and underscore", skill(fm("name: Lock_Step\ndescription: x"), "Lock_Step"), /lowercase/],
  ["name differs from folder", skill(fm("name: other\ndescription: x")), /must equal "demo"/],
  ["description is a list", skill(fm("name: demo\ndescription: [a, b]")), /must be non-empty text/],
  ["description starting with [ but not a list", skill(fm("name: demo\ndescription: [Draft] use when")), /unclosed \[/],
  ["no closing ---", skill("---\nname: demo\ndescription: x\n"), /no closing/],
  ["frontmatter not on line 1", skill("\n---\nname: demo\ndescription: x\n---\n"), /line 1/],
  ["tab indentation", skill(fm("name: demo\ndescription: >\n\tx")), /tabs/],
  ["inline map", skill(fm("name: demo\ndescription: {a: b}")), /inline maps/],
  ["agent without tools", agent(fm("name: demo\ndescription: x")), /tools is required/],
  ["text after closing ] (quote it instead)", skill(fm("name: demo\ndescription: x\nargument-hint: [issue] optional")), /unclosed \[/],
  ["value starting with '- '", skill(fm("name: demo\ndescription: - x")), /special character/],
  ["text after closing quote", skill(fm('name: demo\ndescription: "a" b "c"')), /text after the closing quote/],
  ["block item with unclosed quote", skill(fm('name: demo\ndescription: x\nallowed-tools:\n  - "Read')), /unclosed quote/],
  ["block item that is a map", skill(fm("name: demo\ndescription: x\nallowed-tools:\n  - {a: b}")), /inline maps/],
];

for (const [label, problems, re] of MUST_FAIL) {
  test(`parser rejects: ${label}`, () => {
    assert.ok(problems.some((p) => re.test(p)), `expected a problem matching ${re}, got ${JSON.stringify(problems)}`);
  });
}

const MUST_PASS = [
  ["quoted name", skill(fm('name: "demo"\ndescription: x'))],
  ["colon in description", skill(fm("name: demo\ndescription: Use when: the user asks, or not"))],
  ["comma-separated allowed-tools with parentheses", skill(fm("name: demo\ndescription: x\nallowed-tools: Read, Bash(git status:*)"))],
  ["folded multi-line description", skill(fm("name: demo\ndescription: >\n  first line\n  second line"))],
  ["block list allowed-tools", skill(fm("name: demo\ndescription: x\nallowed-tools:\n  - Read\n  - Grep"))],
  ["inline list argument-hint", skill(fm("name: demo\ndescription: x\nargument-hint: [issue-number]"))],
  ["CRLF line endings", skill(fm("name: demo\ndescription: x").replace(/\n/g, "\r\n"))],
  ["agent with tools", agent(fm("name: demo\ndescription: x\ntools: Read, Grep, Bash"))],
  ["description wrapped onto an indented line", skill(fm("name: demo\ndescription: Use when the user\n  asks for x"))],
  ["block list at column 0", agent(fm("name: demo\ndescription: x\ntools:\n- Read\n- Grep"))],
  ["quoted value with trailing comment", skill(fm('name: demo\ndescription: "x" # c'))],
];

for (const [label, problems] of MUST_PASS) {
  test(`parser accepts: ${label}`, () => {
    assert.deepEqual(problems, []);
  });
}

test("wrapped plain description is joined with spaces", () => {
  assert.equal(parseFrontmatter(fm("name: demo\ndescription: Use when the user\n  asks for x")).description, "Use when the user asks for x");
});

test("splitTools keeps parentheses together", () => {
  assert.deepEqual(splitTools("Read, Bash(git add:*, git status:*), Grep"), [
    "Read",
    "Bash(git add:*, git status:*)",
    "Grep",
  ]);
});
