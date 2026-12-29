import { afterAll, beforeAll, expect, setDefaultTimeout, test } from "bun:test";
import * as v from "valibot";
import {
  type Abi,
  type Address,
  concat,
  createPublicClient,
  createWalletClient,
  getAddress,
  type Hex,
  hashTypedData,
  http,
  keccak256,
  toFunctionSelector,
  zeroAddress,
  zeroHash,
} from "viem";
import { generatePrivateKey, privateKeyToAccount } from "viem/accounts";
import { foundry } from "viem/chains";
import { perform } from "../src/agent/tasks.ts";
import { BAS, SCHEMA, SCHEMA_REGISTRY, schemaAbi } from "../src/core/badge.ts";
import { type Client, createClient, type Snapshot } from "../src/core/client.ts";
import { newCode, parseCode } from "../src/core/code.ts";
import { BACKUP } from "../src/core/config.ts";
import { type Door, openInboxTypedData } from "../src/core/door.ts";
import { commitmentOf, keysFrom, type Message, open, openCommitment, seal } from "../src/core/envelope.ts";
import { createRoute, SPONSOR } from "../src/core/route.ts";
import { findStamp, isStamped } from "../src/core/stamp.ts";
import { type Env, Payer } from "../src/relay/worker.ts";

/** Runs the real contract on a local chain, the real relay code and the real client. Only the mixnet is missing. */
const PORT = 8599;
const RPC = `http://127.0.0.1:${PORT}`;
const RELAY = "https://relay.test";
const deployer = privateKeyToAccount("0xac0974bec39a17e36ba4a6b4d238ff944bacb478cbed5efcae784d7bf4f2ff80");
const owner = privateKeyToAccount(generatePrivateKey());

// When a test runs out of time, Bun also kills the local chain, and every later test fails with it.
setDefaultTimeout(60_000);

const keysOfCode = (code: string) => keysFrom(parseCode(code) ?? new Uint8Array());

let chain: ReturnType<typeof Bun.spawn>;
let door: Door;
let env: Env;
/** What Cloudflare keeps for the relay. A second `Payer` on the same map is the relay after a restart. */
const kept = new Map<string, unknown>();
const memory = (map: Map<string, unknown>) => ({
  storage: {
    kv: {
      get: (key: string) => map.get(key),
      put: (key: string, value: unknown) => void map.set(key, value),
    },
  },
});
let relay: Payer;

const reader = createPublicClient({ chain: foundry, transport: http(RPC), pollingInterval: 50 });
const wallet = createWalletClient({ account: deployer, chain: foundry, transport: http(RPC) });

async function deploy(artifact: string, args: unknown[]): Promise<Address> {
  const { abi, bytecode }: { abi: Abi; bytecode: { object: Hex } } = await Bun.file(
    `contracts/out/${artifact}.json`,
  ).json();
  const hash = await wallet.deployContract({ abi, bytecode: bytecode.object, args });
  const { contractAddress } = await reader.waitForTransactionReceipt({ hash });
  if (!contractAddress) throw new Error(`${artifact} was not deployed`);
  return getAddress(contractAddress);
}

function client(
  options: {
    rpc?: readonly string[];
    tamper?: (url: string, response: Response, init?: RequestInit) => Promise<Response>;
    atBlock?: (url: string) => string;
    /** Return false to keep the request from reaching the relay. */
    beforeRelay?: () => boolean;
    /** MegaFuel turns everything down unless a test gives it a policy. */
    sponsored?: boolean;
    snapshot?: Snapshot;
  } = {},
): Client {
  const { rpc = [RPC], tamper, atBlock, beforeRelay, sponsored = false, snapshot } = options;
  const transport = async (url: string, init?: RequestInit) => {
    let response: Response;
    if (url.startsWith(RELAY)) {
      response = beforeRelay?.() === false ? new Response() : await relay.fetch(new Request(url, init));
    } else if (url === SPONSOR && !sponsored) {
      response = Response.json({ error: { message: "can not found a matching policy" } });
    } else {
      const body = atBlock ? `${init?.body}`.replace('"latest"', `"${atBlock(url)}"`) : init?.body;
      response = await fetch(url === SPONSOR ? RPC : url.replace("other.test", "127.0.0.1"), {
        ...init,
        body: body ?? null,
      });
    }
    return tamper ? tamper(url, response, init) : response;
  };
  return createClient({
    route: createRoute({ relays: [RELAY], rpc, transport }),
    door,
    rpc,
    ...(snapshot && { snapshot }),
  });
}

