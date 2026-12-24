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

type FlowSpec = {
  label: string;
  to: "rpc" | "primary" | "relay" | "sponsor" | "echo";
  by: "reporter" | "project";
  when: string;
  /** What the server learns. In every case it sees the address of a Nym exit. */
  reveals: string;
};

export const FLOWS = {
  directory: {
    label: "Read the list of project inboxes",
    to: "rpc",
    by: "reporter",
    when: "When the page opens, and again right before a report is sealed",
    reveals: "That someone read the whole list",
  },
  envelopes: {
    label: "Read sealed envelopes, and confirm one landed",
    to: "rpc",
    by: "reporter",
    when: "When anyone sends, reads or checks a proof",
    reveals: "That someone read all envelopes, not which one matters",
  },
  nonce: {
    label: "Read the signing nonce of a project owner",
    to: "primary",
    by: "project",
    when: "Before an owner signs an inbox or a badge",
    reveals: "Which owner is about to sign",
  },
  receipt: {
    label: "Wait for a transaction",
    to: "primary",
    by: "project",
    when: "While a practice identity or a badge is published",
    reveals: "Which public transaction someone waits for",
  },
  drop: {
    label: "Drop an envelope, gas paid by MegaFuel",
    to: "sponsor",
    by: "reporter",
    when: "For every report, answer and follow-up",
    reveals: "One sealed envelope from an account that was never used before",
  },
  dropByRelay: {
    label: "Drop an envelope with a relay, when MegaFuel does not pay",
    to: "relay",
    by: "reporter",
    when: "Only when an envelope has not landed after 25 seconds",
    reveals: "One sealed envelope",
  },
  openInbox: {
    label: "Open a project inbox",
    to: "relay",
    by: "project",
    when: "When a project opens or replaces its inbox",
    reveals: "Which project opens an inbox, which is public",
  },
  publishBadge: {
    label: "Publish a badge: valid and fixed",
    to: "relay",
    by: "project",
    when: "When a project confirms a report",
    reveals: "That this project confirmed some report, which is public",
  },
  badge: {
    label: "Check a badge on BNB Attestation Service",
    to: "rpc",
    by: "reporter",
    when: "Only when someone checks a badge",
    reveals: "Which public badge someone looks at",
  },
  sponsor: {
    label: "Register an ERC-8004 identity, gas paid by MegaFuel",
    to: "sponsor",
    by: "project",
    when: "When someone opens a practice inbox",
    reveals: "A new practice identity",
  },
  echo: {
    label: "Ask an echo service which IP it sees",
    to: "echo",
    by: "reporter",
    when: "Only when you press the button",
    reveals: "Nothing else",
  },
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
  relays: readonly string[];
};

/** These servers report an error with status 200, so the answer has to be read to know whether it worked. */
const JSON_RPC = new Set<FlowSpec["to"]>(["rpc", "primary", "sponsor"]);

const TIMEOUT_MS = 45_000;
const ATTEMPTS = 3;

/** Wallets fail with plain objects and WebAssembly can fail with text. The reason in them must not get lost. */
export function asError(error: unknown): Error {
  if (error instanceof Error) return error;
  const reason = typeof error === "object" && error && "message" in error ? error.message : error;
  return new Error(typeof reason === "string" && reason ? reason : "Something went wrong.");
}

export function createRoute(options: {
  transport: Transport;
  relays: readonly string[];
  onTrace?: (trace: Trace) => void;
  /** Only tests pass this, to point the RPC flows at a local chain. */
  rpc?: readonly string[];
}): Route {
  const { transport, relays, onTrace, rpc = RPC_HOSTS } = options;
  const allowed: Record<FlowSpec["to"], readonly string[]> = {
    rpc,
    primary: rpc.slice(0, 1),
    relay: relays,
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
    relays,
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
