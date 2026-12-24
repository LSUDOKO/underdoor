/**
 * Does each task in a process of its own, because in Node a process gets one Nym tunnel. So every task has a new Nym
 * identity and a randomly picked exit, and no two tasks can be linked by them.
 *
 * The parent never opens a connection. It passes codes and text in a message, because a command line is visible to
 * every program on the computer. What Nym prints goes to stderr.
 */
import { fork } from "node:child_process";
import { fileURLToPath } from "node:url";
import type { Trace } from "../core/route.ts";
import type { Task } from "./tasks.ts";

export type FromTask = { trace: Trace } | { result: unknown } | { error: string };

export function throughNym(
  task: Task,
  { signal, onTrace }: { signal?: AbortSignal; onTrace?: (trace: Trace) => void } = {},
): Promise<unknown> {
  return new Promise((resolve, reject) => {
    const child = fork(fileURLToPath(new URL("./run.ts", import.meta.url)), {
      stdio: ["ignore", 2, 2, "ipc"],
      execArgv: ["--experimental-strip-types", "--no-warnings"],
      ...(signal && { signal }),
    });
    child.on("message", (message: FromTask) => {
      if ("trace" in message) return onTrace?.(message.trace);
      if ("error" in message) reject(new Error(message.error));
      else resolve(message.result);
      child.kill();
    });
    child.on("error", reject);
    child.on("exit", () => reject(new Error("Nym stopped before the task was done.")));
    child.send(task);
  });
}