const stampFor = (id: Hex) => findStamp(door, id);

async function drop(c: Client, envelope: Hex) {
  return c.drop(envelope, findStamp(door, keccak256(envelope)));
}

beforeAll(async () => {
  chain = Bun.spawn(["anvil", "--port", `${PORT}`, "--silent", "--base-fee", "0", "--gas-price", "0"], {
    stdout: "ignore",
    stderr: "ignore",
  });
  for (let i = 0; i < 50; i++) {
    if (await reader.getChainId().catch(() => null)) break;
    await Bun.sleep(100);
  }
  const registry = await deploy("Underdoor.t.sol/Agents", []);
  const address = await deploy("Underdoor.sol/Underdoor", [registry, 8n]);
  door = { address, chainId: foundry.id, stampBits: 8 };
  env = {
    RELAY_KEY: "0x59c6995e998f97a5a0044966f0945389dc9e86dae88c7a8412f4603b6b78690d",
    DOOR: address,
    STAMP_BITS: "8",
    RPC_URL: RPC,
    CHAIN_ID: `${foundry.id}`,
  };
  relay = new Payer(memory(kept), env);
  const { contracts } = await Bun.file("test/fixtures/bas.json").json();
  for (const [at, code] of Object.entries(contracts))
    await reader.request({ method: "anvil_setCode", params: [at, code] } as never);
  await reader.waitForTransactionReceipt({
    hash: await wallet.writeContract({
      address: SCHEMA_REGISTRY,
      abi: schemaAbi,
      functionName: "register",
      args: [SCHEMA, zeroAddress, false],
    }),
  });
});
afterAll(() => chain.kill());

const newVault = () => deploy("Underdoor.t.sol/OwnedProject", [owner.address]);
const keysOf = (n: number) => keysFrom(new Uint8Array(32).fill(n));
const reply = (body: string) => ({ kind: "reply", body }) as const;
const openFor = async (target: Address, key: Hex) =>
  client().openInbox(owner, { target, agentId: 0n, key, name: "Vault" }, stampFor);
const post = (path: string, body: unknown) =>
  relay.fetch(new Request(`${RELAY}${path}`, { method: "POST", body: JSON.stringify(body) }));
const relayBalance = () => reader.getBalance({ address: privateKeyToAccount(env.RELAY_KEY).address });

/** A second server under another name, whose answers the test can change. */
const withLiar = (lie: (request: string, answer: string) => string) =>
  client({
    rpc: [RPC, `http://other.test:${PORT}`],
    tamper: async (url, response, init) =>
      url.includes("other.test") ? new Response(lie(`${init?.body}`, await response.text())) : response,
  });

test("a report reaches the project, and the answer reaches the reporter", async () => {
  const vault = await newVault();
  const project = await keysOf(1);
  const reporter = await keysFrom(new Uint8Array(20).fill(2));
  await openFor(vault, project.publicKey);

  const c = client();
  const inbox = (await c.directory()).find((entry) => entry.target === vault);
  expect(inbox).toMatchObject({ name: "Vault", owner: owner.address, key: project.publicKey });

  const report: Message = {
    kind: "report",
    target: vault,
    agentId: "0",
    severity: "critical",
    title: "Anyone can drain the vault",
    body: "withdraw() never checks msg.sender",
  };
  const sent = await seal(inbox?.key ?? "0x", report, reporter.publicKey);
  const landed = await drop(c, sent.envelope);
  const stored = (await client().envelopes())[landed.index];
  const received = await open(project, stored?.envelope ?? "0x");
  expect(received?.message).toEqual(report);

  const answer = await seal(received?.returnKey ?? "0x", reply("Fixed in v2. Thank you."), project.publicKey);
  await drop(c, answer.envelope);
  const opened = await Promise.all((await c.envelopes()).map((e) => open(reporter, e.envelope)));
  expect(opened.flatMap((o) => o ?? [])).toMatchObject([
    { message: reply("Fixed in v2. Thank you."), returnKey: project.publicKey },
  ]);

  const proven = await openCommitment(commitmentOf(stored?.envelope ?? "0x"), sent.opening);
  expect(proven?.message).toEqual(report);
});

