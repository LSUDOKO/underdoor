import * as v from "valibot";
import {
  type Address,
  BaseError,
  ContractFunctionRevertedError,
  createPublicClient,
  createWalletClient,
  type Hex,
  hashTypedData,
  http,
  isAddress,
  isHex,
  keccak256,
  maxUint256,
  parseSignature,
  size,
  stringToHex,
  TransactionReceiptNotFoundError,
} from "viem";
import { privateKeyToAccount } from "viem/accounts";
import { bscTestnet } from "viem/chains";
import { BAS, badgeRequest, badgeTypedData, basAbi, SCHEMA_UID } from "../core/badge.ts";
import { type Door, doorAbi, ENVELOPE_SIZE, openInboxTypedData } from "../core/door.ts";
import { isStamped } from "../core/stamp.ts";

/**
 * Pays the gas for inboxes and badges, and for envelopes when MegaFuel does not, so nobody needs a wallet with funds.
 *
 * It sees a Nym exit address and bytes it cannot read. It keeps no logs. It can refuse to post, and it cannot do
 * anything else: the contract is open to everyone, and the page checks the chain, not this answer.
 */
export type Env = { RELAY_KEY: Hex; DOOR: Address; STAMP_BITS: string; RPC_URL: string; CHAIN_ID?: string };
type Bindings = Env & { PAYER: { getByName(name: string): { fetch(request: Request): Promise<Response> } } };

const AddressText = v.custom<Address>((x) => typeof x === "string" && isAddress(x), "expected an address");
const Uint = v.pipe(
  v.string(),
  v.regex(/^\d{1,78}$/),
  v.transform((x) => BigInt(x)),
  v.maxValue(maxUint256),
);
const bytes = (length: number) =>
  v.custom<Hex>((x) => isHex(x) && size(x) === length, `expected ${length} bytes`);

const DropBody = v.object({ envelope: bytes(ENVELOPE_SIZE), stamp: Uint });
const InboxBody = v.object({
  target: AddressText,
  agentId: Uint,
  key: bytes(32),
  name: v.pipe(v.string(), v.minLength(1), v.maxLength(64)),
  owner: AddressText,
  deadline: Uint,
  nonce: Uint,
  stamp: Uint,
  signature: v.custom<Hex>((x) => isHex(x) && size(x) <= 4096, "expected a signature"),
});

const BadgeBody = v.object({
  report: bytes(32),
  target: AddressText,
  agentId: Uint,
  attester: AddressText,
  nonce: Uint,
  deadline: Uint,
  stamp: Uint,
  signature: bytes(65),
});

const MAX_BODY = 12_288;
/** Hard limits on what one stamp can cost. Opening an inbox runs code chosen by the caller. */
const DROP_GAS = 700_000n;
const INBOX_GAS = 600_000n;
const BADGE_GAS = 600_000n;

/** How long a transaction may stay invisible before the relay stops counting on it. */
const IN_FLIGHT_MS = 60_000;

type Sent = { tx: Hex; nonce: number; at: number };
type State = { storage: { kv: { get(key: string): unknown; put(key: string, value: unknown): void } } };

const json = (status: number, body: unknown) =>
  Response.json(body, { status, headers: { "cache-control": "no-store" } });
const refuse = (status: number, error: string) => json(status, { error });

/**
 * The relay account. It is one Durable Object, because there is one account: transactions need numbers in order, and a
 * call that reverts on chain leaves its stamp valid, so the relay must remember what it paid for.
 *
 * It keeps the hash of each request, its transaction and when it was sent. The chain shows the same, and none of it
 * names a visitor.
 *
 * Requests are checked side by side, so junk cannot hold up a report. Only paying happens one at a time.
 *
 * ponytail: a few payments per second. Use several relay accounts, one object each, if that is too slow.
 */
export class Payer {
  readonly #memory: State["storage"]["kv"];
  readonly #env: Env;
  #turn: Promise<unknown> = Promise.resolve();

  constructor(state: State, env: Env) {
    this.#memory = state.storage.kv;
    this.#env = env;
  }

  fetch(request: Request): Promise<Response> {
    return handle(request, this.#env, this.#memory, (pay) => {
      const paid = this.#turn.then(pay);
      this.#turn = paid.catch(() => {});
      return paid;
    });
  }
}

