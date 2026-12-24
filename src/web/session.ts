import { type Hex, keccak256 } from "viem";
import { type Client, createClient } from "../core/client.ts";
import { DOOR, RELAYS } from "../core/config.ts";
import { type Door, ENVELOPE_SIZE } from "../core/door.ts";
import { type Keys, type Message, open, type Received, seal } from "../core/envelope.ts";
import { createRoute, type Route, SPONSOR, type Trace } from "../core/route.ts";

/** The start of the names that Nym connections of this app get. */
const CLIENT = "door-";

export type Line = "ready" | "moving" | "cut";
export type Session = {
  client: Client;
  route: Route;
  /**
   * Every task starts with this. If something was sent through the current exit, or it failed, or Nym was cut, it connects through
   * another exit first. That way nobody at an exit or a server can tie two tasks of one visitor together.
   */
  freshExit: () => Promise<void>;
  /** Stops Nym on purpose, now or at the moment the next envelope goes out. */
  cut: (when: "now" | "next envelope") => void;
};

/** Nym keeps the keys of each connection in IndexedDB. Pages opened from disk share that with others, so check names. */
async function forgetOldKeys(): Promise<void> {
  for (const { name } of (await indexedDB.databases?.()) ?? [])
    if (name?.startsWith(`wasm-client-storage-${CLIENT}`)) indexedDB.deleteDatabase(name);
}

export async function connect(
  onTrace: (trace: Trace) => void,
  onLine: (line: Line) => void,
): Promise<Session> {
  await forgetOldKeys();
  // The Nym engine is large, so it loads after the page is readable.
  const { connectMixnet } = await import("../core/mixnet.ts");
  const nym = await connectMixnet();
  let used = false;
  let cutNext = false;
  const cut = () => {
    used = true;
    nym.cut();
    onLine("cut");
  };
  const route = createRoute({
    relays: RELAYS,
    onTrace,
    transport(url, init) {
      if (url === SPONSOR || RELAYS.some((relay) => url.startsWith(relay))) used = true;
      const answer = nym.transport(url, init);
      // An exit that stays silent is not worth a second try, so the next task takes another one.
      answer.catch(() => {
        used = true;
      });
      if (cutNext && url === SPONSOR && `${init?.body}`.length > 2 * ENVELOPE_SIZE) {
        cutNext = false;
        cut();
      }
      return answer;
    },
  });
  return {
    route,
    client: createClient({ route, door: DOOR }),
    async freshExit() {
      if (!used) return;
      used = false;
      onLine("moving");
      try {
        await nym.renew(forgetOldKeys);
        onLine("ready");
      } catch (error) {
        used = true;
        onLine("cut");
        throw error;
      }
    },
    cut(when) {
      if (when === "now") cut();
      else cutNext = true;
    },
  };
}

/**
 * Started with the page and kept. Loading it when a report is sent would tell the web host, over a normal connection,
 * that this visitor is sending something right now.
 */
const packed = document.getElementById("stamper")?.textContent;
const stamper = packed
  ? // The offline copy carries the worker inside the page. Chrome starts no module workers for pages from disk.
    new Worker(URL.createObjectURL(new Blob([packed], { type: "text/javascript" })))
  : new Worker("./stamp.worker.js", { type: "module" });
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
export type Step = "moving" | "stamping" | "sending";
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

export async function send(
  { client, freshExit }: Session,
  sealed: Sealed,
  onStep: (step: Step) => void,
): Promise<Landed> {
  onStep("moving");
  await freshExit();
  onStep("stamping");
  const stamp = await stampInWorker(client.door, keccak256(sealed.envelope));
  onStep("sending");
  return client.drop(sealed.envelope, stamp);
}

export type Letter = Landed & Received;

export async function lettersFor({ client, freshExit }: Session, keys: Keys): Promise<Letter[]> {
  await freshExit();
  const letters: Letter[] = [];
  for (const { index, droppedAt, envelope } of await client.envelopes()) {
    const opened = await open(keys, envelope);
    if (opened) letters.push({ index, droppedAt, ...opened });
  }
  return letters;
}

/** True in the copy that opens from disk. It has no web host to talk to. */
export const OFFLINE = location.protocol === "file:";
export const explain = (error: unknown) => (error instanceof Error ? error.message : "Something went wrong.");
export const when = (seconds: number) =>
  new Date(seconds * 1000).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" });
export const short = (address: string) => `${address.slice(0, 6)}…${address.slice(-4)}`;

/** Projects choose their own names. Drop invisible and direction-changing characters that could disguise one. */
export const plain = (name: string) => name.replace(/\p{C}/gu, "").trim();
