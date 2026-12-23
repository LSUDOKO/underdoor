/**
 * Produces docs/ROUTING-REPORT.md: the real app flows, first through Nym, then directly for comparison.
 *
 *   bun run report
 *
 * Node reports every TCP socket it opens on `net.client.socket`. The listener is attached before the tunnel starts, so
 * a request that went around the mixnet would show up in the list of hosts for the `app` phase.
 */
import { channel } from "node:diagnostics_channel";
import { mkdirSync, writeFileSync } from "node:fs";
import type { Socket } from "node:net";
import { keccak256 } from "viem";
import { generatePrivateKey, privateKeyToAccount } from "viem/accounts";
import { type Client, createClient } from "../src/core/client.ts";
import { newCode, parseCode } from "../src/core/code.ts";
import { DOOR, RELAY } from "../src/core/config.ts";
import { IDENTITY_REGISTRY } from "../src/core/door.ts";
import { keysFrom, open, seal } from "../src/core/envelope.ts";
import { connectMixnet } from "../src/core/mixnet.ts";
import { createRoute, ECHO, FLOWS, type Flow, type Route, type Trace } from "../src/core/route.ts";
import { findStamp } from "../src/core/stamp.ts";

/** Whole stories per side, and extra reads inside each story. */
const STORIES = 3;
const REPEATS = 3;
type Phase = "setup" | "app" | "baseline";

let phase: Phase = "setup";
const sockets: Record<Phase, Map<string, number>> = { setup: new Map(), app: new Map(), baseline: new Map() };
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

function party(transport: Parameters<typeof createRoute>[0]["transport"]) {
  const traces: Trace[] = [];
  const route = createRoute({ transport, relay: RELAY, onTrace: (trace) => traces.push(trace) });
  return { traces, route, client: createClient({ route, door: DOOR }) };
}

