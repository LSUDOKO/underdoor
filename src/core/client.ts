import * as v from "valibot";
import {
  type Address,
  decodeErrorResult,
  decodeFunctionResult,
  encodeFunctionData,
  type Hex,
  hexToBigInt,
  isAddressEqual,
  isHex,
  keccak256,
  numberToHex,
  zeroHash,
} from "viem";
import type { PrivateKeyAccount } from "viem/accounts";
import {
  type Door,
  doorAbi,
  IDENTITY_REGISTRY,
  type Inbox,
  openInboxTypedData,
  registryAbi,
  type Subject,
  sameSubject,
} from "./door.ts";
import { type Flow, type Route, RPC_HOSTS, SPONSOR } from "./route.ts";

const PAGE = 8;

const HexString = v.custom<Hex>((x) => isHex(x), "expected hex");
const RpcReply = v.union([
  v.object({ result: v.unknown() }),
  v.object({ error: v.object({ message: v.string(), data: v.optional(v.unknown()) }) }),
]);
const RelayReply = v.union([v.object({ tx: v.nullable(HexString) }), v.object({ error: v.string() })]);
const Receipt = v.nullable(
  v.object({
    status: v.picklist(["0x0", "0x1"]),
    logs: v.array(v.object({ address: HexString, data: HexString, topics: v.array(HexString) })),
  }),
);

export class RpcError extends Error {
  readonly data: unknown;
  constructor(message: string, data: unknown) {
    super(message);
    this.data = data;
  }
}

/** A private key account, or a browser wallet. */
export type Signer = {
  address: Address;
  signTypedData: (data: ReturnType<typeof openInboxTypedData>) => Promise<Hex>;
};

export type StoredEnvelope = { index: number; droppedAt: number; envelope: Hex };

