/**
 * Sets up the MegaFuel policy that pays for Underdoor's transactions, and shows what is left in it.
 *
 *   doppler run --project underdoor --config dev -- bun scripts/sponsor.ts [--fund 0.02]
 *
 * It is safe to repeat: the policy is found by name, and the whitelists only ever hold this contract and `drop`.
 * `--fund` sends test BNB from the relay account, which the policy recognises as its owner's.
 */
import * as v from "valibot";
import {
  createPublicClient,
  createWalletClient,
  formatEther,
  type Hex,
  http,
  isHex,
  parseEther,
  toFunctionSelector,
} from "viem";
import { privateKeyToAccount } from "viem/accounts";
import { bscTestnet } from "viem/chains";
import { DOOR } from "../src/core/config.ts";
import { RPC_HOSTS } from "../src/core/route.ts";

const { NODEREAL_API_KEY: apiKey, RELAY_KEY: relayKey } = process.env;
if (!apiKey || !isHex(relayKey)) throw new Error("Run this through Doppler. It needs two secrets.");

/** https://nodereal.readme.io/docs/megafuel-sponsor-guidelines, the testnet row. Mainnet has a different one. */
const DEPOSITS: Hex = "0x96823AF694AC01Bdb22CA226BDaA64fDF00138Ab";
const NAME = "underdoor";
const YEAR = 365 * 24 * 60 * 60;
const DROP = toFunctionSelector("drop(bytes,uint256)");
/** One account drops one envelope, which cost 0.0027 when this was written. */
const PER_ACCOUNT = parseEther("0.004").toString();

const Policy = v.object({
  uuid: v.string(),
  name: v.string(),
  network: v.number(),
  remainingBalance: v.optional(v.string(), "0"),
  sponsoredGasfee: v.optional(v.string(), "0"),
});
const Policies = v.nullable(v.array(Policy));

async function pm(method: string, params: unknown[]): Promise<unknown> {
  const response = await fetch(`https://open-platform-ap.nodereal.io/${apiKey}/megafuel-testnet`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }),
  });
  const reply = v.parse(
    v.object({ result: v.optional(v.unknown()), error: v.optional(v.object({ message: v.string() })) }),
    await response.json(),
  );
  if (reply.error) throw new Error(`${method}: ${reply.error.message}`);
  return reply.result;
}

async function findPolicy(): Promise<v.InferOutput<typeof Policy> | undefined> {
  const list = v.parse(Policies, await pm("pm_listPoliciesByOwner", [])) ?? [];
  return list.find((policy) => policy.name === NAME && policy.network === DOOR.chainId);
}

const account = privateKeyToAccount(relayKey);
let policy = await findPolicy();
if (!policy) {
  const start = Math.floor(Date.now() / 1000) - 60;
  const created = await pm("pm_createPolicy", [
    {
      name: NAME,
      chainID: DOOR.chainId,
      type: 0,
      minSupportedAmount: "0",
      start,
      end: start + YEAR,

      fundingFromAddress: account.address,
      sponsorName: "Underdoor",
    },
  ]);
  policy = v.parse(Policy, created);
  console.log("Created the policy.");
}
await pm("pm_updatePolicy", [
  { uuid: policy.uuid, maxGasCostPerAddr: PER_ACCOUNT, maxTxCountPerAddrPerDay: "2" },
]);

/**
 * Only `drop` is sponsored. MegaFuel does not run a transaction before paying for it, and `openInbox` calls code that the
 * caller chooses, so the relay, which does run it first, pays for that one.
 */
const sponsored = { ToAccountWhitelist: DOOR.address, ContractMethodSigWhitelist: DROP };
for (const [whitelistType, value] of Object.entries(sponsored)) {
  const list = { policyUuid: policy.uuid, whitelistType };
  await pm("pm_emptyWhitelist", [list]);
  await pm("pm_addToWhitelist", [{ ...list, values: [value] }]);
}

const fund = process.argv[process.argv.indexOf("--fund") + 1];
if (process.argv.includes("--fund") && fund) {
  const chain = { chain: bscTestnet, transport: http(RPC_HOSTS[0]) };
  const hash = await createWalletClient({ account, ...chain }).sendTransaction({
    to: DEPOSITS,
    value: parseEther(fund),
  });
  await createPublicClient(chain).waitForTransactionReceipt({ hash });
  console.log(`Sent ${fund} test BNB: ${hash}`);
}
policy = (await findPolicy()) ?? policy;
console.log(
  `Policy ${policy.uuid} has ${formatEther(BigInt(policy.remainingBalance))} test BNB left and spent ${formatEther(BigInt(policy.sponsoredGasfee))}.`,
);
