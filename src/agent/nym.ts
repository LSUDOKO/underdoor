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

export type FromTask = { connected: true } | { trace: Trace } | { result: unknown } | { error: string };

const TRIES = 3;
const CONNECT_MS = 75_000;
/** Every request has its own limit. This one is for whatever nobody thought of. */
const TASK_MS = 10 * 60_000;

type Options = {
  signal?: AbortSignal;
  onTrace?: (trace: Trace) => void;
  /** Called with each new try, before anything was sent. */
  onConnecting?: (tryNumber: number) => void;
  /** Only tests change these. */
  program?: URL;
  connectMs?: number;
};

export async function throughNym(task: Task, options: Options = {}): Promise<unknown> {
  for (let i = 1; i <= TRIES; i++) {
    options.onConnecting?.(i);
    const done = await once(task, options);
    if (done !== NOT_CONNECTED) return done;
  }
  throw new Error(`Nym could not be reached in ${TRIES} tries. Nothing was sent.`);
}

const NOT_CONNECTED = Symbol("not connected");

/** A process that does not connect in time has sent nothing, so another one can safely start over. */
function once(task: Task, options: Options): Promise<unknown> {
  const { signal, onTrace, connectMs = CONNECT_MS } = options;
  const { program = new URL("./run.ts", import.meta.url) } = options;
  let connected = false;
  let timer: NodeJS.Timeout | undefined;
  const child = fork(fileURLToPath(program), {
    stdio: ["ignore", 2, 2, "ipc"],
    execArgv: ["--experimental-strip-types", "--no-warnings"],
    ...(signal && { signal }),
  });
  return new Promise<unknown>((resolve, reject) => {
    timer = setTimeout(() => resolve(NOT_CONNECTED), connectMs);
    child.on("message", (message: FromTask) => {
      if ("connected" in message) {
        connected = true;
        clearTimeout(timer);
        timer = setTimeout(() => reject(new Error("The task took too long and was stopped.")), TASK_MS);
      } else if ("trace" in message) onTrace?.(message.trace);
      else if ("error" in message) reject(new Error(message.error));
      else resolve(message.result);
    });
    child.on("error", reject);
    child.on("exit", () => {
      if (connected) reject(new Error("Nym stopped before the task was done."));
      else resolve(NOT_CONNECTED);
    });
    child.send(task, () => {});
  }).finally(() => {
    clearTimeout(timer);
    child.kill("SIGKILL");
  });
}