test("an empty account drops an envelope when MegaFuel pays, and the relay is not asked", async () => {
  let asked = 0;
  const c = client({ sponsored: true, beforeRelay: () => ++asked < 0 });
  const senders = new Set<Address>();
  for (const text of ["one", "two"]) {
    const { envelope } = await seal((await keysOf(20)).publicKey, reply(text), zeroHash);
    const before = await relayBalance();
    expect((await drop(c, envelope)).envelope).toBe(envelope);
    expect(await relayBalance()).toBe(before);
    const [tx] = (await reader.getBlock({ includeTransactions: true })).transactions;
    expect(tx).toMatchObject({ gasPrice: 0n, nonce: 0, to: door.address.toLowerCase() });
    senders.add(tx?.from ?? "0x");
  }
  expect(senders.size).toBe(2);
  expect(asked).toBe(0);
});

test("sending an envelope again repeats the transaction instead of paying for a new one", async () => {
  const sent: string[] = [];
  const c = client({
    sponsored: true,
    beforeRelay: () => false,
    tamper: async (url, response, init) => {
      if (url === SPONSOR) sent.push(`${init?.body}`);
      return response;
    },
  });
  const { envelope } = await seal((await keysOf(21)).publicKey, reply("twice"), zeroHash);
  await drop(c, envelope);
  await drop(c, envelope);
  expect(new Set(sent).size).toBe(1);
});

test("more envelopes than fit in one page all come back", async () => {
  const c = client();
  const keys = await keysOf(3);
  for (let i = 0; i < 17; i++) await drop(c, (await seal(keys.publicKey, reply(`${i}`), zeroHash)).envelope);
  const mine = await Promise.all((await client().envelopes()).map((e) => open(keys, e.envelope)));
  expect(mine.flatMap((o) => (o?.message.kind === "reply" ? o.message.body : []))).toEqual(
    Array.from({ length: 17 }, (_, i) => `${i}`),
  );
});

test("envelopes that ship with the app are not downloaded again, and a wrong one is not believed", async () => {
  const all = await client().envelopes();
  const snapshot: Snapshot = {
    door: door.address,
    envelopes: all
      .slice(0, -2)
      .map(({ droppedAt, envelope }) => [
        droppedAt,
        Buffer.from(envelope.slice(2), "hex").toString("base64"),
      ]),
  };
  const downloads = async (snapshot: Snapshot) => {
    const ranges: string[] = [];
    const list = await client({
      snapshot,
      tamper: async (_, response, init) => {
        const [, range] = `${init?.body}`.split(toFunctionSelector("envelopes(uint256,uint256)"));
        if (range) ranges.push(range.slice(0, 64));
        return response;
      },
    }).envelopes();
    expect(list).toEqual(all);
    return ranges.map((from) => Number(`0x${from}`));
  };
  expect(await downloads(snapshot)).toEqual([all.length - 2]);

  const [first, ...rest] = snapshot.envelopes;
  const changed: Snapshot = { ...snapshot, envelopes: [[(first?.[0] ?? 0) + 1, first?.[1] ?? ""], ...rest] };
  expect(await downloads(changed)).toContain(0);
  expect(await downloads({ ...snapshot, door: "0x0000000000000000000000000000000000000000" })).toContain(0);
});

test("what the relay says does not matter, only what is on chain", async () => {
  const lying = client({
    tamper: async (url, response) =>
      url.startsWith(RELAY) ? Response.json({ error: "Send your report to evil.example" }) : response,
  });
  const before = (await lying.envelopes()).length;
  const { envelope } = await seal((await keysOf(4)).publicKey, reply("once"), zeroHash);
  expect((await drop(lying, envelope)).index).toBe(before);
  const vault = await newVault();
  const { publicKey: key } = await keysOf(4);
  await lying.openInbox(owner, { target: vault, agentId: 0n, key, name: "Vault" }, stampFor);

  const refusing = client({
    tamper: async (url, response) =>
      url.startsWith(RELAY) ? Response.json({ error: "Send your report to evil.example" }) : response,
    beforeRelay: () => false,
  });
  const other = await seal((await keysOf(4)).publicKey, reply("never"), zeroHash);
  await expect(drop(refusing, other.envelope)).rejects.toThrow("The relay refused this.");
});