/** One full story: a project opens an inbox, a stranger reports, the project answers, the stranger reads it. */
async function story(client: Client, route: Route) {
  const step = (text: string) =>
    console.log(`${((performance.now() - started) / 1000).toFixed(0)} s  ${text}`);
  const started = performance.now();

  const account = privateKeyToAccount(generatePrivateKey());
  const card = `data:application/json,${encodeURIComponent('{"name":"Routing report"}')}`;
  const agentId = await client.registerIdentity(account, card);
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
  const drop = async (to: `0x${string}`, message: Parameters<typeof seal>[1], returnKey: `0x${string}`) => {
    const { envelope } = await seal(to, message, returnKey);
    const landed = await client.drop(envelope, findStamp(DOOR, keccak256(envelope)));
    step(`${message.kind} landed as envelope ${landed.index}`);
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
  await drop(reporter.publicKey, { kind: "reply", body: "Received." }, inbox.key);
  await drop(inbox.key, { kind: "followup", body: "Thank you." }, reporter.publicKey);

  let answers = 0;
  for (let i = 0; i < REPEATS; i++) {
    answers = 0;
    for (const { envelope } of await client.envelopes()) if (await open(reporter, envelope)) answers++;
  }
  if (answers !== 1) throw new Error(`The reporter opened ${answers} envelopes instead of 1.`);
  step("the reporter read the answer");

  let ip = "";
  for (let i = 0; i < REPEATS; i++) ip = (await (await route.request("echo", ECHO)).text()).trim();
  return ip;
}

const setupStarted = performance.now();
const transport = await connectMixnet();
const setupMs = Math.round(performance.now() - setupStarted);
console.log(`Tunnel ready after ${(setupMs / 1000).toFixed(1)} s`);

phase = "app";
const mixed = party(transport);
let mixedIp = "";
for (let i = 0; i < STORIES; i++) mixedIp = await story(mixed.client, mixed.route);

phase = "baseline";
const direct = party(fetch);
let directIp = "";
for (let i = 0; i < STORIES; i++) directIp = await story(direct.client, direct.route);
if (mixedIp === directIp) throw new Error("The echo service saw the same address with and without Nym.");

const median = (values: number[]) => {
  const sorted = values.toSorted((a, b) => a - b);
  const middle = sorted.slice(Math.ceil(sorted.length / 2) - 1, Math.floor(sorted.length / 2) + 1);
  return Math.round(middle.reduce((sum, value) => sum + value, 0) / middle.length);
};
const timing = (traces: Trace[], flow: Flow) => {
  const ok = traces.filter((trace) => trace.flow === flow && trace.outcome === "ok").map((trace) => trace.ms);
  const failed = traces.filter((trace) => trace.flow === flow && trace.outcome === "failed").length;
  return { samples: ok.length, failed, medianMs: median(ok), minMs: Math.min(...ok), maxMs: Math.max(...ok) };
};
const flows = (Object.keys(FLOWS) as Flow[]).map((flow) => ({
  flow,
  label: FLOWS[flow].label,
  hosts: [...new Set(mixed.traces.filter((trace) => trace.flow === flow).map((trace) => trace.host))],
  mixnet: timing(mixed.traces, flow),
  direct: timing(direct.traces, flow),
}));
const appHosts = new Set(flows.flatMap((flow) => flow.hosts));
const leaks = [...sockets.setup.keys(), ...sockets.app.keys()].filter((host) => appHosts.has(host));
if (leaks.length) throw new Error(`These hosts were contacted directly: ${leaks.join(", ")}`);

const report = {
  createdAt: new Date().toISOString(),
  node: process.version,
  door: DOOR,
  relay: RELAY,
  setupMs,
  // 203.0.113.7 is a documentation address. The real one stays out of the repository.
  sourceIp: { mixnet: mixedIp, direct: "203.0.113.7", directIsRedacted: true, different: true },
  sockets: Object.fromEntries(
    Object.entries(sockets).map(([name, hosts]) => [name, Object.fromEntries(hosts)]),
  ),
  flows,
};
mkdirSync("docs", { recursive: true });
writeFileSync("docs/routing-report.json", `${JSON.stringify(report, null, 2)}\n`);

const seconds = (ms: number) => `${(ms / 1000).toFixed(1)} s`;
const list = (hosts: Map<string, number>) => [...hosts].map(([host, n]) => `- \`${host}\` (${n})`).join("\n");
writeFileSync(
  "docs/ROUTING-REPORT.md",
  `# Routing report

Generated by \`bun run report\` on ${report.createdAt.slice(0, 10)} with Node ${process.version}. Raw data: [routing-report.json](routing-report.json).

The script plays a whole story on BSC testnet, ${STORIES} times through Nym and then ${STORIES} times directly: a project registers and opens an inbox, a stranger reports, the project answers, the stranger reads the answer.

## 1. Network flows

Through the mixnet:

| Flow | Host |
| --- | --- |
${flows.map((flow) => `| ${flow.label} | ${flow.hosts.map((host) => `\`${host}\``).join(", ")} |`).join("\n")}

On the clearnet:

| Connection | Why | What it reveals |
| --- | --- | --- |
| \`validator.nymtech.net\` | The tunnel needs the map of the mixnet before it can use it. | That you use Nym |
| The Nym entry gateway, over a WebSocket | It carries the encrypted packets into the mixnet. | Your IP address and packet timing, not the destination |
| The web host, when the page loads | A browser has to fetch the page first. A local copy avoids it. | That you opened Underdoor |
| The relay's own link to \`bsc-testnet-rpc.publicnode.com\` | The relay is a server. It checks and posts transactions there. | Cloudflare's address, and sealed bytes that become public anyway |
| A project owner's wallet extension | Extensions run outside the page. Reporters never use one. | That the owner, who is public, signed |

## 2. Source IP

| Path | Address the echo service saw |
| --- | --- |
| Through Nym | \`${mixedIp}\` |
| Direct | \`203.0.113.7\` (a documentation address stands in for the real one) |

The script compares the real values and stops if they are equal.

## 3. Bypass check

Node reports each TCP socket it opens. These are all of them, by phase:

While the tunnel starts:

${list(sockets.setup)}

While the app runs through Nym:

${list(sockets.app) || "- none"}

In the direct run, for contrast:

${list(sockets.baseline)}

No app host appears in the first two lists. The script fails if one does.

In the browser, the content security policy refuses a direct request to any app host. The Routing page has a button that tries, and \`test/browser/app.test.ts\` checks the result.

## 4. Latency

Starting the tunnel took ${seconds(setupMs)}, once per session. Times are per request.

| Flow | Nym median | Nym range | Samples | Failed tries | Direct median |
| --- | --- | --- | --- | --- | --- |
${flows
  .map(
    ({ label, mixnet, direct }) =>
      `| ${label} | ${seconds(mixnet.medianMs)} | ${seconds(mixnet.minMs)} to ${seconds(mixnet.maxMs)} | ${mixnet.samples} | ${mixnet.failed} | ${seconds(direct.medianMs)} |`,
  )
  .join("\n")}

The first request to a host is slower, because Nym has to open a new connection to it.

A failed try is repeated through Nym, up to three times. It is never repeated directly.
`,
);
console.log("Wrote docs/ROUTING-REPORT.md");
process.exit(0);
