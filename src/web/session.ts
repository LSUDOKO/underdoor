import { type Hex, keccak256 } from "viem";
import { type Client, createClient } from "../core/client.ts";
import { DOOR, RELAY } from "../core/config.ts";
import type { Door } from "../core/door.ts";
import { type Keys, type Message, open, type Received, seal } from "../core/envelope.ts";
import { createRoute, type Route, type Trace } from "../core/route.ts";

export type Session = { client: Client; route: Route };

export async function connect(onTrace: (trace: Trace) => void): Promise<Session> {
  // Nym keeps its session keys in IndexedDB. Leave nothing from an earlier visit behind.
  for (const { name } of (await indexedDB.databases?.()) ?? []) if (name) indexedDB.deleteDatabase(name);
  // The Nym engine is large, so it loads after the page is readable.
  const { connectMixnet } = await import("../core/mixnet.ts");
  const route = createRoute({ transport: await connectMixnet(), relay: RELAY, onTrace });
  return { route, client: createClient({ route, door: DOOR }) };
}

/**
 * Started with the page and kept. Loading it when a report is sent would tell the web host, over a normal connection,
 * that this visitor is sending something right now.
 */
const stamper = new Worker("./stamp.worker.js", { type: "module" });
const stamperBroke = new Promise<never>((_, reject) => {
  stamper.onerror = () => reject(new Error("The stamp could not be computed in this browser."));
});
stamperBroke.catch(() => {});

export function stampInWorker(door: Door, id: Hex): Promise<bigint> {
  const { port1, port2 } = new MessageChannel();
  const stamp = new Promise<bigint>((resolve) => {
    port1.onmessage = ({ data }: MessageEvent<bigint>) => {
      port1.close();
      resolve(data);
    };
  });
  stamper.postMessage({ door, id }, [port2]);
  return Promise.race([stamp, stamperBroke]);
}

export type Sealed = { to: Hex; text: string; envelope: Hex; opening: Hex };
export type Step = "stamping" | "sending";
export type Landed = { index: number; droppedAt: number };

/** Seals once per message. After a failure the same envelope is sent again, so a report can never land twice. */
export async function sealOnce(
  previous: Sealed | null,
  to: Hex,
  message: Message,
  returnKey: Hex,
): Promise<Sealed> {
  const text = JSON.stringify(message);
  if (previous?.to === to && previous.text === text) return previous;
  return { to, text, ...(await seal(to, message, returnKey)) };
}

export async function send(client: Client, sealed: Sealed, onStep: (step: Step) => void): Promise<Landed> {
  onStep("stamping");
  const stamp = await stampInWorker(client.door, keccak256(sealed.envelope));
  onStep("sending");
  return client.drop(sealed.envelope, stamp);
}

export type Letter = Landed & Received;

export async function lettersFor(client: Client, keys: Keys): Promise<Letter[]> {
  const letters: Letter[] = [];
  for (const { index, droppedAt, envelope } of await client.envelopes()) {
    const opened = await open(keys, envelope);
    if (opened) letters.push({ index, droppedAt, ...opened });
  }
  return letters;
}

export const explain = (error: unknown) => (error instanceof Error ? error.message : "Something went wrong.");
export const when = (seconds: number) =>
  new Date(seconds * 1000).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" });
export const short = (address: string) => `${address.slice(0, 6)}…${address.slice(-4)}`;
/** Projects choose their own names. Drop invisible and direction-changing characters that could disguise one. */
export const plain = (name: string) => name.replace(/\p{C}/gu, "").trim();