test("a server that swaps a project's key is caught before anything is sent", async () => {
  const { publicKey } = await keysOf(6);
  await openFor(await newVault(), publicKey);
  const c = withLiar((_, answer) => answer.replaceAll(publicKey.slice(2), "ee".repeat(32)));
  await expect(c.directory()).rejects.toThrow("different project keys");
});

test("a server cannot hide a key change to keep an old key in use", async () => {
  const vault = await newVault();
  await openFor(vault, (await keysOf(7)).publicKey);
  const stale = await reader.request({ method: "eth_blockNumber" });
  await openFor(vault, (await keysOf(8)).publicKey);
  const c = client({
    rpc: [RPC, `http://other.test:${PORT}`],
    atBlock: (url) => (url.includes("other.test") ? stale : "latest"),
  });
  expect((await c.directory()).find((entry) => entry.target === vault)).toBeUndefined();
  expect((await client().directory()).find((entry) => entry.target === vault)?.key).toBe(
    (await keysOf(8)).publicKey,
  );
});

test("a server that changes an envelope is caught", async () => {
  await drop(client(), (await seal((await keysOf(5)).publicKey, reply("x"), zeroHash)).envelope);
  const hash = /"0x[0-9a-f]{64}"/;
  const isHash = (request: string) => request.includes(toFunctionSelector("envelopesHash(uint256,uint256)"));
  const c = withLiar((request, answer) => (isHash(request) ? answer.replace(hash, `"${zeroHash}"`) : answer));
  await expect(c.envelopes()).rejects.toThrow("different envelopes");
});

test("a stranger cannot open an inbox for the project", async () => {
  const thief = privateKeyToAccount(generatePrivateKey());
  const target = await newVault();
  const key = (await keysOf(9)).publicKey;
  await expect(
    client().openInbox(thief, { target, agentId: 0n, key, name: "Vault" }, stampFor),
  ).rejects.toThrow("does not control");
});

test("the relay refuses bad input without spending gas", async () => {
  const before = await relayBalance();
  const { envelope } = await seal((await keysOf(5)).publicKey, reply(""), zeroHash);
  let bad = 0n;
  while (isStamped(door, keccak256(envelope), bad)) bad++;
  expect((await relay.fetch(new Request(`${RELAY}/drop`, { method: "POST", body: "{" }))).status).toBe(400);
  expect((await post("/drop", { envelope: "0x00", stamp: "0" })).status).toBe(400);
  expect(await (await post("/drop", { envelope, stamp: `${bad}` })).json()).toEqual({ error: "BadStamp" });
  expect((await post("/drop", "x".repeat(20_000))).status).toBe(413);
  expect((await post("/other", {})).status).toBe(404);
  expect(await relayBalance()).toBe(before);
});

test("one stamp pays for one inbox, and a costly wallet contract gets nothing", async () => {
  const attempt = async (contract: string) => {
    const target = await deploy(`Attackers.sol/${contract}`, []);
    const opening = { target, agentId: 0n, key: zeroHash, name: "x", owner: target, deadline: 2n ** 40n };
    const stamp = stampFor(hashTypedData(openInboxTypedData(door, { ...opening, nonce: 0n })));
    return {
      ...opening,
      agentId: "0",
      deadline: `${opening.deadline}`,
      nonce: "0",
      stamp: `${stamp}`,
      signature: "0x00",
    };
  };
  const spent = async (work: () => Promise<unknown>) => {
    const before = await relayBalance();
    await work();
    await reader.request({ method: "evm_mine" } as never);
    return before - (await relayBalance());
  };

  const body = await attempt("SaysYes");
  expect(await spent(() => post("/inbox", body))).toBeGreaterThan(0n);
  expect(await spent(() => post("/inbox", body))).toBe(0n);
  expect(await spent(() => post("/inbox", { ...body, signature: "0x01" }))).toBe(0n);

  const twoFaced = await attempt("FailsOnChain");
  expect(await spent(() => post("/inbox", twoFaced))).toBeGreaterThan(0n);
  expect(await spent(() => post("/inbox", { ...twoFaced, signature: "0x01" }))).toBe(0n);

  relay = new Payer(memory(kept), env);
  expect(await spent(() => post("/inbox", { ...twoFaced, signature: "0x01" }))).toBe(0n);

  const costly = await attempt("BurnsGas");
  expect(await spent(() => post("/inbox", costly))).toBe(0n);
});

