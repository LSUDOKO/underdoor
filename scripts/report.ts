/**
 * Produces docs/ROUTING-REPORT.md: the real app flows, first through Nym, then directly for comparison.
 *
 *   bun run report
 *
 * Node reports every TCP socket it opens on `net.client.socket` and every UDP socket on `udp.socket`. The listeners are
 * attached before the tunnel starts. Outside the direct stories, only Nym's directory and its gateways are allowed.
 * Any other host or bare address stops the script.
 */

import { spawnSync } from "node:child_process";
import { channel } from "node:diagnostics_channel";
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import type { Socket } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createPublicClient, type Hex, http, keccak256, parseAbi } from "viem";
import { generatePrivateKey, privateKeyToAccount } from "viem/accounts";
import { bscTestnet } from "viem/chains";
import { type Client, createClient } from "../src/core/client.ts";
import { newCode, parseCode } from "../src/core/code.ts";
import { DOOR, PAGE, RELAYS } from "../src/core/config.ts";
import { DIRECT } from "../src/core/connections.ts";
import { agentCard, doorAbi, IDENTITY_REGISTRY } from "../src/core/door.ts";
import { commitmentOf, keysFrom, open, seal } from "../src/core/envelope.ts";
import { gatewayOrigins, NYM_DIRECTORY } from "../src/core/gateways.ts";
import { connectMixnet } from "../src/core/mixnet.ts";
import { createRoute, ECHO, FLOWS, type Flow, type Route, RPC_HOSTS, type Trace } from "../src/core/route.ts";
import { findStamp } from "../src/core/stamp.ts";
import { readEcho } from "../src/web/measure.ts";

/** Stories per side, each through a new tunnel and a randomly picked exit, and extra reads inside each story. */
const STORIES = 3;
const REPEATS = 3;
type Phase = "setup" | "app" | "baseline";

let phase: Phase = "setup";
const sockets: Record<Phase, Map<string, number>> = {
  setup: new Map(),
  app: new Map(),
  baseline: new Map(),
};
channel("net.client.socket").subscribe((message) => {
  const { socket } = message as { socket: Socket };
  const during = phase;
  const count = (host: string) => sockets[during].set(host, (sockets[during].get(host) ?? 0) + 1);
  let named = false;
  socket.once("lookup", (_error, _address, _family, host) => {
    named = true;
    count(host);
  });
  socket.once("connect", () => {
    if (!named) count(socket.remoteAddress ?? "unknown");
  });
});

let udpSockets = 0;
channel("udp.socket").subscribe(() => {
  if (phase === "setup" || phase === "app") udpSockets++;
});

function party(transport: Parameters<typeof createRoute>[0]["transport"], traces: Trace[]) {
  const route = createRoute({ transport, relays: RELAYS, onTrace: (trace) => traces.push(trace) });
  return { route, client: createClient({ route, door: DOOR }) };
}

type Story = { agentId: string; envelopes: number[]; badge: Hex; seconds: number; sourceIps: string[] };

