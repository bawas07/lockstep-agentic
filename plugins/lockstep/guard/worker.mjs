// Runs decide() off the main thread so the watchdog in hook.mjs can always fire.
import { parentPort, workerData } from "node:worker_threads";
import { decide } from "./core.mjs";

const { toolName, toolInput, rules, ctx } = workerData;
parentPort.postMessage(decide(toolName, toolInput, rules, ctx));
