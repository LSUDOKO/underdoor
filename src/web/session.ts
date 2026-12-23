import { type Hex, keccak256 } from "viem";
import { type Client, createClient, type StoredEnvelope } from "../core/client.ts";
import { DOOR, RELAY } from "../core/config.ts";
import type { Door } from "../core/door.ts";
import { type Keys, type Message, type Opened, open, seal } from "../core/envelope.ts";
import { createRoute, type Route, type Trace } from "../core/route.ts";

export type Session = { client: Client; route: Route };

export async function connect(onTrace: (trace: Trace) => void): Promise<Session> {
  // The Nym engine is large, so it loads after the page is readable.
  const { connectMixnet } = await import("../core/mixnet.ts");
  const route = createRoute({ transport: await connectMixnet(), relay: RELAY, onTrace });
  return { route, client: createClient({ route, door: DOOR }) };
}

export function stampInWorker(door: Door, id: Hex): Promise<bigint> {
  return new Promise((resolve, reject) => {
    const worker = new Worker("./stamp.worker.js", { type: "module" });
    worker.onmessage = ({ data }: MessageEvent<bigint>) => {
      worker.terminate();
      resolve(data);
    };
    worker.onerror = () => {
      worker.terminate();
      reject(new Error("The stamp could not be computed in this browser."));
    };
    worker.postMessage({ door, id });
  });
}

export type Sealed = { to: Hex; text: string; envelope: Hex; opening: Hex };
export type Step = "stamping" | "sending";
export type Landed = { index: number; droppedAt: number };

/** Seals once per message. After a failure the same envelope is sent again, so a report can never land twice. */
export async function sealOnce(previous: Sealed | null, to: Hex, message: Message): Promise<Sealed> {
  const text = JSON.stringify(message);
  if (previous?.to === to && previous.text === text) return previous;
  return { to, text, ...(await seal(to, message)) };
}

export async function send(client: Client, sealed: Sealed, onStep: (step: Step) => void): Promise<Landed> {
  onStep("stamping");
  const stamp = await stampInWorker(client.door, keccak256(sealed.envelope));
  onStep("sending");
  return client.drop(sealed.envelope, stamp);
}

export type Letter = Landed & Opened;

/** Every envelope read so far. Shared by all views, so each one is downloaded once. */
const read: StoredEnvelope[] = [];
let reading: Promise<void> = Promise.resolve();

export async function lettersFor(client: Client, keys: Keys): Promise<Letter[]> {
  reading = reading
    .catch(() => {})
    .then(async () => {
      for await (const page of client.envelopes(read.length)) read.push(...page);
    });
  await reading;
  const letters: Letter[] = [];
  for (const { index, droppedAt, envelope } of read) {
    const opened = await open(keys, envelope);
    if (opened) letters.push({ index, droppedAt, ...opened });
  }
  return letters;
}

export const explain = (error: unknown) => (error instanceof Error ? error.message : "Something went wrong.");
export const when = (seconds: number) =>
  new Date(seconds * 1000).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" });
export const short = (address: string) => `${address.slice(0, 6)}…${address.slice(-4)}`;