/** One full story: a project opens an inbox, a stranger reports, the project answers, the stranger reads it. */
async function story(client: Client, route: Route): Promise<Story> {
  const step = (text: string) =>
    console.log(`${((performance.now() - started) / 1000).toFixed(0)} s  ${text}`);
  const started = performance.now();

  const account = privateKeyToAccount(generatePrivateKey());
  const agentId = await client.registerIdentity(account, agentCard("Routing report", PAGE));
  step(`registered ERC-8004 agent ${agentId}`);

  const inboxKeys = await keysFrom(parseCode(newCode()) ?? new Uint8Array());
  await client.openInbox(
    account,
    { target: IDENTITY_REGISTRY, agentId, key: inboxKeys.publicKey, name: "Routing report" },
    (id) => findStamp(DOOR, id),
  );
  step("opened an inbox");

  const reporter = await keysFrom(parseCode(newCode()) ?? new Uint8Array());
  let inbox = (await client.directory()).find((entry) => entry.agentId === agentId);
  for (let i = 1; i < REPEATS || !inbox; i++) {
    inbox = (await client.directory()).find((entry) => entry.agentId === agentId);
  }
  const drop = async (
    to: `0x${string}`,
    message: Parameters<typeof seal>[1],
    returnKey: `0x${string}`,
    by: "sponsor" | "relay" = "sponsor",
  ) => {
    const { envelope } = await seal(to, message, returnKey);
    const { index } = await client.drop(envelope, findStamp(DOOR, keccak256(envelope)), by);
    envelopes.push(index);
    step(`${message.kind} landed as envelope ${index}`);
  };
  const envelopes: number[] = [];
  /** What `keys` can open among everything on chain. */
  const read = async (keys: Awaited<ReturnType<typeof keysFrom>>) => {
    const opened = await Promise.all((await client.envelopes()).map(({ envelope }) => open(keys, envelope)));
    return opened.flatMap((letter) => letter ?? []);
  };
  await drop(
    inbox.key,
    {
      kind: "report",
      target: inbox.target,
      agentId: `${agentId}`,
      severity: "low",
      title: "Routing report",
      body: "Sent by scripts/report.ts",
    },
    reporter.publicKey,
  );
  // The project knows only its own key. It learns from the chain what was reported and where to answer.
  const [report] = await read(inboxKeys);
  if (report?.message.kind !== "report") throw new Error("The project could not read the report.");
  step("the project read the report");
  await drop(report.returnKey, { kind: "reply", body: "Received." }, inbox.key);
  // The app does this only when MegaFuel does not pay. Here it always happens, so the report covers it.
  await drop(inbox.key, { kind: "followup", body: "Thank you." }, reporter.publicKey, "relay");

  for (let i = 0; i < REPEATS; i++) {
    const answers = await read(reporter);
    if (answers.length !== 1)
      throw new Error(`The reporter opened ${answers.length} envelopes instead of 1.`);
  }
  step("the reporter read the answer");

  const reported = (await client.envelopes())[envelopes[0] ?? -1];
  if (!reported) throw new Error("The report is gone.");
  const claim = { target: inbox.target, agentId, commitment: commitmentOf(reported.envelope) };
  const badge = await client.publishBadge(
    await client.signBadge(account, claim, (id) => findStamp(DOOR, id)),
  );
  step(`published badge ${badge.uid}`);
  for (let i = 0; i < REPEATS; i++) await client.checkBadge(claim.commitment, badge);
  step("the reporter checked the badge");
  const seconds = Math.round((performance.now() - started) / 1000);

  const sourceIps: string[] = [];
  for (let i = 0; i < REPEATS; i++) sourceIps.push(await readEcho(await route.request("echo", ECHO)));
  return { agentId: `${agentId}`, envelopes, badge: badge.uid, seconds, sourceIps };
}

type Session = {
  setupMs: number;
  mixnet: Story;
  direct: Story;
  traces: { mixnet: Trace[]; direct: Trace[] };
  sockets: Record<Phase, Record<string, number>>;
  udpSockets: number;
};

/** One story through Nym, then one directly. */
async function session(): Promise<Session> {
  const traces: Session["traces"] = { mixnet: [], direct: [] };
  const started = performance.now();
  let connected = false;
  // Nym's engine can die while it connects, and take Node with it.
  process.on("exit", () => {
    if (!connected) process.exitCode = NOT_CONNECTED;
  });
  const { transport } = await connectMixnet();
  connected = true;
  const setupMs = Math.round(performance.now() - started);
  console.log(`Tunnel ready after ${(setupMs / 1000).toFixed(1)} s`);

  phase = "app";
  const mixed = party(transport, traces.mixnet);
  const mixnet = await story(mixed.client, mixed.route);

  phase = "baseline";
  const plain = party(fetch, traces.direct);
  const direct = await story(plain.client, plain.route);
  const seen = (name: Phase) => Object.fromEntries(sockets[name]);
  return {
    setupMs,
    mixnet,
    direct,
    traces,
    sockets: { setup: seen("setup"), app: seen("app"), baseline: seen("baseline") },
    udpSockets,
  };
}

/** The exit code of a process that never got into Nym. It has sent nothing, so another one may start over. */
const NOT_CONNECTED = 75;
const CONNECT_TRIES = 4;

