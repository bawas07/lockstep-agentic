// SessionStart hook: in a project initialised with Lockstep (a .lockstep/
// folder in the folder Claude Code was started in), tell the agent to load and
// follow the lockstep skill. Runs on startup, resume, clear, compact and fork.
//
// Only the folder Claude Code was started in counts (owner decision, #19): no
// walking up into parent folders. That folder is CLAUDE_PROJECT_DIR, which
// stays the same when the agent runs `cd` (so /clear and compaction after a
// `cd` still load Lockstep); the input's cwd is only a fallback. A user can
// name the project root with LOCKSTEP_ROOT (absolute, or relative to the
// project folder); it applies only when the project folder is inside it.
//
// SessionStart cannot block a session. On bad input the hook reports on
// stderr and exits 1; the session still starts.
import { readFileSync, realpathSync, statSync } from "node:fs";
import { isAbsolute, join, relative, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";

const isDir = (p) => {
  try {
    return statSync(p).isDirectory();
  } catch {
    return false;
  }
};

const real = (p) => {
  try {
    return realpathSync(p);
  } catch {
    return p;
  }
};

// Returns the folder that holds .lockstep/, or null. `base` is the project
// folder (the folder Claude Code was started in).
export function findLockstepRoot(base, env = {}) {
  if (isDir(join(base, ".lockstep"))) return base;
  const named = env.LOCKSTEP_ROOT;
  if (named) {
    const root = resolve(base, named);
    const rel = relative(real(root), real(base));
    const inside = rel === "" || (rel !== ".." && !rel.startsWith(`..${sep}`) && !isAbsolute(rel));
    if (inside && isDir(join(root, ".lockstep"))) return root;
  }
  return null;
}

// The project folder: CLAUDE_PROJECT_DIR, else the input's cwd, else the process folder.
export function projectFolder(input, env = {}) {
  if (env.CLAUDE_PROJECT_DIR) return env.CLAUDE_PROJECT_DIR;
  if (typeof input?.cwd === "string" && input.cwd) return input.cwd;
  return process.cwd();
}

// Returns the additionalContext text for this session, or null.
export function activationContext(input, env = {}) {
  const root = findLockstepRoot(projectFolder(input, env), env);
  if (!root) return null;
  const lines = [
    `This project uses Lockstep Agentic (.lockstep/ at ${root}).`,
    "Before acting on any request in this session, questions included, load the `lockstep` skill with the Skill tool and follow it.",
    "If .lockstep/STATUS.md exists, load the `lockstep-resume` skill and reconcile the saved state with the repository before acting.",
    "When a decision is made, load the `lockstep-capture` skill before writing it down.",
    "In short: nothing is built before the owner approves the plan; pushes, MR/PRs, merges, tracker writes, deploys and publishing each need explicit approval (commits do not); end every reply with one proposed next action.",
  ];
  if (["resume", "compact", "fork", "clear"].includes(input?.source)) {
    lines.push("This session was resumed, compacted, cleared or forked: load the `lockstep-resume` skill now and follow it (reconcile .lockstep/STATUS.md with the repository and report where things stand) before continuing.");
  }
  return lines.join(" ");
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  let input;
  try {
    input = JSON.parse(readFileSync(0, "utf8"));
  } catch (err) {
    process.stderr.write(`Lockstep session-start hook: could not read hook input (${err.message}); Lockstep was not loaded.\n`);
    process.exit(1);
  }
  const text = activationContext(input, process.env);
  if (text) {
    process.stdout.write(`${JSON.stringify({ hookSpecificOutput: { hookEventName: "SessionStart", additionalContext: text } })}\n`);
  }
}
