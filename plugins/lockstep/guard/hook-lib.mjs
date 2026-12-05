// Turns raw PreToolUse stdin into { kind: "allow" | "ask" | "deny", reason }.
// Every failure path resolves to deny. decide() runs in a worker thread so a
// stuck decision cannot block the watchdog.
import { readFileSync } from "node:fs";
import { homedir } from "node:os";
import { Worker } from "node:worker_threads";
import { loadGuardRules } from "./config.mjs";

// Includes reading rules and starting the worker; Claude Code's own timeout is 30 s.
export const WATCHDOG_MS = 10000;
export const RULES_URL = new URL("./rules.json", import.meta.url);
export const WORKER_URL = new URL("./worker.mjs", import.meta.url);

// Only the fields the guard reads; large payloads such as Write content stay behind.
export function pickInput(toolInput) {
  const out = {};
  if (toolInput && typeof toolInput === "object") {
    for (const k of ["command", "file_path", "notebook_path", "path", "glob", "filename", "file", "uri", "filePath", "filepath", "source", "destination", "target"]) {
      if (typeof toolInput[k] === "string") out[k] = toolInput[k];
    }
    if (Array.isArray(toolInput.paths)) out.paths = toolInput.paths.filter((x) => typeof x === "string").slice(0, 100);
  }
  return out;
}

export function runGuard(
  raw,
  {
    rulesUrl = RULES_URL,
    workerUrl = WORKER_URL,
    watchdogMs = WATCHDOG_MS,
    env = process.env,
    warn = (message) => process.stderr.write(`${message}\n`),
  } = {}
) {
  return new Promise((resolveResult) => {
    let settled = false;
    let worker = null;
    const done = (r) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      resolveResult(r);
      if (worker) worker.terminate().catch(() => {});
    };
    const timer = setTimeout(() => done({ kind: "deny", reason: "timed out while deciding (watchdog)" }), watchdogMs);
    try {
      const input = JSON.parse(raw);
      if (!input || typeof input !== "object" || typeof input.tool_name !== "string") {
        throw new Error("hook input has no tool_name");
      }
      const rules = loadGuardRules(JSON.parse(readFileSync(rulesUrl, "utf8")), { env, warn });
      worker = new Worker(workerUrl, {
        workerData: {
          toolName: input.tool_name,
          toolInput: pickInput(input.tool_input),
          rules,
          ctx: {
            cwd: typeof input.cwd === "string" ? input.cwd : process.cwd(),
            home: env.HOME || homedir(),
            xdgConfigHome: env.XDG_CONFIG_HOME || "",
            pluginRoot: env.CLAUDE_PLUGIN_ROOT || "",
            platform: process.platform,
          },
        },
      });
      worker.once("message", (r) => {
        const kind = r && r.decision;
        if (!["allow", "ask", "deny"].includes(kind)) return done({ kind: "deny", reason: "guard returned an invalid decision" });
        done({ kind, reason: String(r.reason || "") });
      });
      worker.once("error", (err) => done({ kind: "deny", reason: `guard error: ${err.message}` }));
      worker.once("exit", (code) => done({ kind: "deny", reason: `guard stopped (exit ${code}) without a decision` }));
    } catch (err) {
      done({ kind: "deny", reason: `guard error: ${err.message}` });
    }
  });
}

// Output contract (verified on Claude Code 2.1.319):
// - deny: reason on stderr, exit 2 (blocks even if stdout is lost)
// - ask: one JSON object on stdout, exit 0
// - allow: no output, exit 0 (a hook "allow" would skip the user's own prompts)
export function render(result) {
  if (result.kind === "ask") {
    return {
      stdout: `${JSON.stringify({
        hookSpecificOutput: {
          hookEventName: "PreToolUse",
          permissionDecision: "ask",
          permissionDecisionReason: `Lockstep: ${result.reason}`,
        },
      })}\n`,
      stderr: "",
      code: 0,
    };
  }
  if (result.kind === "allow") return { stdout: "", stderr: "", code: 0 };
  return { stdout: "", stderr: `Lockstep guard blocked this: ${result.reason}\n`, code: 2 };
}