const [, script = "", output] = process.argv;
if (output) {
  writeFileSync(output, JSON.stringify(await session()));
  process.exit(0);
}

// Nym's engine starts once per process, so each session gets its own.
const folder = mkdtempSync(join(tmpdir(), "underdoor-"));
let notConnected = 0;
const sessions = Array.from({ length: STORIES }, (_, i): Session => {
  const file = join(folder, `${i}.json`);
  for (let tries = 1; ; tries++) {
    const { status } = spawnSync(process.execPath, [...process.execArgv, script, file], { stdio: "inherit" });
    if (status === 0) return JSON.parse(readFileSync(file, "utf8"));
    if (status !== NOT_CONNECTED || tries === CONNECT_TRIES) throw new Error(`Round ${i + 1} failed.`);
    notConnected++;
  }
});
const mixedStories = sessions.map(({ mixnet }) => mixnet);
const directStories = sessions.map(({ direct }) => direct);
const traces = {
  mixnet: sessions.flatMap(({ traces }) => traces.mixnet),
  direct: sessions.flatMap(({ traces }) => traces.direct),
};
const total = (name: Phase) => {
  const sum = new Map<string, number>();
  for (const { sockets } of sessions) {
    for (const [host, n] of Object.entries(sockets[name])) sum.set(host, (sum.get(host) ?? 0) + n);
  }
  return sum;
};
const contacted = { setup: total("setup"), app: total("app"), baseline: total("baseline") };
const allUdp = sessions.reduce((sum, { udpSockets }) => sum + udpSockets, 0);

const addresses = (stories: Story[]) => [...new Set(stories.flatMap(({ sourceIps }) => sourceIps))];
const mixedIps = addresses(mixedStories);
const directIps = addresses(directStories);
if (mixedIps.some((ip) => directIps.includes(ip))) throw new Error("Nym did not hide the source address.");

const nym = new Set([NYM_DIRECTORY, ...(await gatewayOrigins())].map((url) => new URL(url).hostname));
const strangers = [...contacted.setup.keys(), ...contacted.app.keys()].filter((host) => !nym.has(host));
if (strangers.length) throw new Error(`These hosts are not part of Nym: ${strangers.join(", ")}`);
if (allUdp) throw new Error(`${allUdp} UDP sockets were opened.`);

// The transactions, for anyone who wants to look them up. Read directly, after all measurements.
const reader = createPublicClient({ chain: bscTestnet, transport: http(RPC_HOSTS[0]) });
const recent = { fromBlock: (await reader.getBlockNumber()) - 5_000n };
const [registered, opened, dropped] = await Promise.all([
  reader.getLogs({
    ...recent,
    address: IDENTITY_REGISTRY,
    event: parseAbi(["event Transfer(address indexed from, address indexed to, uint256 indexed id)"])[0],
    args: { id: [...mixedStories, ...directStories].map(({ agentId }) => BigInt(agentId)) },
  }),
  reader.getContractEvents({ ...recent, address: DOOR.address, abi: doorAbi, eventName: "InboxOpened" }),
  reader.getContractEvents({ ...recent, address: DOOR.address, abi: doorAbi, eventName: "Dropped" }),
]);
const median = (values: number[]) => {
  const sorted = values.toSorted((a, b) => a - b);
  const middle = sorted.slice(Math.ceil(sorted.length / 2) - 1, Math.floor(sorted.length / 2) + 1);
  return Math.round(middle.reduce((sum, value) => sum + value, 0) / middle.length);
};
const timing = (traces: Trace[], flow: Flow) => {
  const ok = traces.filter((trace) => trace.flow === flow && trace.outcome === "ok").map((trace) => trace.ms);
  const failed = traces.filter((trace) => trace.flow === flow && trace.outcome === "failed").length;
  if (!ok.length) {
    if (flow !== "drop" || !failed) throw new Error(`No request was measured for "${FLOWS[flow].label}".`);
    // All sponsored drops failed. The story can only finish if the independent relay landed the envelopes.
    console.warn(`MegaFuel drop unavailable (${failed} failed attempts). No latency claimed.`);
    return { samples: 0, failed, medianMs: null, minMs: null, maxMs: null };
  }
  return { samples: ok.length, failed, medianMs: median(ok), minMs: Math.min(...ok), maxMs: Math.max(...ok) };
};
const firsts: number[] = [];
const later: number[] = [];
for (const { traces } of sessions) {
  const met = new Set<string>();
  for (const { host, ms, outcome } of traces.mixnet) {
    if (outcome === "ok") (met.has(host) ? later : firsts).push(ms);
    met.add(host);
  }
}
const flows = (Object.keys(FLOWS) as Flow[]).map((flow) => ({
  flow,
  label: FLOWS[flow].label,
  hosts: [...new Set(traces.mixnet.filter((trace) => trace.flow === flow).map((trace) => trace.host))],
  mixnet: timing(traces.mixnet, flow),
  direct: timing(traces.direct, flow),
}));
const mined = <T extends { transactionHash: `0x${string}` }>(log: T | undefined) => {
  if (!log) throw new Error("A transaction of this run was not found.");
  return log.transactionHash;
};
/** A GitHub machine is thrown away after the run, so its address identifies nobody. Anyone else's is left out. */
const run = process.env.GITHUB_RUN_ID
  ? `https://github.com/${process.env.GITHUB_REPOSITORY}/actions/runs/${process.env.GITHUB_RUN_ID}`
  : null;
