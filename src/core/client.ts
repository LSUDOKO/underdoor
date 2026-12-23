import * as v from "valibot";
import {
  type Address,
  decodeFunctionResult,
  encodeFunctionData,
  type Hex,
  hashTypedData,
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

/** The relay sends a word, never a sentence. A hostile relay cannot put its own text on the page. */
const REFUSALS: Record<string, string> = {
  NotOwner: "This account does not control that project.",
  BadSignature: "The signature does not match, or it was already used.",
  BadName: "The name must be 1 to 64 bytes.",
  Expired: "The signature is older than 15 minutes. Sign again.",
  BadStamp: "The stamp is not valid. Try again.",
  Unavailable: "The relay could not reach BNB Chain. Try again.",
};

/** BSC testnet can take half a minute to put a transaction in a block. */
const LANDING_MS = 90_000;
/** After a refusal the client looks once more, because a relay can post something and still answer with an error. */
const REFUSED_MS = 4_000;

const pause = () => new Promise((done) => setTimeout(done, 1500));
const asError = (error: unknown) => (error instanceof Error ? error : new Error("Something went wrong."));

const HexString = v.custom<Hex>((x) => isHex(x), "expected hex");
const RpcReply = v.union([
  v.object({ result: v.unknown() }),
  v.object({ error: v.object({ message: v.string() }) }),
]);
const RelayReply = v.union([v.object({ ok: v.literal(true) }), v.object({ error: v.string() })]);
const Receipt = v.nullable(
  v.object({
    status: v.picklist(["0x0", "0x1"]),
    logs: v.array(v.object({ address: HexString, data: HexString, topics: v.array(HexString) })),
  }),
);

/** `detail` is the server's own text. It is for code to inspect, not for the page to show. */
class RpcError extends Error {
  readonly detail: string;
  constructor(detail: string) {
    super("A BNB Chain server refused the request. Try again.");
    this.detail = detail;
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
  const [primary = RPC_HOSTS[0]] = hosts;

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
    if ("error" in reply) throw new RpcError(reply.error.message);
    return reply.result;
  }

  const call = async (flow: Flow, host: string, data: Hex, to: Address = door.address): Promise<Hex> =>
    v.parse(HexString, await rpc(flow, host, "eth_call", [{ to, data }, "latest"]));

  async function relay(flow: "drop" | "openInbox", path: string, body: unknown): Promise<void> {
    const reply = v.parse(RelayReply, await post(flow, `${route.relay}${path}`, body));
    if ("error" in reply) throw new Error(REFUSALS[reply.error] ?? "The relay refused this.");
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

  /** Looks until `look` finds something. */
  async function landed<T>(
    look: () => Promise<T | null | undefined>,
    failure: Error,
    ms = LANDING_MS,
  ): Promise<T> {
    const giveUp = Date.now() + ms;
    while (true) {
      const found = await look();
      if (found) return found;
      if (Date.now() > giveUp) throw failure;
      await pause();
    }
  }
  const NOT_YET =
    "It was sent, but BNB Chain has not put it in a block yet. Try again. It cannot land twice.";
  const landedAfter = <T>(refusal: Error | null, look: () => Promise<T | null | undefined>) =>
    refusal ? landed(look, refusal, REFUSED_MS) : landed(look, new Error(NOT_YET));

  const receipt = (tx: Hex) =>
    landed(
      async () => v.parse(Receipt, await rpc("receipt", primary, "eth_getTransactionReceipt", [tx])),
      new Error("The transaction was sent, but it has not been confirmed yet."),
    );

  /** Two servers rarely answer at the same block. Waits until each knows about everything the other mentioned. */
  async function envelopeCount(): Promise<number> {
    const data = encodeFunctionData({ abi: doorAbi, functionName: "envelopeCount" });
    let mentioned = 0;
    for (let i = 0; i < 6; i++) {
      const counts = await Promise.all(
        hosts.map(async (host) => Number(hexToBigInt(await call("envelopes", host, data)))),
      );
      if (Math.min(...counts) >= mentioned && (mentioned || new Set(counts).size === 1))
        return Math.min(...counts);
      mentioned = Math.max(...counts, mentioned);
      await pause();
    }
    throw new Error("Two servers disagree about how many envelopes exist. Try again later.");
  }

  /** Reads from one server and checks the hash with the other, so hiding or changing an envelope is noticed. */
  async function envelopePage(from: number, count: number): Promise<StoredEnvelope[]> {
    const args = [BigInt(from), BigInt(count)] as const;
    const [data, ...hashes] = await Promise.all([
      call("envelopes", primary, encodeFunctionData({ abi: doorAbi, functionName: "envelopes", args })),
      ...hosts
        .slice(1)
        .map((host) =>
          call("envelopes", host, encodeFunctionData({ abi: doorAbi, functionName: "envelopesHash", args })),
        ),
    ]);
    if (hashes.some((hash) => hash !== keccak256(data))) {
      throw new Error("Two servers gave different envelopes. Try again later.");
    }
    return decodeFunctionResult({ abi: doorAbi, functionName: "envelopes", data }).map((item, i) => ({
      index: from + i,
      droppedAt: Number(item.droppedAt),
      envelope: item.data,
    }));
  }

  const known: StoredEnvelope[] = [];
  let syncing: Promise<unknown> = Promise.resolve();

  /**
   * Every envelope on chain. Projects, returning reporters and senders all call this and read everything, so a server
   * cannot tell which envelope matters, or who came to send and who came to read.
   *
   * ponytail: pages are read one after another. Read several at once when the history gets long.
   */
  function envelopes(): Promise<StoredEnvelope[]> {
    const next = syncing.then(async () => {
      const total = await envelopeCount();
      while (known.length < total) {
        known.push(...(await envelopePage(known.length, Math.min(PAGE, total - known.length))));
      }
      return known;
    });
    syncing = next.catch(() => {});
    return next;
  }

  async function directory(): Promise<Inbox[]> {
    const lists = await Promise.all(hosts.map(inboxesFrom));
    const shared = Math.min(...lists.map((list) => list.length));
    const print = (list: Inbox[]) =>
      JSON.stringify(list.slice(0, shared), (_, value) => (typeof value === "bigint" ? `${value}` : value));
    if (new Set(lists.map(print)).size > 1) {
      throw new Error("Two servers gave different project keys. Nothing was sent.");
    }
    const longest = lists.reduce((a, b) => (b.length > a.length ? b : a));
    // Entries past `shared` come from one server only. They are not trusted, but they do cancel older entries for the
    // same project. Otherwise a server could hide a key change and keep an old, stolen key in use.
    return longest
      .slice(0, shared)
      .filter(
        (inbox, i) =>
          inbox.key !== zeroHash && !longest.slice(i + 1).some((later) => sameSubject(later, inbox)),
      );
  }

  return {
    door,

    /**
     * Current inboxes, newest entry per project, closed ones removed.
     *
     * One RPC server could lie and hand out its own key, which would let it read the report. So the list comes from
     * two companies, and any difference in the entries both have stops everything.
     */
    directory,
    envelopes,

    /** One envelope by number, for checking a public proof. */
    async envelope(index: number): Promise<StoredEnvelope | null> {
      return index < (await envelopeCount()) ? ((await envelopePage(index, 1))[0] ?? null) : null;
    },

    /** Resolves once the envelope is on chain. The relay's answer does not count, not even a refusal. */
    async drop(envelope: Hex, stamp: bigint): Promise<StoredEnvelope> {
      const refusal = await relay("drop", "/drop", { envelope, stamp: `${stamp}` }).then(() => null, asError);
      return landedAfter(refusal, async () =>
        (await envelopes()).find((stored) => stored.envelope === envelope),
      );
    },

    /**
     * Resolves once the inbox is on chain with this key. `stampFor` computes the proof of work.
     * Keep the key's code before calling: the relay can post the inbox and still answer with an error.
     */
    async openInbox(
      account: Signer,
      inbox: Subject & { key: Hex; name: string },
      stampFor: (id: Hex) => bigint | Promise<bigint>,
    ): Promise<void> {
      const owner = account.address;
      const nonce = hexToBigInt(
        await call(
          "nonce",
          primary,
          encodeFunctionData({ abi: doorAbi, functionName: "nonces", args: [owner] }),
        ),
      );
      const deadline = BigInt(Math.floor(Date.now() / 1000) + 15 * 60);
      const typed = openInboxTypedData(door, { ...inbox, owner, nonce, deadline });
      const stamp = await stampFor(hashTypedData(typed));
      const refusal = await relay("openInbox", "/inbox", {
        target: inbox.target,
        agentId: `${inbox.agentId}`,
        key: inbox.key,
        name: inbox.name,
        owner,
        deadline: `${deadline}`,
        stamp: `${stamp}`,
        signature: await account.signTypedData(typed),
      }).then(() => null, asError);
      await landedAfter(refusal, async () => {
        const found = (await directory()).find((entry) => sameSubject(entry, inbox));
        return found?.key === inbox.key.toLowerCase();
      });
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
        if (!(error instanceof RpcError) || !/known|nonce/i.test(error.detail)) throw error;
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
