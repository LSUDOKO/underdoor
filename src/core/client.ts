import * as v from "valibot";
import {
  type Address,
  bytesToHex,
  decodeFunctionResult,
  encodeFunctionData,
  encodeFunctionResult,
  type Hex,
  hashTypedData,
  hexToBigInt,
  isAddressEqual,
  isHex,
  keccak256,
  numberToHex,
  type TypedDataDefinition,
  toEventSelector,
  zeroHash,
} from "viem";
import { generatePrivateKey, type PrivateKeyAccount, privateKeyToAccount } from "viem/accounts";
import { BAS, type Badge, badgeTypedData, basAbi, decodeBadge, reportHash, SCHEMA_UID } from "./badge.ts";
import { BACKUP } from "./config.ts";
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
import { asError, type Flow, type Route, RPC_HOSTS, SPONSOR } from "./route.ts";
import shipped from "./snapshot.json" with { type: "json" };

const PAGE = 16;
/** The servers only answer with a hash here, so one question can cover more. */
const SNAPSHOT_PAGE = 256;
const ATTESTED = toEventSelector("Attested(address,address,bytes32,bytes32)");
const TRANSFER = toEventSelector("Transfer(address,address,uint256)");

/** The relay sends a word, never a sentence. A hostile relay cannot put its own text on the page. */
export const BADGE_TOO_OLD =
  "The signature is older than 15 minutes, and the badge was not published. Sign again.";
const REFUSALS: Record<string, string> = {
  NotOwner: "This account does not control that project.",
  BadSignature: "The signature does not match, or it was already used.",
  BadName: "The name must be 1 to 64 bytes.",
  InvalidSignature: "The signature does not match, or it was already used.",
  Expired: "The signature is older than 15 minutes. Sign again.",
  DeadlineExpired: BADGE_TOO_OLD,
  BadStamp: "The stamp is not valid. Try again.",
  Unavailable: "The relay could not reach BNB Chain. Try again.",
};

/** BSC testnet can take half a minute to put a transaction in a block. */
const LANDING_MS = 90_000;
/** MegaFuel usually needs three seconds. After this the relay is asked as well. The envelope still lands once. */
const SPONSORED_MS = 25_000;
const DROP_GAS = 700_000n;
/** After a refusal the client looks once more, because a relay can post something and still answer with an error. */
const REFUSED_MS = 4_000;

const pause = () => new Promise((done) => setTimeout(done, 1500));

const HexString = v.custom<Hex>((x) => isHex(x), "expected hex");
const RpcReply = v.union([
  v.object({ result: v.unknown() }),
  v.object({ error: v.object({ message: v.string() }) }),
]);
const RelayReply = v.union([
  v.object({ ok: v.literal(true), tx: v.optional(HexString) }),
  v.object({ error: v.string() }),
]);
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
  signTypedData: (data: TypedDataDefinition) => Promise<Hex>;
};

export type StoredEnvelope = { index: number; droppedAt: number; envelope: Hex };

/** What connects a public badge to one report. Whoever has it can show that this report was confirmed. */
export type BadgeKey = { uid: Hex; salt: Hex };
/** Keep it until the badge is published and the reporter has its key. */
export type SignedBadge = { commitment: Hex; salt: Hex; body: Record<string, string> };
export type CheckedBadge = Subject & { attester: Address; confirmedAt: number };

/** Envelopes that ship with the app, written by `bun run snapshot`: when each landed, and its bytes in base64. */
const Snapshot = v.object({ door: v.string(), envelopes: v.array(v.tuple([v.number(), v.string()])) });
export type Snapshot = v.InferOutput<typeof Snapshot>;