const shown = (ips: string[]) => (run ? ips : ips.map(() => "203.0.113.7"));
const storyFacts = (stories: Story[], show: (ips: string[]) => string[]) =>
  stories.map(({ agentId, envelopes, badge, seconds, sourceIps }) => ({
    agentId,
    badge,
    seconds,
    sourceIps: show(sourceIps),
    transactions: {
      register: mined(registered.find(({ args }) => `${args.id}` === agentId)),
      openInbox: mined(opened.find(({ args }) => `${args.agentId}` === agentId)),
      drops: envelopes.map((index) => mined(dropped.find(({ args }) => args.index === BigInt(index)))),
    },
  }));
const stories = {
  mixnet: storyFacts(mixedStories, (ips) => ips),
  direct: storyFacts(directStories, shown),
};

const report = {
  createdAt: new Date().toISOString(),
  node: process.version,
  door: DOOR,
  relays: RELAYS,
  setupMs: sessions.map(({ setupMs }) => setupMs),
  notConnected,
  run,
  sourceIp: { mixnet: mixedIps, direct: shown(directIps), directIsRedacted: !run },
  stories,
  udpSockets: allUdp,
  sockets: Object.fromEntries(
    (["setup", "app", "baseline"] as const)
      .map((name) => [name, contacted[name]] as const)
      .map(([name, hosts]) => [name, Object.fromEntries(hosts)]),
  ),
  flows,
  traces,
};
mkdirSync("docs", { recursive: true });
writeFileSync("docs/routing-report.json", `${JSON.stringify(report, null, 2)}\n`);

const failures = traces.mixnet
  .filter(({ outcome }) => outcome === "failed")
  .map(({ flow, ms, reason }) => `- ${FLOWS[flow].label}, after ${ms} ms: ${reason}`);