async function handle(
  request: Request,
  env: Env,
  memory: State["storage"]["kv"],
  inTurn: (pay: () => Promise<void>) => Promise<void>,
): Promise<Response> {
  const { pathname } = new URL(request.url);
  if (request.method === "GET" && pathname === "/") return json(200, { door: env.DOOR });
  // A backup may be deployed before its testnet payer is funded. Never ask for a report to check it.
  if (request.method === "GET" && pathname === "/ready") {
    try {
      const reader = createPublicClient({ transport: http(env.RPC_URL, { timeout: 5000, retryCount: 0 }) });
      const payer = privateKeyToAccount(env.RELAY_KEY).address;
      const [chainId, code, balance, gasPrice] = await Promise.all([
        reader.getChainId(),
        reader.getCode({ address: env.DOOR }),
        reader.getBalance({ address: payer }),
        reader.getGasPrice(),
      ]);
      const ready =
        chainId === Number(env.CHAIN_ID ?? bscTestnet.id) &&
        !!code &&
        code !== "0x" &&
        balance > 0n &&
        balance >= DROP_GAS * gasPrice * 2n;
      return json(200, { ready, chainId, door: env.DOOR, payer });
    } catch {
      return refuse(503, "Unavailable");
    }
  }
  if (request.method !== "POST" || !["/drop", "/inbox", "/badge"].includes(pathname)) {
    return refuse(404, "NotFound");
  }
  const text = await request.text();
  if (text.length > MAX_BODY) return refuse(413, "TooLarge");
  let input: unknown;
  try {
    input = JSON.parse(text);
  } catch {
    return refuse(400, "Malformed");
  }

  const door: Door = {
    address: env.DOOR,
    chainId: Number(env.CHAIN_ID ?? bscTestnet.id),
    stampBits: Number(env.STAMP_BITS),
  };
  const chain = { ...bscTestnet, id: door.chainId };
  const transport = http(env.RPC_URL, { timeout: 8_000, retryCount: 1 });
  const reader = createPublicClient({ chain, transport });
  const wallet = createWalletClient({ account: privateKeyToAccount(env.RELAY_KEY), chain, transport });
  const { account } = wallet;
  const base = { address: env.DOOR, abi: doorAbi, account } as const;

  // Simulating first means the relay never pays for a call the contract already refuses.
  let id: Hex;
  let prepare: () => Promise<(nonce: number) => Promise<Hex>>;
  if (pathname === "/drop") {
    const body = v.safeParse(DropBody, input);
    if (!body.success) return refuse(400, "Malformed");
    const { envelope, stamp } = body.output;
    id = keccak256(envelope);
    if (!isStamped(door, id, stamp)) return refuse(400, "BadStamp");
    prepare = async () => {
      const call = { ...base, functionName: "drop", args: [envelope, stamp], gas: DROP_GAS } as const;
      const { request } = await reader.simulateContract(call);
      return (nonce) => wallet.writeContract({ ...request, nonce });
    };
  } else if (pathname === "/badge") {
    const body = v.safeParse(BadgeBody, input);
    if (!body.success) return refuse(400, "Malformed");
    const { report, target, agentId, attester, nonce, deadline, stamp, signature } = body.output;
    const badge = { report, target, agentId };
    id = hashTypedData(badgeTypedData(door.chainId, badge, { attester, nonce, deadline }));
    if (!isStamped(door, id, stamp)) return refuse(400, "BadStamp");
    prepare = async () => {
      // The service lets anyone say anything. The relay pays only for the owner of the project.
      const args = [attester, target, agentId] as const;
      if (!(await reader.readContract({ ...base, functionName: "controls", args })))
        throw new Refusal("NotOwner");
      const { r, s, v = 27n } = parseSignature(signature);
      const { request } = await reader.simulateContract({
        address: BAS,
        abi: basAbi,
        account,
        functionName: "attestByDelegation",
        args: [
          {
            schema: SCHEMA_UID,
            data: badgeRequest(badge),
            signature: { v: Number(v), r, s },
            attester,
            deadline,
          },
        ],
        gas: BADGE_GAS,
      });
      return (nonce) => wallet.writeContract({ ...request, nonce });
    };
  } else {
    const body = v.safeParse(InboxBody, input);
    if (!body.success) return refuse(400, "Malformed");
    const { signature, stamp, nonce, ...opening } = body.output;
    // The contract checks the stamp against the real nonce. This keeps free junk away from the chain server.
    if (!isStamped(door, hashTypedData(openInboxTypedData(door, { ...opening, nonce })), stamp)) {
      return refuse(400, "BadStamp");
    }
    const { target, agentId, key, name, owner, deadline } = opening;
    const parts = [
      target.toLowerCase(),
      `${agentId}`,
      key.toLowerCase(),
      name,
      owner.toLowerCase(),
      `${deadline}`,
    ];
    id = keccak256(stringToHex(JSON.stringify(parts)));
    prepare = async () => {
      const args = [opening, stamp, signature] as const;
      const call = { ...base, functionName: "openInbox", args, gas: INBOX_GAS } as const;
      const { request } = await reader.simulateContract(call);
      return (nonce) => wallet.writeContract({ ...request, nonce });
    };
  }

  const paidFor = () => json(200, { ok: true, tx: (memory.get(id) as Sent).tx });
  const isPaid = async () => {
    const paid = memory.get(id) as Sent | undefined;
    return paid !== undefined && (inFlight(paid) || (await isMined(paid.tx)));
  };
  try {
    if (await isPaid()) return paidFor();
    const send = await prepare();
    await inTurn(async () => {
      if (await isPaid()) return;
      // A server that has not heard of the last transaction would give its number out again.
      const last = memory.get("last") as Sent | undefined;
      const next = await reader.getTransactionCount({ address: account.address, blockTag: "pending" });
      const nonce = last && inFlight(last) ? Math.max(next, last.nonce + 1) : next;
      const sent: Sent = { tx: await send(nonce), nonce, at: Date.now() };
      memory.put(id, sent);
      memory.put("last", sent);
    });
    return paidFor();
  } catch (error) {
    const reason = error instanceof Refusal ? error.message : revertName(error);
    if (reason === "AlreadyDropped") return json(200, { ok: true });
    return reason ? refuse(400, reason) : refuse(503, "Unavailable");
  }

  function isMined(hash: Hex) {
    return reader.getTransactionReceipt({ hash }).then(
      () => true,
      (error: unknown) => {
        if (error instanceof TransactionReceiptNotFoundError) return false;
        throw error;
      },
    );
  }
}

/** A reason to refuse that no contract gave. */
class Refusal extends Error {}

const inFlight = ({ at }: Sent) => Date.now() - at < IN_FLIGHT_MS;

function revertName(error: unknown): string | undefined {
  if (!(error instanceof BaseError)) return undefined;
  const revert = error.walk((cause) => cause instanceof ContractFunctionRevertedError);
  return revert instanceof ContractFunctionRevertedError ? revert.data?.errorName : undefined;
}

export default {
  fetch: (request: Request, env: Bindings) => env.PAYER.getByName("payer").fetch(request),
};
