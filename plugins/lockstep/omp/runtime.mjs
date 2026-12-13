// omp guard runtime: registers session_start/tool_call on a pi-like object.
// Kept as .mjs so node tests can drive it with a fake pi (#57 item 3).
import { loadGuardRules } from "../guard/config.mjs";
import { decideEvent, guardContext, guardEnv, ownerApproved } from "./mapping.mjs";

export function createGuard({ pi, rules, baseEnv, homeFallback, platformName, confirmTimeoutMs = 60_000, log = () => {} }) {
  let launchDir;
  // The launch folder drives per-project switches; the live cwd drives checks.
  pi.on("session_start", (_event, ctx) => {
    if (ctx && typeof ctx.cwd === "string" && ctx.cwd) launchDir = ctx.cwd;
  });

  pi.on("tool_call", async (event, ctx) => {
    try {
      const cwd = ctx && typeof ctx.cwd === "string" && ctx.cwd ? ctx.cwd : process.cwd();
      const env = guardEnv(baseEnv, launchDir, cwd);
      const currentRules = loadGuardRules(rules, { env });
      const result = decideEvent(currentRules, event, guardContext(env, cwd, homeFallback, platformName));
      const decision = result && typeof result.decision === "string" ? result.decision : "ask";
      const reason =
        result && typeof result.reason === "string" && result.reason
          ? result.reason
          : decision === "allow"
            ? ""
            : "guard could not decide";
      log(event, decision, reason, ctx?.agent);

      if (decision === "allow") return undefined;
      if (decision === "deny" || !ctx || ctx.hasUI !== true) return { block: true, reason: `Lockstep: ${reason}` };

      let timedOut = false;
      const confirmed = ctx.ui?.confirm
        ? await ctx.ui.confirm("Lockstep", reason, {
            timeout: confirmTimeoutMs,
            onTimeout: () => {
              timedOut = true;
            },
          })
        : false;
      if (!ownerApproved(true, confirmed, timedOut)) return { block: true, reason: `Lockstep: ${reason}` };
      return undefined;
    } catch (err) {
      log(event, "deny", `guard error: ${err instanceof Error ? err.message : String(err)}`, ctx?.agent);
      return { block: true, reason: "Lockstep: guard failed to evaluate this call" };
    }
  });
}
