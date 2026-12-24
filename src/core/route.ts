/**
 * Every request the app makes goes through here. Two things do not: Nym's own traffic, and reading Nym's list of
 * gateways before the tunnel exists (gateways.ts).
 *
 * Every request names a flow, and each flow lists the hosts it may reach. The transport is passed in once: the app
 * passes Nym's `mixFetch`. There is no fallback. If the mixnet fails, the request fails.
 */
export type Transport = (url: string, init?: RequestInit) => Promise<Response>;

export const RPC_HOSTS = [
  "https://bsc-testnet-rpc.publicnode.com",
  "https://bsc-testnet-dataseed.bnbchain.org",
] as const;
export const SPONSOR = "https://bsc-megafuel-testnet.nodereal.io";
export const ECHO = "https://api.ipify.org";

type FlowSpec = { label: string; to: "rpc" | "primary" | "relay" | "sponsor" | "echo" };

export const FLOWS = {
  directory: { label: "Read the list of project inboxes", to: "rpc" },
  envelopes: { label: "Read sealed envelopes, and confirm one landed", to: "rpc" },
  nonce: { label: "Read the signing nonce of a project owner", to: "primary" },
  receipt: { label: "Wait for a transaction", to: "primary" },
  drop: { label: "Drop an envelope, gas paid by MegaFuel", to: "sponsor" },
  dropByRelay: { label: "Drop an envelope with a relay, when MegaFuel does not pay", to: "relay" },
  openInbox: { label: "Open a project inbox", to: "relay" },
  sponsor: { label: "Register an ERC-8004 identity, gas paid by MegaFuel", to: "sponsor" },
  echo: { label: "Ask an echo service which IP it sees", to: "echo" },
} as const satisfies Record<string, FlowSpec>;
export type Flow = keyof typeof FLOWS;

export type Trace = {
  flow: Flow;
  host: string;
  ms: number;
  outcome: "ok" | "failed";
  at: number;
  reason?: string;
};

export type Route = {
  request: (flow: Flow, url: string, init?: RequestInit) => Promise<Response>;
  relay: string;
};

/** These servers report an error with status 200, so the answer has to be read to know whether it worked. */
const JSON_RPC = new Set<FlowSpec["to"]>(["rpc", "primary", "sponsor"]);

const TIMEOUT_MS = 45_000;
const ATTEMPTS = 3;

export function createRoute(options: {
  transport: Transport;
  relay: string;
  onTrace?: (trace: Trace) => void;
  /** Only tests pass this, to point the RPC flows at a local chain. */
  rpc?: readonly string[];
}): Route {
  const { transport, relay, onTrace, rpc = RPC_HOSTS } = options;
  const allowed: Record<FlowSpec["to"], readonly string[]> = {
    rpc,
    primary: rpc.slice(0, 1),
    relay: [relay],
    sponsor: [SPONSOR],
    echo: [ECHO],
  };

  async function attempt(flow: Flow, url: string, init: RequestInit): Promise<Response> {
    const started = performance.now();
    const trace = (outcome: Trace["outcome"], reason?: string) =>
      onTrace?.({
        flow,
        host: new URL(url).host,
        ms: Math.round(performance.now() - started),
        outcome,
        at: Date.now(),
        ...(reason && { reason }),
      });
    try {
      const response = await transport(url, { ...init, signal: AbortSignal.timeout(TIMEOUT_MS) });
      if (response.status >= 500) throw new Error(`${new URL(url).host} answered ${response.status}`);
      const refused =
        !response.ok || (JSON_RPC.has(FLOWS[flow].to) && "error" in (await response.clone().json()));
      if (refused) trace("failed", `The server answered ${response.status} with an error.`);
      else trace("ok");
      return response;
    } catch (error) {
      trace("failed", error instanceof Error ? error.message : String(error));
      throw error;
    }
  }

  return {
    relay,
    async request(flow, url, init = {}) {
      const origins = allowed[FLOWS[flow].to].map((host) => new URL(host).origin);
      if (!origins.includes(new URL(url).origin)) throw new Error(`Flow "${flow}" may not reach ${url}`);
      // Every flow can be repeated safely: reads have no effect, an envelope lands once, and a signed
      // transaction or inbox has a nonce.
      for (let tries = 1; ; tries++) {
        try {
          return await attempt(flow, url, init);
        } catch (error) {
          if (tries === ATTEMPTS) throw error;
        }
      }
    },
  };
}
