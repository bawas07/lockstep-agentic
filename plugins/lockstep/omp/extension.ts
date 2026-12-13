// Lockstep guard for oh-my-pi (#55). Registers the shared decide() core.
import { appendFileSync, readFileSync } from "node:fs";
import { homedir } from "node:os";
import { createGuard } from "./runtime.mjs";

const RULES = JSON.parse(readFileSync(new URL("../guard/rules.json", import.meta.url), "utf8"));

function logDecision(event, decision, reason, agent) {
  const target = process.env.LOCKSTEP_OMP_LOG;
  if (!target) return;
  try {
    appendFileSync(target, `${JSON.stringify({ at: new Date().toISOString(), tool: event?.toolName, decision, reason, agent })}\n`);
  } catch {}
}

type Pi = { on(event: string, handler: (event: unknown, ctx: unknown) => unknown): void };

export default function (pi: Pi): void {
  logDecision({ toolName: "extension_init" }, "allow", "loaded", null);
  createGuard({
    pi,
    rules: RULES,
    baseEnv: process.env,
    homeFallback: homedir(),
    platformName: process.platform,
    log: logDecision,
  });
}
