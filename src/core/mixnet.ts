import { disconnectMixTunnel, mixFetch, setupMixTunnel } from "@nymproject/mix-fetch";
import exits from "./exits.json" with { type: "json" };
import { allowOnly, gatewayOrigins } from "./gateways.ts";
import type { Transport } from "./route.ts";

const EXITS_TO_TRY = 3;

function shuffled<T>(items: T[]): T[] {
  const keys = crypto.getRandomValues(new Uint32Array(items.length));
  return items
    .map((item, i) => ({ item, key: keys[i] ?? 0 }))
    .sort((a, b) => a.key - b.key)
    .map(({ item }) => item);
}

export type Mixnet = {
  /** The only transport the app uses. */
  transport: Transport;
  /** Ends Nym at once, as a crash would. Every request fails until `renew`. */
  cut: () => void;
  /**
   * Starts Nym again with a new identity and through another exit. Requests made meanwhile wait for it.
   * `between` runs when the old connection is gone and the new one does not exist yet.
   */
  renew: (between?: () => Promise<void>) => Promise<void>;
};

/**
 * Left alone, the tunnel first downloads the whole node directory to choose an exit, which took 40 seconds in our
 * tests. Instead it picks at random from a list that `bun run exits` built by sending real requests through each one.
 * When an exit does not answer, it tries another one.
 */
async function enter(except?: string): Promise<string> {
  let failure: unknown;
  for (const exit of shuffled(exits.addresses.filter((exit) => exit !== except)).slice(0, EXITS_TO_TRY)) {
    try {
      await setupMixTunnel({
        preferredIpr: exit,
        connectTimeoutMs: 30_000,
        clientId: `door-${crypto.randomUUID()}`,
      });
      return exit;
    } catch (error) {
      failure = error;
      await disconnectMixTunnel().catch(() => {});
    }
  }
  throw failure;
}

/**
 * Connects to the Nym mixnet. `renew` works in the browser only, with our patch to `mix-tunnel`: there the engine runs
 * in a worker that can be replaced. In Node a process gets one tunnel.
 */
export async function connectMixnet(): Promise<Mixnet> {
  if (typeof document !== "undefined") allowOnly(await gatewayOrigins());
  let exit = await enter();
  let ready: Promise<unknown> = Promise.resolve();
  let line = new AbortController();
  const end = (reason: string) => {
    line.abort(new Error(reason));
    return disconnectMixTunnel();
  };
  return {
    async transport(url, init) {
      await ready;
      const signals = init?.signal ? [line.signal, init.signal] : [line.signal];
      return mixFetch(url, { ...init, signal: AbortSignal.any(signals) });
    },
    cut: () => void end("Nym stopped. Nothing was sent another way."),
    renew(between) {
      const ended = end("Moving to another Nym exit.");
      line = new AbortController();
      const entered = ended.then(async () => {
        await between?.();
        exit = await enter(exit);
      });
      ready = entered;
      return entered;
    },
  };
}
