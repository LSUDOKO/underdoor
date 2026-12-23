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

/**
 * Connects to the Nym mixnet and returns the only transport the app uses.
 *
 * Left alone, the tunnel first downloads the whole node directory to choose an exit, which took 40 seconds in our
 * tests. Instead it picks at random from a list that `bun run exits` built by sending real requests through each one.
 * When an exit does not answer, it tries another one. A tunnel that did connect cannot be started again in the same
 * page or process.
 */
export async function connectMixnet(): Promise<Transport> {
  if (typeof document !== "undefined") allowOnly(await gatewayOrigins());
  let failure: unknown;
  for (const exit of shuffled(exits.addresses).slice(0, EXITS_TO_TRY)) {
    try {
      await setupMixTunnel({
        preferredIpr: exit,
        connectTimeoutMs: 30_000,
        clientId: `door-${crypto.randomUUID()}`,
      });
      return mixFetch;
    } catch (error) {
      failure = error;
      await disconnectMixTunnel().catch(() => {});
    }
  }
  throw failure;
}
