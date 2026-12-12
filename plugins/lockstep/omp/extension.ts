// Lockstep guard for oh-my-pi (#55). Maps omp tool calls into the shared decide() core.
import { appendFileSync, readFileSync } from "node:fs";
import { homedir } from "node:os";
import { loadGuardRules } from "../guard/config.mjs";
import { decideEvent, guardContext, guardEnv, ownerApproved } from "./mapping.mjs";

const RULES = JSON.parse(readFileSync(new URL("../guard/rules.json", import.meta.url), "utf8"));

function logDecision(env: NodeJS.ProcessEnv, event: ToolEvent, decision: string, reason: string, agent: unknown): void {
  const target = env.LOCKSTEP_OMP_LOG;
  if (!target) return;
  try {
    appendFileSync(target, `${JSON.stringify({ at: new Date().toISOString(), tool: event?.toolName, decision, reason, agent })}\n`);
  } catch {}
}

type ToolEvent = { toolName?: unknown; input?: unknown };
type ConfirmOptions = { timeout?: number; onTimeout?: () => void };
type Ui = { confirm?: (title: string, message: string, options?: ConfirmOptions) => Promise<boolean> };
type Ctx = { cwd?: unknown; hasUI?: unknown; agent?: unknown; ui?: Ui };
type Pi = {
  on(event: "tool_call", handler: (event: ToolEvent, ctx: Ctx) => Promise<unknown>): void;
  on(event: "session_start", handler: (event: unknown, ctx: Ctx) => void): void;
};

export default function (pi: Pi): void {
  logDecision(process.env, { toolName: "extension_init" }, "allow", "loaded", null);
  // The launch folder drives per-project switches; the live cwd drives path checks.
  let launchDir: string | undefined;
  pi.on("session_start", (_event, ctx) => {
    if (typeof ctx.cwd === "string" && ctx.cwd) launchDir = ctx.cwd;
  });
  pi.on("tool_call", async (event, ctx) => {
    try {
      const cwd = typeof ctx.cwd === "string" && ctx.cwd ? ctx.cwd : process.cwd();
      const env = guardEnv(process.env, launchDir, cwd);
      const rules = loadGuardRules(RULES, { env });
      const result = decideEvent(rules, event, guardContext(env, cwd, homedir(), process.platform));
      const decision = typeof result?.decision === "string" ? result.decision : "ask";
      const reason =
        typeof result?.reason === "string" && result.reason
          ? result.reason
          : decision === "allow"
            ? ""
            : "guard could not decide";
      logDecision(env, event, decision, reason, ctx.agent);

      if (decision === "allow") return undefined;
      if (decision === "deny" || ctx.hasUI !== true) return { block: true, reason: `Lockstep: ${reason}` };

      let timedOut = false;
      const confirmed = ctx.ui?.confirm
        ? await ctx.ui.confirm("Lockstep", reason, {
            timeout: 60_000,
            onTimeout: () => {
              timedOut = true;
            },
          })
        : false;
      if (!ownerApproved(true, confirmed, timedOut)) return { block: true, reason: `Lockstep: ${reason}` };
      return undefined;
    } catch (err) {
      logDecision(process.env, event, "deny", `guard error: ${err instanceof Error ? err.message : String(err)}`, ctx?.agent);
      return { block: true, reason: "Lockstep: guard failed to evaluate this call" };
    }
  });
}