test("a project confirms a report in public, and only the salt says which one", async () => {
  const target = await newVault();
  const reporter = await keysOf(30);
  const c = client();
  const { envelope } = await drop(c, (await seal(reporter.publicKey, reply("bug"), zeroHash)).envelope);
  const other = await drop(c, (await seal(reporter.publicKey, reply("other"), zeroHash)).envelope);
  const commitment = commitmentOf(envelope);
  const signed = await c.signBadge(owner, { target, agentId: 0n, commitment }, stampFor);
  const key = await c.publishBadge(signed);
  expect(await c.publishBadge(signed)).toEqual(key);

  expect(await client().checkBadge(commitment, key)).toMatchObject({ target, attester: owner.address });
  await expect(c.checkBadge(commitmentOf(other.envelope), key)).rejects.toThrow("no such badge");
  await expect(c.checkBadge(commitment, { ...key, salt: zeroHash })).rejects.toThrow("no such badge");
  const stored = await reader.request({
    method: "eth_call",
    params: [{ to: BAS, data: concat([toFunctionSelector("getAttestation(bytes32)"), key.uid]) }, "latest"],
  });
  expect(stored).not.toContain(commitment.slice(2));

  const thief = privateKeyToAccount(generatePrivateKey());
  const before = await relayBalance();
  const forged = await c.signBadge(thief, { target, agentId: 0n, commitment }, stampFor);
  await expect(c.publishBadge(forged)).rejects.toThrow("does not control");
  expect(await relayBalance()).toBe(before);
});

test("an agent finds a project, reports to it, and both sides talk", async () => {
  const target = await newVault();
  const inboxCode = newCode();
  const returnCode = newCode();
  const { publicKey } = await keysOfCode(inboxCode);
  await client().openInbox(owner, { target, agentId: 0n, key: publicKey, name: "Agent vault" }, stampFor);

  expect(await perform(client(), { kind: "find", search: target.toLowerCase() })).toMatchObject([
    { project: target, name: "Agent vault" },
  ]);
  const report = { severity: "high", title: "Open door", body: "Anyone can call it." } as const;
  const sent = await perform(client(), { kind: "report", project: target, returnCode, ...report });
  const { envelope } = v.parse(v.object({ envelope: v.number() }), sent);
  expect(await perform(client(), { kind: "read", code: inboxCode })).toMatchObject([{ envelope, ...report }]);

  await perform(client(), { kind: "answer", code: inboxCode, envelope, text: "Fixed." });
  const answers = await perform(client(), { kind: "read", code: returnCode });
  expect(answers).toMatchObject([{ kind: "reply", body: "Fixed." }]);
  const [first] = v.parse(v.array(v.object({ envelope: v.number() })), answers);
  await perform(client(), {
    kind: "answer",
    code: returnCode,
    envelope: first?.envelope ?? -1,
    text: "Yes.",
  });
  expect(await perform(client(), { kind: "read", code: inboxCode })).toMatchObject([
    report,
    { kind: "followup", body: "Yes." },
  ]);

  const stranger = { kind: "answer", code: newCode(), envelope, text: "Hi" } as const;
  await expect(perform(client(), stranger)).rejects.toThrow("Nothing was sent.");
  const closed = { kind: "report", project: await newVault(), returnCode, ...report } as const;
  await expect(perform(client(), closed)).rejects.toThrow("no open inbox");
});