export function createClient(options: { route: Route; door: Door; rpc?: readonly string[] }) {
  const { route, door, rpc: hosts = RPC_HOSTS } = options;
  const primary = hosts[0];
  if (!primary) throw new Error("At least one RPC server is needed.");

  async function post(flow: Flow, url: string, body: unknown): Promise<unknown> {
    const response = await route.request(flow, url, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(body),
    });
    return response.json();
  }

  async function rpc(flow: Flow, host: string, method: string, params: unknown[]): Promise<unknown> {
    const reply = v.parse(RpcReply, await post(flow, host, { jsonrpc: "2.0", id: 1, method, params }));
    if ("error" in reply) throw new RpcError(reply.error.message, reply.error.data);
    return reply.result;
  }

  const call = async (flow: Flow, host: string, data: Hex, to: Address = door.address): Promise<Hex> =>
    v.parse(HexString, await rpc(flow, host, "eth_call", [{ to, data }, "latest"]));

  async function relay(flow: "drop" | "openInbox", path: string, body: unknown): Promise<Hex | null> {
    const reply = v.parse(RelayReply, await post(flow, `${route.relay}${path}`, body));
    if ("error" in reply) throw new Error(reply.error);
    return reply.tx;
  }

  async function inboxesFrom(host: string): Promise<Inbox[]> {
    const list: Inbox[] = [];
    const count = 100;
    while (true) {
      const data = encodeFunctionData({
        abi: doorAbi,
        functionName: "inboxes",
        args: [BigInt(list.length), BigInt(count)],
      });
      const page = decodeFunctionResult({
        abi: doorAbi,
        functionName: "inboxes",
        data: await call("directory", host, data),
      });
      list.push(...page.map((entry) => ({ ...entry, openedAt: Number(entry.openedAt) })));
      if (page.length < count) return list;
    }
  }

  async function receipt(tx: Hex) {
    for (let i = 0; i < 20; i++) {
      const found = v.parse(
        Receipt,
        await rpc("receipt", primary as string, "eth_getTransactionReceipt", [tx]),
      );
      if (found) return found;
      await new Promise((done) => setTimeout(done, 1500));
    }
    throw new Error("The transaction was sent, but it has not been confirmed yet.");
  }

  return {
    door,

    /**
     * Current inboxes, newest entry per project, closed ones removed.
     *
     * One RPC server could lie and hand out its own key, which would let it read the report. So the list comes from
     * two companies, and any difference in the entries both have stops everything.
     */
    async directory(): Promise<Inbox[]> {
      const lists = await Promise.all(hosts.map(inboxesFrom));
      const shared = Math.min(...lists.map((list) => list.length));
      const print = (list: Inbox[]) =>
        JSON.stringify(list.slice(0, shared), (_, value) => (typeof value === "bigint" ? `${value}` : value));
      if (new Set(lists.map(print)).size > 1) {
        throw new Error("Two servers gave different project keys. Nothing was sent.");
      }
      const all = lists.reduce((a, b) => (b.length > a.length ? b : a));
      // An entry only one server knows about has not been cross-checked yet, so leave it out.
      const checked = all.slice(0, shared);
      return checked.filter(
        (inbox, i) =>
          inbox.key !== zeroHash && !checked.slice(i + 1).some((later) => sameSubject(later, inbox)),
      );
    },

    /** All envelopes from `from` onward. Reads everything, so no server learns which envelopes matter. */
    async *envelopes(from = 0): AsyncGenerator<StoredEnvelope[]> {
      for (let next = from; ; next += PAGE) {
        const data = encodeFunctionData({
          abi: doorAbi,
          functionName: "envelopes",
          args: [BigInt(next), BigInt(PAGE)],
        });
        const page = decodeFunctionResult({
          abi: doorAbi,
          functionName: "envelopes",
          data: await call("envelopes", primary, data),
        });
        yield page.map((item, i) => ({
          index: next + i,
          droppedAt: Number(item.droppedAt),
          envelope: item.data,
        }));
        if (page.length < PAGE) return;
      }
    },

    /** One envelope by number, for checking a public proof. */
    async envelope(index: number): Promise<StoredEnvelope | null> {
      const data = encodeFunctionData({ abi: doorAbi, functionName: "envelopes", args: [BigInt(index), 1n] });
      const [item] = decodeFunctionResult({
        abi: doorAbi,
        functionName: "envelopes",
        data: await call("envelopes", primary, data),
      });
      return item ? { index, droppedAt: Number(item.droppedAt), envelope: item.data } : null;
    },

    /** Where and when an envelope landed, read from the chain and not from the relay. Null if it did not. */
    async find(envelope: Hex): Promise<{ index: number; droppedAt: number } | null> {
      const data = encodeFunctionData({ abi: doorAbi, functionName: "find", args: [keccak256(envelope)] });
      try {
        const [index, droppedAt] = decodeFunctionResult({
          abi: doorAbi,
          functionName: "find",
          data: await call("confirm", primary, data),
        });
        return { index: Number(index), droppedAt: Number(droppedAt) };
      } catch (error) {
        if (error instanceof RpcError && isNotDropped(error.data)) return null;
        throw error;
      }
    },

    async drop(envelope: Hex, stamp: bigint): Promise<{ index: number; droppedAt: number }> {
      await relay("drop", "/drop", { envelope, stamp: stamp.toString() });
      for (let i = 0; i < 10; i++) {
        const found = await this.find(envelope);
        if (found) return found;
        await new Promise((done) => setTimeout(done, 1500));
      }
      throw new Error("The relay accepted the envelope, but it is not on chain yet.");
    },

    /** `stampFor` computes the proof of work the relay asks for before it pays. */
    async openInbox(
      account: Signer,
      inbox: Subject & { key: Hex; name: string },
      stampFor: (id: Hex) => bigint | Promise<bigint>,
    ): Promise<void> {
      const owner = account.address;
      const nonces = async () =>
        decodeFunctionResult({
          abi: doorAbi,
          functionName: "nonces",
          data: await call(
            "ownership",
            primary,
            encodeFunctionData({ abi: doorAbi, functionName: "nonces", args: [owner] }),
          ),
        });
      const nonce = await nonces();
      const signature = await account.signTypedData(openInboxTypedData(door, { ...inbox, owner, nonce }));
      const refusal = await relay("openInbox", "/inbox", {
        target: inbox.target,
        agentId: inbox.agentId.toString(),
        key: inbox.key,
        name: inbox.name,
        owner,
        signature,
        stamp: (await stampFor(keccak256(signature))).toString(),
      }).then(
        () => null,
        (error: unknown) => error,
      );
      // The chain decides, not the relay. If an answer was lost, the repeat is refused although the first one worked.
      for (let i = 0; i < (refusal ? 2 : 10); i++) {
        if ((await nonces()) > nonce) return;
        await new Promise((done) => setTimeout(done, 1500));
      }
      throw refusal ?? new Error("The relay accepted the inbox, but it is not on chain yet.");
    },

    /** Registers a new ERC-8004 identity from an empty account. MegaFuel, BNB Chain's gas sponsor, pays. */
    async registerIdentity(account: PrivateKeyAccount, uri: string): Promise<bigint> {
      const data = encodeFunctionData({ abi: registryAbi, functionName: "register", args: [uri] });
      const gas = 400_000n;
      const query = {
        from: account.address,
        to: IDENTITY_REGISTRY,
        value: "0x0",
        data,
        gas: numberToHex(gas),
      };
      const offer = await rpc("sponsor", SPONSOR, "pm_isSponsorable", [query]);
      if (!v.is(v.object({ sponsorable: v.literal(true) }), offer)) {
        throw new Error("BNB Chain's gas sponsor is not paying for registrations right now.");
      }
      const raw = await account.signTransaction({
        type: "legacy",
        chainId: door.chainId,
        nonce: 0,
        gasPrice: 0n,
        gas,
        to: IDENTITY_REGISTRY,
        data,
      });
      const tx = keccak256(raw);
      try {
        await rpc("sponsor", SPONSOR, "eth_sendRawTransaction", [raw]);
      } catch (error) {
        // A repeat after a lost answer is refused as already known. The receipt decides.
        if (!(error instanceof RpcError) || !/known|nonce/i.test(error.message)) throw error;
      }
      const { status, logs } = await receipt(tx);
      const minted = logs
        .filter((log) => isAddressEqual(log.address, IDENTITY_REGISTRY) && log.topics.length === 4)
        .map((log) => log.topics[3])[0];
      if (status !== "0x1" || !minted) throw new Error("The identity could not be registered.");
      return hexToBigInt(minted);
    },
  };
}
export type Client = ReturnType<typeof createClient>;

function isNotDropped(data: unknown): boolean {
  if (!isHex(data)) return false;
  try {
    return decodeErrorResult({ abi: doorAbi, data }).errorName === "NotDropped";
  } catch {
    return false;
  }
}
