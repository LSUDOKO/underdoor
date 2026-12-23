import { afterAll, beforeAll, expect, test } from "bun:test";
import {
  type Abi,
  type Address,
  createPublicClient,
  createWalletClient,
  getAddress,
  type Hex,
  http,
  keccak256,
  zeroHash,
} from "viem";
import { generatePrivateKey, privateKeyToAccount } from "viem/accounts";
import { foundry } from "viem/chains";
import { type Client, createClient } from "../src/core/client.ts";
import type { Door } from "../src/core/door.ts";
import { commitmentOf, keysFrom, type Message, open, openCommitment, seal } from "../src/core/envelope.ts";
import { createRoute, type Trace } from "../src/core/route.ts";
import { findStamp } from "../src/core/stamp.ts";
import { type Env, handle } from "../src/relay/worker.ts";

/** Runs the real contract on a local chain, the real relay code and the real client. Only the mixnet is missing. */
const PORT = 8599;
const RPC = `http://127.0.0.1:${PORT}`;
const RELAY = "https://relay.test";
const deployer = privateKeyToAccount("0xac0974bec39a17e36ba4a6b4d238ff944bacb478cbed5efcae784d7bf4f2ff80");
const owner = privateKeyToAccount(generatePrivateKey());

let chain: ReturnType<typeof Bun.spawn>;
let door: Door;
let env: Env;
const traces: Trace[] = [];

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
  options: { rpc?: readonly string[]; tamper?: (url: string, r: Response) => Promise<Response> } = {},
): Client {
  const rpc = options.rpc ?? [RPC];
  const route = createRoute({
    relay: RELAY,
    rpc,
    onTrace: (trace) => traces.push(trace),
    transport: async (url, init) => {
      const response = url.startsWith(RELAY)
        ? await handle(new Request(url, init), env)
        : await fetch(url.replace("other.test", "127.0.0.1"), init);
      return options.tamper ? options.tamper(url, response) : response;
    },
  });
  return createClient({ route, door, rpc });
}

const stampFor = (id: Hex) => findStamp(door, id);

async function drop(c: Client, envelope: Hex) {
  return c.drop(envelope, findStamp(door, keccak256(envelope)));
}

async function readAll(c: Client) {
  const all = [];
  for await (const page of c.envelopes()) all.push(...page);
  return all;
}

beforeAll(async () => {
  chain = Bun.spawn(["anvil", "--port", `${PORT}`, "--silent"], { stdout: "ignore", stderr: "ignore" });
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
});
afterAll(() => chain.kill());

test("a report reaches the project, and the answer reaches the reporter", async () => {
  const vault = await deploy("Underdoor.t.sol/OwnedProject", [owner.address]);
  const inboxKeys = await keysFrom(new Uint8Array(32).fill(1));
  const reporterKeys = await keysFrom(new Uint8Array(20).fill(2));
  const c = client();

  await c.openInbox(owner, { target: vault, agentId: 0n, key: inboxKeys.publicKey, name: "Vault" }, stampFor);
  const [inbox] = await c.directory();
  expect(inbox).toMatchObject({ target: vault, name: "Vault", owner: owner.address });

  const report: Message = {
    kind: "report",
    target: vault,
    agentId: "0",
    severity: "critical",
    title: "Anyone can drain the vault",
    body: "withdraw() never checks msg.sender",
    replyKey: reporterKeys.publicKey,
  };
  const sent = await seal(inbox?.key ?? "0x", report);
  const landed = await drop(c, sent.envelope);
  expect(await c.find(sent.envelope)).toEqual(landed);

  const stored = (await readAll(c)).at(landed.index);
  const received = await open(inboxKeys, stored?.envelope ?? "0x");
  expect(received?.message).toEqual(report);

  const answer = await seal(reporterKeys.publicKey, {
    kind: "reply",
    inboxKey: zeroHash,
    body: "Fixed in v2. Thank you.",
  });
  await drop(c, answer.envelope);
  const opened = await Promise.all((await readAll(c)).map((e) => open(reporterKeys, e.envelope)));
  expect(opened.filter(Boolean).map((o) => o?.message)).toEqual([
    { kind: "reply", inboxKey: zeroHash, body: "Fixed in v2. Thank you." },
  ]);

  expect(openCommitment(commitmentOf(stored?.envelope ?? "0x"), sent.opening)?.message).toEqual(report);
});

