/**
 * Does each task in a process of its own, because in Node a process gets one Nym tunnel. So every task has a new Nym
 * identity and a randomly picked exit, and no two tasks can be linked by them.
 *
 * The parent never opens a connection. It passes codes and text in a message, because a command line is visible to
 * every program on the computer. What Nym prints goes to stderr.
 */
import { fork } from "node:child_process";
import { fileURLToPath } from "node:url";
import type { Flow, Trace } from "../core/route.ts";
import type { Task } from "./tasks.ts";

export type FromTask = { connected: true } | { trace: Trace } | { result: unknown } | { error: string };

const TRIES = 3;
const NO_NYM = "Nym could not be reached.";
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
  let failure = "";
  for (let i = 1; i <= TRIES; i++) {
    options.onConnecting?.(i);
    const done = await once(task, options);
    if (!(done instanceof StartOver)) return done;
    failure = done.message;
  }
  throw new Error(`${failure} It was tried through ${TRIES} Nym connections. Nothing was sent.`);
}

/** Nothing was sent yet, so another process can safely start over, through another exit. */
class StartOver extends Error {}
const SENDS: Flow[] = ["drop", "dropByRelay"];

function once(task: Task, options: Options): Promise<unknown> {
  const { signal, onTrace, connectMs = CONNECT_MS } = options;
  const { program = new URL("./run.ts", import.meta.url) } = options;
  let connected = false;
  let sent = false;
  let timer: NodeJS.Timeout | undefined;
  const child = fork(fileURLToPath(program), {
    stdio: ["ignore", 2, 2, "ipc"],
    execArgv: ["--experimental-strip-types", "--no-warnings"],
    ...(signal && { signal }),
  });
  return new Promise<unknown>((resolve, reject) => {
    timer = setTimeout(() => resolve(new StartOver(NO_NYM)), connectMs);
    child.on("message", (message: FromTask) => {
      if ("connected" in message) {
        connected = true;
        clearTimeout(timer);
        timer = setTimeout(() => reject(new Error("The task took too long and was stopped.")), TASK_MS);
      } else if ("trace" in message) {
        sent ||= SENDS.includes(message.trace.flow);
        onTrace?.(message.trace);
      } else if ("error" in message) {
        // A refusal says that nothing was sent. It would be the same the next time.
        if (sent || message.error.endsWith("Nothing was sent.")) reject(new Error(message.error));
        else resolve(new StartOver(message.error));
      } else resolve(message.result);
    });
    child.on("error", reject);
    child.on("exit", () => {
      if (connected) reject(new Error("Nym stopped before the task was done."));
      else resolve(new StartOver(NO_NYM));
    });
    child.send(task, () => {});
  }).finally(() => {
    clearTimeout(timer);
    child.kill("SIGKILL");
  });
}
