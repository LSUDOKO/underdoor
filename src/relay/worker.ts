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
} from "viem";
import { privateKeyToAccount } from "viem/accounts";
import { bscTestnet } from "viem/chains";
import { type Door, doorAbi, ENVELOPE_SIZE } from "../core/door.ts";
import { isStamped } from "../core/stamp.ts";

/**
 * Pays the gas for envelopes and inboxes, so a reporter needs no wallet and no funds.
 *
 * It sees a Nym exit address and bytes it cannot read. It keeps no logs. It can refuse to post, and it cannot do
 * anything else: `drop` is open to everyone, and the reporter checks the chain, not this answer.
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
  signature: v.custom<Hex>((x) => isHex(x) && size(x) <= 4096, "expected a signature"),
  stamp: Uint,
});

const MAX_BODY = 16_384;

// ponytail: one queue per worker instance. Two instances can pick the same nonce, one send then fails and the client
// retries. Move this to a Durable Object if traffic makes that common.
let queue: Promise<unknown> = Promise.resolve();

const json = (status: number, body: unknown) =>
  Response.json(body, { status, headers: { "cache-control": "no-store" } });

export async function handle(request: Request, env: Env): Promise<Response> {
  const { pathname } = new URL(request.url);
  if (request.method === "GET" && pathname === "/") return json(200, { door: env.DOOR });
  if (request.method !== "POST" || (pathname !== "/drop" && pathname !== "/inbox")) {
    return json(404, { error: "Not found." });
  }
  const text = await request.text();
  if (text.length > MAX_BODY) return json(413, { error: "Too large." });
  let input: unknown;
  try {
    input = JSON.parse(text);
  } catch {
    return json(400, { error: "Not JSON." });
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

  // Simulating first means the relay never pays for a call the contract would refuse.
  let send: () => Promise<Hex>;
  if (pathname === "/drop") {
    const body = v.safeParse(DropBody, input);
    if (!body.success) return json(400, { error: "Malformed envelope." });
    const { envelope, stamp } = body.output;
    if (!isStamped(door, keccak256(envelope), stamp)) return json(400, { error: "The stamp is not valid." });
    send = async () => {
      const { request } = await reader.simulateContract({
        ...base,
        functionName: "drop",
        args: [envelope, stamp],
      });
      return wallet.writeContract(request);
    };
  } else {
    const body = v.safeParse(InboxBody, input);
    if (!body.success) return json(400, { error: "Malformed inbox." });
    const { target, agentId, key, name, owner, signature, stamp } = body.output;
    if (!isStamped(door, keccak256(signature), stamp)) return json(400, { error: "The stamp is not valid." });
    send = async () => {
      const { request } = await reader.simulateContract({
        ...base,
        functionName: "openInbox",
        args: [target, agentId, key, name, owner, signature],
      });
      return wallet.writeContract(request);
    };
  }

  const turn = queue.then(send);
  queue = turn.catch(() => {});
  try {
    return json(200, { tx: await turn });
  } catch (error) {
    const reason = revertName(error);
    if (reason === "AlreadyDropped") return json(200, { tx: null });
    if (reason) return json(400, { error: REASONS[reason] ?? "The contract refused this." });
    return json(503, { error: "The relay could not reach the chain. Try again." });
  }
}

const REASONS: Record<string, string> = {
  NotOwner: "This account does not control that project.",
  BadSignature: "The signature does not match, or it was already used.",
  BadName: "The name must be 1 to 64 bytes.",
};

function revertName(error: unknown): string | undefined {
  if (!(error instanceof BaseError)) return undefined;
  const revert = error.walk((cause) => cause instanceof ContractFunctionRevertedError);
  return revert instanceof ContractFunctionRevertedError ? revert.data?.errorName : undefined;
}

export default { fetch: handle };