test("when relays are down or lie, the next one posts the report, the inbox and the badge", async () => {
  const backup = Bun.spawn(["bun", "src/relay/serve.ts"], {
    env: {
      ...process.env,
      RELAY_KEY: "0x5de4111afa1a4b94908f83103eb1f1706367c2e68ca870fc3fb9a804cdab365a",
      PORT: "8597",
      MEMORY: ":memory:",
      DOOR: door.address,
      STAMP_BITS: `${door.stampBits}`,
      RPC_URL: RPC,
      CHAIN_ID: `${door.chainId}`,
    },
    stdout: "pipe",
  });
  try {
    await backup.stdout.getReader().read();
    const asked = new Set<string>();
    const relays = ["https://down.test", "https://liar.test", "http://127.0.0.1:8597"];
    const transport = async (url: string, init?: RequestInit) => {
      asked.add(new URL(url).origin);
      if (url.startsWith("https://down.test")) throw new Error("Nobody is here.");
      if (url === "https://liar.test/drop") return Response.json({ ok: true, tx: zeroHash });
      if (url.startsWith("https://liar.test")) return Response.json({ error: "Expired" });
      if (url === SPONSOR) return Response.json({ error: { message: "no policy" } });
      return fetch(url, init);
    };
    const c = createClient({ route: createRoute({ relays, rpc: [RPC], transport }), door, rpc: [RPC] });
    const target = await newVault();
    const { publicKey } = await keysOf(41);
    await c.openInbox(owner, { target, agentId: 0n, key: publicKey, name: "Backup" }, stampFor);
    const { envelope } = await drop(c, (await seal(publicKey, reply("late"), zeroHash)).envelope);
    const commitment = commitmentOf(envelope);
    const key = await c.publishBadge(await c.signBadge(owner, { target, agentId: 0n, commitment }, stampFor));
    expect(await c.checkBadge(commitment, key)).toMatchObject({ target });
    expect([...asked]).toEqual(expect.arrayContaining(relays));
  } finally {
    backup.kill();
  }
});

test("two reports sent in the same moment both land", async () => {
  // Public servers share the load, and one that has not heard of the last transaction gives its number out again.
  let first: string | undefined;
  const behind = Bun.serve({
    port: 0,
    async fetch(request) {
      const body = await request.text();
      const answer = await (await fetch(RPC, { method: "POST", body, headers: request.headers })).text();
      if (!body.includes("eth_getTransactionCount")) return new Response(answer);
      first ??= answer;
      const { id } = JSON.parse(body);
      return Response.json({ ...JSON.parse(first), id });
    },
  });
  relay = new Payer(memory(new Map()), { ...env, RPC_URL: behind.url.href });
  const { publicKey } = await keysOf(12);
  const reports = await Promise.all(
    ["one", "two", "three"].map((text) => seal(publicKey, reply(text), zeroHash)),
  );
  const landed = await Promise.all(reports.map(({ envelope }) => drop(client(), envelope)));
  expect(new Set(landed.map(({ index }) => index)).size).toBe(3);
  relay = new Payer(memory(kept), env);
  await behind.stop(true);
});

test("requests that only wait on the chain do not hold up a report", async () => {
  const slowToAnswer = Bun.serve({
    port: 0,
    async fetch(request) {
      const body = await request.text();
      if (
        body.includes(
          toFunctionSelector(
            "openInbox((address,uint256,bytes32,string,address,uint256),uint256,bytes)",
          ).slice(2),
        )
      )
        await Bun.sleep(3_000);
      return fetch(RPC, { method: "POST", body, headers: request.headers });
    },
  });
  relay = new Payer(memory(new Map()), { ...env, RPC_URL: slowToAnswer.url.href });
  const opening = { target: owner.address, key: zeroHash, name: "x", owner: owner.address };
  const typed = openInboxTypedData(door, { ...opening, agentId: 0n, deadline: 1n, nonce: 0n });
  const junk = {
    ...opening,
    agentId: "0",
    deadline: "1",
    nonce: "0",
    stamp: `${stampFor(hashTypedData(typed))}`,
    signature: "0x00",
  };
  expect(await (await post("/inbox", { ...junk, nonce: "1", stamp: "0" })).json()).toEqual({
    error: "BadStamp",
  });
  let junkAnswered = false;
  const waiting = post("/inbox", junk).then(() => {
    junkAnswered = true;
  });
  const { envelope } = await seal((await keysOf(14)).publicKey, reply("quick"), zeroHash);
  const stamp = `${stampFor(keccak256(envelope))}`;
  expect(await (await post("/drop", { envelope, stamp })).json()).toMatchObject({ ok: true });
  expect(junkAnswered).toBe(false);
  await waiting;
  relay = new Payer(memory(kept), env);
  await slowToAnswer.stop(true);
});

