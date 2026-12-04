// PreToolUse hook entry point. See hook-lib.mjs for the output contract.
import { writeSync } from "node:fs";
import { WATCHDOG_MS, render, runGuard } from "./hook-lib.mjs";

const MAX_INPUT = 64 * 1024 * 1024;
let emitted = false;

function emit(result) {
  if (emitted) return;
  emitted = true;
  const out = render(result);
  try {
    if (out.stdout) writeSync(1, out.stdout);
    if (out.stderr) writeSync(2, out.stderr);
    process.exitCode = out.code;
  } catch {
    // Could not deliver an ask (or deny) answer: block instead of allowing.
    process.exitCode = 2;
  }
}

function fail(reason) {
  emit({ kind: "deny", reason });
  process.exit();
}

// Armed before reading stdin; slightly longer than the inner watchdog.
const watchdog = setTimeout(() => fail("timed out (hook watchdog)"), WATCHDOG_MS + 500);
process.on("uncaughtException", (err) => fail(`guard crashed: ${err.message}`));
process.on("unhandledRejection", (err) => fail(`guard crashed: ${err?.message ?? err}`));

const chunks = [];
let size = 0;
process.stdin.on("data", (chunk) => {
  size += chunk.length;
  if (size > MAX_INPUT) fail("hook input is too large");
  chunks.push(chunk);
});
process.stdin.on("error", (err) => fail(`could not read hook input: ${err.message}`));
process.stdin.on("end", async () => {
  const result = await runGuard(Buffer.concat(chunks).toString("utf8"));
  clearTimeout(watchdog);
  emit(result);
  process.exit();
});