test("more envelopes than fit in one page all come back", async () => {
  const c = client();
  const keys = await keysFrom(new Uint8Array(32).fill(3));
  for (let i = 0; i < 9; i++)
    await drop(c, (await seal(keys.publicKey, { kind: "reply", inboxKey: zeroHash, body: `${i}` })).envelope);
  const mine = await Promise.all((await readAll(c)).map((e) => open(keys, e.envelope)));
  expect(mine.filter(Boolean).map((o) => o?.message.body)).toEqual([..."012345678"]);
});

test("a repeat after a lost answer still counts as sent once", async () => {
  const keys = await keysFrom(new Uint8Array(32).fill(4));
  let lost = false;
  const flaky = client({
    tamper: async (url, response) => {
      if (url.startsWith(RELAY) && !lost) {
        lost = true;
        throw new Error("connection lost");
      }
      return response;
    },
  });
  const before = (await readAll(flaky)).length;
  const { envelope } = await seal(keys.publicKey, { kind: "reply", inboxKey: zeroHash, body: "once" });
  await drop(flaky, envelope);
  expect(lost).toBe(true);
  expect((await readAll(flaky)).length).toBe(before + 1);
});

test("a server that swaps a project's key is caught before anything is sent", async () => {
  const vault = await deploy("Underdoor.t.sol/OwnedProject", [owner.address]);
  const { publicKey } = await keysFrom(new Uint8Array(32).fill(6));
  await client().openInbox(owner, { target: vault, agentId: 0n, key: publicKey, name: "Vault" }, stampFor);
  const evil = "ee".repeat(32);
  const real = publicKey.slice(2);
  const c = client({
    rpc: [RPC, `http://other.test:${PORT}`],
    tamper: async (url, response) =>
      url.includes("other.test") ? new Response((await response.text()).replaceAll(real, evil)) : response,
  });
  await expect(c.directory()).rejects.toThrow("different project keys");
});

test("a stranger cannot open an inbox for the project", async () => {
  const thief = privateKeyToAccount(generatePrivateKey());
  const vault = await deploy("Underdoor.t.sol/OwnedProject", [owner.address]);
  const key = (await keysFrom(new Uint8Array(32).fill(9))).publicKey;
  await expect(
    client().openInbox(thief, { target: vault, agentId: 0n, key, name: "Vault" }, stampFor),
  ).rejects.toThrow("does not control");
});

test("the relay refuses bad input without spending gas", async () => {
  const post = (path: string, body: string) =>
    handle(new Request(`${RELAY}${path}`, { method: "POST", body }), env);
  const relayAddress = privateKeyToAccount(env.RELAY_KEY).address;
  const before = await reader.getBalance({ address: relayAddress });
  const { envelope } = await seal((await keysFrom(new Uint8Array(32).fill(5))).publicKey, {
    kind: "reply",
    inboxKey: zeroHash,
    body: "",
  });
  let bad = 0n;
  while (findStamp(door, keccak256(envelope)) === bad) bad++;
  expect((await post("/drop", "{")).status).toBe(400);
  expect((await post("/drop", JSON.stringify({ envelope: "0x00", stamp: "0" }))).status).toBe(400);
  expect((await post("/drop", JSON.stringify({ envelope, stamp: `${bad}` }))).status).toBe(400);
  expect((await post("/drop", "x".repeat(20_000))).status).toBe(413);
  const inbox = {
    target: door.address,
    agentId: "0",
    key: zeroHash,
    name: "x",
    owner: owner.address,
    signature: envelope,
  };
  expect(await (await post("/inbox", JSON.stringify({ ...inbox, stamp: `${bad}` }))).json()).toEqual({
    error: "The stamp is not valid.",
  });
  expect((await post("/other", "{}")).status).toBe(404);
  expect(await reader.getBalance({ address: relayAddress })).toBe(before);
});

test("a flow cannot reach a host it does not list", async () => {
  const seen: string[] = [];
  const route = createRoute({
    relay: RELAY,
    transport: async (url) => {
      seen.push(url);
      return new Response();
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
    relay: RELAY,
    transport: async (url) => {
      hosts.add(new URL(url).host);
      throw new Error("mixnet down");
    },
  });
  await expect(route.request("drop", `${RELAY}/drop`)).rejects.toThrow("mixnet down");
  await Bun.sleep(20);
  expect([...hosts]).toEqual(["relay.test"]);
});
