import { mixFetch, setupMixTunnel } from "@nymproject/mix-fetch";
import exits from "./exits.json" with { type: "json" };
import type { Transport } from "./route.ts";

const pick = (): string | undefined => {
  const [n = 0] = crypto.getRandomValues(new Uint32Array(1));
  return exits.addresses[n % exits.addresses.length];
};

/**
 * Connects to the Nym mixnet and returns the only transport the app uses.
 *
 * Left alone, the tunnel first downloads the whole node directory to choose an exit, which took 40 seconds in our
 * tests. Instead it picks at random from a list that `bun run exits` built by sending real requests through each one.
 */
export async function connectMixnet(): Promise<Transport> {
  const exit = pick();
  await setupMixTunnel({
    ...(exit && { preferredIpr: exit }),
    connectTimeoutMs: 30_000,
    clientId: `door-${crypto.randomUUID()}`,
  });
  return mixFetch;
}
