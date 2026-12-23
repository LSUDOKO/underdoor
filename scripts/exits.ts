/**
 * Builds src/core/exits.json: Nym exits that carried real requests to both BSC servers, MegaFuel and the echo service.
 *
 *   bun run exits            test a random sample and write the ones that pass
 *
 * Each exit runs in its own process, because a tunnel cannot be replaced once it has started.
 */
import { execFile } from "node:child_process";
import { writeFileSync } from "node:fs";
import { mixFetch, setupMixTunnel } from "@nymproject/mix-fetch";

const HOSTS = [
  "https://bsc-testnet-rpc.publicnode.com",
  "https://bsc-testnet-dataseed.bnbchain.org",
  "https://bsc-megafuel-testnet.nodereal.io",
  "https://api.ipify.org",
];
const SAMPLE = 24;
const ENOUGH = 8;
const AT_ONCE = 2;
const LIMIT_MS = 100_000;

type Node = {
  ed25519_identity_pubkey: string;
  performance: string;
  entry: { hostname: string | null } | null;
};
type Description = {
  description: {
    ip_packet_router: { address: string } | null;
    host_information: { keys: { ed25519: string } };
  };
};

async function probe(exit: string) {
  const started = Date.now();
  await setupMixTunnel({ preferredIpr: exit, connectTimeoutMs: 30_000 });
  const setup = Date.now() - started;
  const times: number[] = [];
  for (const host of [...HOSTS, ...HOSTS]) {
    const sent = Date.now();
    const response = await mixFetch(host, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: '{"jsonrpc":"2.0","id":1,"method":"eth_blockNumber","params":[]}',
      signal: AbortSignal.timeout(25_000),
    });
    await response.text();
    times.push(Date.now() - sent);
  }
  // Node keeps the tunnel's timers alive, so leave by hand.
  process.stdout.write(
    `\nRESULT ${JSON.stringify({ setup, first: Math.max(...times.slice(0, HOSTS.length)), later: Math.max(...times.slice(HOSTS.length)) })}\n`,
    () => process.exit(0),
  );
}

async function main() {
  const api = "https://validator.nymtech.net/api/v1";
  const [active, described] = (await Promise.all([
    fetch(`${api}/unstable/nym-nodes/skimmed/exit-gateways/active?no_legacy=true`).then((r) => r.json()),
    fetch(`${api}/nym-nodes/described?per_page=2000`).then((r) => r.json()),
  ])) as [{ nodes: { data: Node[] } }, { data: Description[] }];

  const good = new Set(
    active.nodes.data
      .filter((node) => Number(node.performance) >= 0.99 && node.entry?.hostname)
      .map((node) => node.ed25519_identity_pubkey),
  );
  const candidates = described.data
    .filter((node) => good.has(node.description.host_information.keys.ed25519))
    .flatMap((node) => node.description.ip_packet_router?.address ?? [])
    .sort(() => Math.random() - 0.5)
    .slice(0, SAMPLE);
  console.log(`${good.size} active exits score 0.99 or more. Testing ${candidates.length}.`);

  const passed: string[] = [];
  const queue = [...candidates];
  let tested = 0;
  const worker = async () => {
    for (let exit = queue.pop(); exit && passed.length < ENOUGH; exit = queue.pop()) {
      tested++;
      const address = exit;
      const out = await new Promise<string>((done) =>
        execFile(
          process.execPath,
          ["--experimental-strip-types", "--no-warnings", import.meta.filename, address],
          { timeout: LIMIT_MS, killSignal: "SIGKILL" },
          (error, stdout, stderr) =>
            done(
              error
                ? `${error.killed ? "too slow" : (/\w*Error: .*/.exec(stderr)?.[0] ?? "crashed")}`
                : stdout,
            ),
        ),
      );
      const result = /RESULT (.*)/.exec(out)?.[1];
      console.log(address.slice(0, 8), result ?? out.slice(0, 120));
      if (result && JSON.parse(result).later < 10_000) passed.push(address);
    }
  };
  await Promise.all(Array.from({ length: AT_ONCE }, worker));
  if (passed.length < 5) throw new Error(`Only ${passed.length} exits passed. The old list was kept.`);
  const list = { testedAt: new Date().toISOString().slice(0, 10), addresses: passed.sort() };
  writeFileSync(new URL("../src/core/exits.json", import.meta.url), `${JSON.stringify(list, null, 2)}\n`);
  console.log(`${passed.length} of ${tested} passed.`);
  process.exit(0);
}

const exit = process.argv[2];
await (exit ? probe(exit) : main());
