import * as v from "valibot";
import {
  type Address,
  BaseError,
  ContractFunctionRevertedError,
  createPublicClient,
  createWalletClient,
  type Hex,
  http,
  isAddress,
  isHex,
  keccak256,
  size,
  stringToHex,
} from "viem";
import { privateKeyToAccount } from "viem/accounts";
import { bscTestnet } from "viem/chains";
import { type Door, doorAbi, ENVELOPE_SIZE } from "../core/door.ts";
import { isStamped } from "../core/stamp.ts";

/**
 * Pays the gas for envelopes and inboxes, so nobody needs a wallet with funds.
 *
 * It sees a Nym exit address and bytes it cannot read. It keeps no logs. It can refuse to post, and it cannot do
 * anything else: the contract is open to everyone, and the page checks the chain, not this answer.
 */
export type Env = { RELAY_KEY: Hex; DOOR: Address; STAMP_BITS: string; RPC_URL: string; CHAIN_ID?: string };

const AddressText = v.custom<Address>((x) => typeof x === "string" && isAddress(x), "expected an address");
const Uint = v.pipe(
  v.string(),
  v.regex(/^\d{1,78}$/),
  v.transform((x) => BigInt(x)),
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
  stamp: Uint,
  signature: v.custom<Hex>((x) => isHex(x) && size(x) <= 4096, "expected a signature"),
});

const MAX_BODY = 16_384;
/** Hard limits on what one stamp can cost. Opening an inbox runs code chosen by the caller. */
const DROP_GAS = 1_500_000n;
const INBOX_GAS = 600_000n;

/**
 * Requests this instance already paid for. A call that passes the simulation and then reverts on chain leaves its stamp
 * valid, so without this one stamp could be spent again and again.
 *
 * ponytail: memory of one worker instance. Use a Durable Object if someone spreads repeats over many instances.
 */
const paid = new Set<Hex>();

// ponytail: one queue per worker instance, because each send needs the next account nonce. Two instances can pick the
// same nonce, one send then fails and the client retries.
let queue: Promise<unknown> = Promise.resolve();

const json = (status: number, body: unknown) =>
  Response.json(body, { status, headers: { "cache-control": "no-store" } });
const refuse = (status: number, error: string) => json(status, { error });

export async function handle(request: Request, env: Env): Promise<Response> {
  const { pathname } = new URL(request.url);
  if (request.method === "GET" && pathname === "/") return json(200, { door: env.DOOR });
  if (request.method !== "POST" || (pathname !== "/drop" && pathname !== "/inbox")) {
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
  const transport = http(env.RPC_URL);
  const reader = createPublicClient({ chain, transport });
  const wallet = createWalletClient({ account: privateKeyToAccount(env.RELAY_KEY), chain, transport });
  const base = { address: env.DOOR, abi: doorAbi, account: wallet.account } as const;

  // Simulating first means the relay never pays for a call the contract already refuses.
  let id: Hex;
  let prepare: () => Promise<() => Promise<Hex>>;
  if (pathname === "/drop") {
    const body = v.safeParse(DropBody, input);
    if (!body.success) return refuse(400, "Malformed");
    const { envelope, stamp } = body.output;
    id = keccak256(envelope);
    if (!isStamped(door, id, stamp)) return refuse(400, "BadStamp");
    prepare = async () => {
      const call = { ...base, functionName: "drop", args: [envelope, stamp], gas: DROP_GAS } as const;
      const { request } = await reader.simulateContract(call);
      return () => wallet.writeContract(request);
    };
  } else {
    const body = v.safeParse(InboxBody, input);
    if (!body.success) return refuse(400, "Malformed");
    const { signature, stamp, ...opening } = body.output;
    id = keccak256(stringToHex(Object.values(opening).join("\n").toLowerCase()));
    prepare = async () => {
      const args = [opening, stamp, signature] as const;
      const call = { ...base, functionName: "openInbox", args, gas: INBOX_GAS } as const;
      const { request } = await reader.simulateContract(call);
      return () => wallet.writeContract(request);
    };
  }

  if (paid.has(id)) return json(200, { ok: true });
  paid.add(id);
  try {
    const send = await prepare();
    const turn = queue.then(send);
    queue = turn.catch(() => {});
    await turn;
    return json(200, { ok: true });
  } catch (error) {
    paid.delete(id);
    const reason = revertName(error);
    if (reason === "AlreadyDropped") return json(200, { ok: true });
    return reason ? refuse(400, reason) : refuse(503, "Unavailable");
  }
}

function revertName(error: unknown): string | undefined {
  if (!(error instanceof BaseError)) return undefined;
  const revert = error.walk((cause) => cause instanceof ContractFunctionRevertedError);
  return revert instanceof ContractFunctionRevertedError ? revert.data?.errorName : undefined;
}

export default { fetch: handle };