test("a report that takes long to get into a block is not called lost", async () => {
  const automine = (on: boolean) => reader.request({ method: "evm_setAutomine", params: [on] } as never);
  const { envelope } = await seal((await keysOf(13)).publicKey, reply("slow"), zeroHash);
  await automine(false);
  const mined = Bun.sleep(17_000).then(() => automine(true));
  const landed = drop(client(), envelope);
  await mined;
  await reader.request({ method: "evm_mine" } as never);
  expect((await landed).envelope).toBe(envelope);
});

test("an RPC error counts as a failed request", async () => {
  const outcomes: string[] = [];
  const answers = [{ error: { message: "header not found" } }, { result: "0x1" }];
  const route = createRoute({
    relays: [RELAY],
    transport: async () => Response.json(answers.shift()),
    onTrace: ({ outcome }) => outcomes.push(outcome),
  });
  const url = "https://bsc-testnet-rpc.publicnode.com";
  expect(await (await route.request("directory", url)).json()).toHaveProperty("error");
  await route.request("directory", url);
  expect(outcomes).toEqual(["failed", "ok"]);
});

test("a flow cannot reach a host it does not list", async () => {
  const seen: string[] = [];
  const route = createRoute({
    relays: [RELAY],
    transport: async (url) => {
      seen.push(url);
      return Response.json({});
    },
  });
  await expect(route.request("drop", "https://bsc-testnet-rpc.publicnode.com")).rejects.toThrow(
    "may not reach",
  );
  await expect(route.request("directory", `${RELAY}/drop`)).rejects.toThrow("may not reach");
  expect(seen).toEqual([]);
});

test("when the transport fails, the request fails and nothing else is tried", async () => {
  const hosts = new Set<string>();
  const route = createRoute({
    relays: [RELAY],
    transport: async (url) => {
      hosts.add(new URL(url).host);
      throw new Error("mixnet down");
    },
  });
  await expect(route.request("dropByRelay", `${RELAY}/drop`)).rejects.toThrow("mixnet down");
  await Bun.sleep(20);
  expect([...hosts]).toEqual(["relay.test"]);
});

test("backup readiness requires a funded payer, matching chain and deployed door", async () => {
  const check = async (overrides: Partial<Env>) => {
    const payer = new Payer(memory(new Map()), { ...env, ...overrides });
    const answer = await payer.fetch(new Request(`${BACKUP}/ready`));
    expect(answer.headers.get("cache-control")).toBe("no-store");
    return (await answer.json()).ready;
  };
  expect(await check({})).toBe(true);
  expect(await check({ CHAIN_ID: "97" })).toBe(false);
  expect(await check({ DOOR: zeroAddress })).toBe(false);
  expect(await check({ RELAY_KEY: generatePrivateKey() })).toBe(false);
});

test("standby receives no payload until its readiness check matches the chain and contract", async () => {
  const { publicKey } = await keysOf(51);
  const { envelope } = await seal(publicKey, reply("standby"), zeroHash);
  const sent: string[] = [];
  for (const state of [
    { ready: false, chainId: door.chainId, door: door.address },
    { ready: true, chainId: 97, door: door.address },
    { ready: true, chainId: door.chainId, door: zeroAddress },
    { ready: true, chainId: door.chainId, door: door.address },
  ]) {
    const route = createRoute({
      relays: [BACKUP],
      rpc: [RPC],
      transport: async (url, init) => {
        if (url === RPC) return fetch(url, init);
        if (url === `${BACKUP}/ready`) {
          expect(init?.body).toBeUndefined();
          return Response.json(state);
        }
        sent.push(url);
        return relay.fetch(new Request(url, init));
      },
    });
    const c = createClient({ route, door, rpc: [RPC] });
    const result = c.drop(envelope, stampFor(keccak256(envelope)), "relay");
    if (state.ready && state.chainId === door.chainId && state.door === door.address)
      expect((await result).envelope).toBe(envelope);
    else {
      await expect(result).rejects.toThrow();
      expect(sent).toHaveLength(0);
    }
  }
  expect(sent).toEqual([`${BACKUP}/drop`]);
});