export function createClient(options: {
  route: Route;
  door: Door;
  rpc?: readonly string[];
  snapshot?: Snapshot;
}) {
  const { route, door, rpc: hosts = RPC_HOSTS, snapshot = v.parse(Snapshot, shipped) } = options;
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

  /**
   * Asks one relay after the other until the chain shows the result. A relay that is down, refuses, or says that it
   * posted something and did not, only costs time.
   */
  async function relay<T>(
    flow: "dropByRelay" | "openInbox" | "publishBadge",
    path: string,
    body: unknown,
    look: (tx?: Hex) => Promise<T | null | undefined>,
  ): Promise<T> {
    let failure = new Error("No relay is set.");
    for (const host of route.relays) {
      try {
        // This check uses the same Nym route and flow as the proposed write. Do not send a body to an idle payer.
        if (host === BACKUP) {
          const response = await route.request(flow, `${host}/ready`);
          if (!response.ok) continue;
          const state = await response.json();
          if (state?.ready !== true || state.chainId !== door.chainId || state.door !== door.address)
            continue;
        }
        let tx: Hex | undefined;
        const refusal = await post(flow, `${host}${path}`, body)
          .then((answer) => {
            const reply = v.parse(RelayReply, answer);
            if ("error" in reply) throw new Error(REFUSALS[reply.error] ?? "The relay refused this.");
            tx = reply.tx;
            return null;
          })
          .catch(asError);
        const ms = refusal ? REFUSED_MS : host === route.relays.at(-1) ? LANDING_MS : SPONSORED_MS;
        return await landed(() => look(tx), refusal ?? new Error(NOT_YET), ms);
      } catch (error) {
        failure = asError(error);
      }
    }
    throw failure;
  }

  const receipt = (tx: Hex) =>
    landed(
      async () => v.parse(Receipt, await rpc("receipt", primary, "eth_getTransactionReceipt", [tx])),
      new Error("The transaction was sent, but it has not been confirmed yet."),
    );

  /** Signs with gas price zero. Only MegaFuel can put such a transaction in a block, and it pays. */
  const sponsoredTransaction = (account: PrivateKeyAccount, to: Address, data: Hex, gas: bigint) =>
    account.signTransaction({ type: "legacy", chainId: door.chainId, nonce: 0, gasPrice: 0n, gas, to, data });

  async function sponsor(flow: "drop" | "sponsor", raw: Hex): Promise<void> {
    try {
      await rpc(flow, SPONSOR, "eth_sendRawTransaction", [raw]);
    } catch (error) {
      // A repeat after a lost answer is refused as already known. The chain decides.
      if (!(error instanceof RpcError) || !/known|nonce/i.test(error.detail)) throw error;
    }
  }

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

  /** The envelopes that came with the app, if both servers confirm them. Otherwise none, and all are downloaded. */
  async function shippedEnvelopes(total: number): Promise<StoredEnvelope[]> {
    if (snapshot.door !== door.address || snapshot.envelopes.length > total) return [];
    const list = snapshot.envelopes.map(([droppedAt, data], index) => ({
      index,
      droppedAt,
      envelope: bytesToHex(Uint8Array.from(atob(data), (letter) => letter.charCodeAt(0))),
    }));
    const pages: Promise<boolean>[] = [];
    for (let from = 0; from < list.length; from += SNAPSHOT_PAGE) {
      const page = list.slice(from, from + SNAPSHOT_PAGE);
      const expected = keccak256(
        encodeFunctionResult({
          abi: doorAbi,
          functionName: "envelopes",
          result: page.map((item) => ({ droppedAt: BigInt(item.droppedAt), data: item.envelope })),
        }),
      );
      const args = [BigInt(from), BigInt(page.length)] as const;
      const data = encodeFunctionData({ abi: doorAbi, functionName: "envelopesHash", args });
      for (const host of hosts) pages.push(call("envelopes", host, data).then((hash) => hash === expected));
    }
    return (await Promise.all(pages)).every(Boolean) ? list : [];
  }

  /** Sending the same envelope again repeats the same transaction, so MegaFuel cannot pay twice. */
  const signed = new Map<Hex, Hex>();
  let known: StoredEnvelope[] | null = null;
  let syncing: Promise<unknown> = Promise.resolve();

  /**
   * Every envelope on chain. Everyone who sends, reads or checks a proof calls this and gets everything, so a server
   * cannot tell which envelope matters, or who came to send and who came to read. The envelopes that came with the app
   * are the exception, and they are the same for everyone.
   */
  function envelopes(): Promise<StoredEnvelope[]> {
    const next = syncing.then(async () => {
      const total = await envelopeCount();
      known ??= await shippedEnvelopes(total);
      const have = known;
      const pages: Promise<StoredEnvelope[]>[] = [];
      for (let from = have.length; from < total; from += PAGE) {
        pages.push(envelopePage(from, Math.min(PAGE, total - from)));
      }
      have.push(...(await Promise.all(pages)).flat());
      return have;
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

  /** Reads a badge from two servers. Throws unless the project's owner confirmed exactly this envelope. */
  async function checkBadge(commitment: Hex, { uid, salt }: BadgeKey): Promise<CheckedBadge> {
    const ask = async (to: Address, data: Hex) => {
      const answers = await Promise.all(hosts.map((host) => call("badge", host, data, to)));
      if (new Set(answers).size > 1) throw new Error("Two servers gave different answers. Try again later.");
      return answers[0] ?? "0x";
    };
    const { schema, attester, time, revocationTime, data } = decodeFunctionResult({
      abi: basAbi,
      functionName: "getAttestation",
      data: await ask(BAS, encodeFunctionData({ abi: basAbi, functionName: "getAttestation", args: [uid] })),
    });
    const badge = decodeBadge(data);
    if (schema !== SCHEMA_UID || revocationTime || badge?.report !== reportHash(commitment, salt)) {
      throw new Error("BNB Chain has no such badge for this report.");
    }
    const { target, agentId } = badge;
    const owns = encodeFunctionData({
      abi: doorAbi,
      functionName: "controls",
      args: [attester, target, agentId],
    });
    if (!hexToBigInt(await ask(door.address, owns))) {
      throw new Error("The account that signed this badge does not control the project.");
    }
    return { target, agentId, attester, confirmedAt: Number(time) };
  }

  async function inboxNonce(owner: Address) {
    return hexToBigInt(
      await call(
        "nonce",
        primary,
        encodeFunctionData({ abi: doorAbi, functionName: "nonces", args: [owner] }),
      ),
    );
  }

  return {
    door,
    inboxNonce,

    /**
     * Current inboxes, newest entry per project, closed ones removed.
     *
     * One RPC server could lie and hand out its own key, which would let it read the report. So the list comes from
     * two companies, and any difference in the entries both have stops everything.
     */
    directory,
    envelopes,

    /**
     * Resolves once the envelope is on chain. No answer counts, not even a refusal.
     *
     * A new account with nothing in it drops the envelope, and MegaFuel pays. The account is never used again, so
     * two envelopes have nothing in common. A relay is asked only when MegaFuel does not deliver.
     */
    async drop(envelope: Hex, stamp: bigint, by: "sponsor" | "relay" = "sponsor"): Promise<StoredEnvelope> {
      const look = async () => (await envelopes()).find((stored) => stored.envelope === envelope);
      if (by === "sponsor") {
        const data = encodeFunctionData({ abi: doorAbi, functionName: "drop", args: [envelope, stamp] });
        try {
          const raw =
            signed.get(envelope) ??
            (await sponsoredTransaction(
              privateKeyToAccount(generatePrivateKey()),
              door.address,
              data,
              DROP_GAS,
            ));
          signed.set(envelope, raw);
          await sponsor("drop", raw);
          return await landed(look, new Error(NOT_YET), SPONSORED_MS);
        } catch {
          // Every reason has the same answer: ask the relay, also through Nym.
        }
      }
      return relay("dropByRelay", "/drop", { envelope, stamp: `${stamp}` }, look);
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
      const nonce = await inboxNonce(owner);
      const deadline = BigInt(Math.floor(Date.now() / 1000) + 15 * 60);
      const typed = openInboxTypedData(door, { ...inbox, owner, nonce, deadline });
      const stamp = await stampFor(hashTypedData(typed));
      const opening = {
        target: inbox.target,
        agentId: `${inbox.agentId}`,
        key: inbox.key,
        name: inbox.name,
        owner,
        deadline: `${deadline}`,
        nonce: `${nonce}`,
        stamp: `${stamp}`,
        signature: await account.signTypedData(typed),
      };
      await relay("openInbox", "/inbox", opening, async () => {
        const found = (await directory()).find((entry) => sameSubject(entry, inbox));
        return found?.key === inbox.key.toLowerCase();
      });
    },

    /** Registers a new ERC-8004 identity from an empty account. MegaFuel, BNB Chain's gas sponsor, pays. */
    checkBadge,

    /** The project's owner signs that a report was valid and is fixed. Nothing is public yet. */
    async signBadge(
      account: Signer,
      { commitment, target, agentId }: Subject & { commitment: Hex },
      stampFor: (id: Hex) => bigint | Promise<bigint>,
    ): Promise<SignedBadge> {
      const salt = bytesToHex(crypto.getRandomValues(new Uint8Array(32)));
      const badge: Badge = { target, agentId, report: reportHash(commitment, salt) };
      const attester = account.address;
      const ask = encodeFunctionData({ abi: basAbi, functionName: "getNonce", args: [attester] });
      const nonce = hexToBigInt(await call("nonce", primary, ask, BAS));
      const deadline = BigInt(Math.floor(Date.now() / 1000) + 15 * 60);
      const typed = badgeTypedData(door.chainId, badge, { attester, nonce, deadline });
      const body = {
        report: badge.report,
        target,
        agentId: `${agentId}`,
        attester,
        nonce: `${nonce}`,
        deadline: `${deadline}`,
        stamp: `${await stampFor(hashTypedData(typed))}`,
        signature: await account.signTypedData(typed),
      };
      return { commitment, salt, body };
    },

    /**
     * Puts a signed badge on chain without saying which report it is for. After a failure, call it again with the same
     * badge: a second signature would make a second badge, and neither can be taken back.
     */
    publishBadge: ({ commitment, salt, body }: SignedBadge): Promise<BadgeKey> =>
      // The relay names the transaction, so its word is worth nothing until both servers show the badge.
      relay("publishBadge", "/badge", body, async (tx) => {
        const mined =
          tx && v.parse(Receipt, await rpc("receipt", primary, "eth_getTransactionReceipt", [tx]));
        const attested = mined?.logs.find(
          (log) => isAddressEqual(log.address, BAS) && log.topics[0] === ATTESTED,
        );
        const key = attested && { uid: attested.data, salt };
        return (
          key &&
          checkBadge(commitment, key).then(
            () => key,
            () => null,
          )
        );
      }),

    async registerIdentity(account: PrivateKeyAccount, uri: string): Promise<bigint> {
      const data = encodeFunctionData({ abi: registryAbi, functionName: "register", args: [uri] });
      const gas = 700_000n;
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
      const raw = await sponsoredTransaction(account, IDENTITY_REGISTRY, data, gas);
      const tx = keccak256(raw);
      await sponsor("sponsor", raw);
      const { status, logs } = await receipt(tx);
      const minted = logs
        .filter((log) => isAddressEqual(log.address, IDENTITY_REGISTRY) && log.topics[0] === TRANSFER)
        .map((log) => log.topics[3])[0];
      if (status !== "0x1" || !minted) throw new Error("The identity could not be registered.");
      return hexToBigInt(minted);
    },
  };
}
export type Client = ReturnType<typeof createClient>;
