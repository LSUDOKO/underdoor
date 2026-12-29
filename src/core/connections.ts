import { RELAYS } from "./config.ts";
import { ECHO, FLOWS, type Flow, RPC_HOSTS, SPONSOR } from "./route.ts";

/** Every connection Underdoor causes, for the app, the reports and `data/connections.json`. */
export type Connection = {
  what: string;
  hosts: string[];
  route: "nym" | "direct";
  /** Whose address the other side can see. */
  from: "reporter" | "project" | "relay";
  when: string;
  reveals: string;
};

const HOSTS: Record<(typeof FLOWS)[Flow]["to"], readonly string[]> = {
  rpc: RPC_HOSTS,
  primary: RPC_HOSTS.slice(0, 1),
  relay: RELAYS,
  sponsor: [SPONSOR],
  echo: [ECHO],
};
export const hostsOf = (flow: Flow) => HOSTS[FLOWS[flow].to].map((url) => new URL(url).host);

export const DIRECT: (Connection & { route: "direct" })[] = [
  {
    what: "Load the page",
    hosts: ["The web host"],
    route: "direct",
    from: "reporter",
    when: "Once, before Nym can start. The offline copy avoids it",
    reveals: "Your IP address, and that you opened Underdoor",
  },
  {
    what: "Read Nym's directory",
    hosts: ["validator.nymtech.net"],
    route: "direct",
    from: "reporter",
    when: "When Nym starts, and now and then after that",
    reveals: "Your IP address, and that you use Nym",
  },
  {
    what: "Carry the encrypted packets into Nym",
    hosts: ["One Nym entry gateway, over a WebSocket"],
    route: "direct",
    from: "reporter",
    when: "All the time while the page is open",
    reveals: "Your IP address and packet timing. Not the destination or the content",
  },
  {
    what: "The project owner's wallet extension",
    hosts: ["Chosen by the wallet"],
    route: "direct",
    from: "project",
    when: "Only when an owner signs with a browser wallet. Reporters never do",
    reveals: "That the owner, who is public, signed",
  },
  {
    what: "The relay posts to BNB Chain",
    hosts: RPC_HOSTS.map((url) => new URL(url).host),
    route: "direct",
    from: "relay",
    when: "For inboxes, badges and unsponsored envelopes. The backup checks its balance before a write",
    reveals: "Cloudflare's address, and bytes that become public anyway",
  },
];

export const THROUGH_NYM = (Object.keys(FLOWS) as Flow[]).map((flow) => ({
  flow,
  what: FLOWS[flow].label,
  hosts: hostsOf(flow),
  route: "nym" as const,
  from: FLOWS[flow].by,
  when:
    FLOWS[flow].when +
    (FLOWS[flow].to === "relay"
      ? ". If the primary fails, check backup readiness through Nym before retrying"
      : ""),
  reveals: FLOWS[flow].reveals,
}));

export const CONNECTIONS: Connection[] = [...THROUGH_NYM, ...DIRECT];