const link = (tx: string) => `[${tx.slice(0, 6)}…${tx.slice(-4)}](https://testnet.bscscan.com/tx/${tx})`;
const seconds = (ms: number | null) => (ms === null ? "Unavailable" : `${(ms / 1000).toFixed(1)} s`);
const list = (hosts: Map<string, number>) => [...hosts].map(([host, n]) => `- \`${host}\` (${n})`).join("\n");
writeFileSync(
  "docs/ROUTING-REPORT.md",
  `# Routing report

Generated by \`bun run report\` on ${report.createdAt.slice(0, 10)} with Node ${process.version}. Raw data: [routing-report.json](routing-report.json).

The script plays a whole story on BSC testnet, ${STORIES} times through Nym and ${STORIES} times directly, taking turns. Each Nym story starts a new tunnel and picks an exit at random. In a story, a project registers and opens an inbox, a stranger reports, the project finds and opens the report with its key and answers, the stranger reads the answer. Then the project publishes a badge for the report, and the stranger checks it.
${run ? `\nIt ran on a GitHub machine: [log](${run}).\n` : ""}
## 1. Network flows

Through the mixnet:

| Flow | Host | What the server learns |
| --- | --- | --- |
${flows.map((flow) => `| ${flow.label} | ${flow.hosts.map((host) => `\`${host}\``).join(", ")} | ${FLOWS[flow.flow].reveals} |`).join("\n")}

On the clearnet:

| Connection | Host | When | What it reveals |
| --- | --- | --- | --- |
${DIRECT.map(({ what, hosts, when, reveals }) => `| ${what} | ${hosts.join(", ")} | ${when} | ${reveals} |`).join("\n")}

The same list for programs: [connections.json](https://underdoor.adoranto737.workers.dev/data/connections.json).

## 2. Source IP

| Path | Address the echo service saw |
| --- | --- |
| Through Nym | ${mixedIps.map((ip) => `\`${ip}\``).join(", ")} |
| Direct | ${shown(directIps)
    .map((ip) => `\`${ip}\``)
    .join(", ")}${run ? " (the GitHub machine)" : " (stands in for the real one)"} |

The service was asked ${REPEATS} times in every story. The script stops if an address appears on both sides.

## 3. Bypass check

Node reports each TCP socket it opens. These are all of them, by phase:

While the tunnel starts:

${list(contacted.setup)}

While the app runs through Nym:

${list(contacted.app) || "- none"}

In the direct run, for contrast:

${list(contacted.baseline)}

The first two lists may hold only Nym's directory and gateways from that directory. The script stops at any other host or bare address, and at any UDP socket. It opened ${allUdp}. A tunnel stays open during the direct story that follows it, so Nym hosts can show up in the third list.

This check sees sockets. It does not see the system's own name lookups for the hosts above.

In the browser, the page limits its own security policy to the directory and the gateways it lists, before Nym starts, and removes WebRTC, which that policy does not cover. The Routing page has a button that tries, and \`test/browser/app.test.ts\` checks the result.

## 4. Latency

Starting the three tunnels took ${report.setupMs.map(seconds).join(", ")}. A visitor waits for one. Times are per request.${
    notConnected
      ? ` Before that, ${notConnected} more tunnel start${notConnected > 1 ? "s" : ""} failed. Nothing was sent, and a new process started over. The sockets of those starts are not in the lists above.`
      : ""
  }

| Flow | Nym median | Nym range | Samples | Failed tries | Direct median | Direct failures |
| --- | --- | --- | --- | --- | --- | --- |
${flows
  .map(
    ({ label, mixnet, direct }) =>
      `| ${label} | ${seconds(mixnet.medianMs)} | ${seconds(mixnet.minMs)} to ${seconds(mixnet.maxMs)} | ${mixnet.samples} | ${mixnet.failed} | ${seconds(direct.medianMs)} | ${direct.failed} |`,
  )
  .join("\n")}

Nym has to open a new connection for the first request to a server. Those took a median of ${seconds(median(firsts))}, later requests ${seconds(median(later))}. All samples of "Wait for a transaction" are such first requests.

${failures.length ? `These tries failed. Underdoor tried again through Nym, never directly:\n\n${failures.join("\n")}` : "No try failed."}

## 5. Transactions

| Story | Agent | Time | Register via MegaFuel | Open inbox | Report, answer, thanks | Badge |
| --- | --- | --- | --- | --- | --- | --- |
${Object.entries(stories)
  .flatMap(([side, all]) =>
    all.map(
      ({ agentId, badge, seconds, transactions: { register, openInbox, drops } }, i) =>
        `| ${side === "mixnet" ? "Nym" : "Direct"} ${i + 1} | ${agentId} | ${seconds} s | ${link(register)} | ${link(openInbox)} | ${drops.map(link).join(", ")} | [${badge.slice(0, 6)}…${badge.slice(-4)}](https://www.testnet.bascan.io/attestation/${badge}) |`,
    ),
  )
  .join("\n")}
`,
);
console.log("Wrote docs/ROUTING-REPORT.md");
process.exit(0);
