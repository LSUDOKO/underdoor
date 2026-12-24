/** Registers the badge schema with BNB Attestation Service. Anyone can, once. `bun run schema` */
import { createPublicClient, createWalletClient, http, isHex, zeroAddress } from "viem";
import { privateKeyToAccount } from "viem/accounts";
import { bscTestnet } from "viem/chains";
import { SCHEMA, SCHEMA_REGISTRY, SCHEMA_UID, schemaAbi } from "../src/core/badge.ts";
import { RPC_HOSTS } from "../src/core/route.ts";

const key = process.env.RELAY_KEY;
if (!isHex(key)) throw new Error("RELAY_KEY is missing. Use `bun run schema`.");
const chain = { chain: bscTestnet, transport: http(RPC_HOSTS[0]) };
const reader = createPublicClient(chain);
const registry = { address: SCHEMA_REGISTRY, abi: schemaAbi } as const;
const known = () => reader.readContract({ ...registry, functionName: "getSchema", args: [SCHEMA_UID] });
if ((await known()).uid !== SCHEMA_UID) {
  const hash = await createWalletClient({ ...chain, account: privateKeyToAccount(key) }).writeContract({
    ...registry,
    functionName: "register",
    args: [SCHEMA, zeroAddress, false],
  });
  await reader.waitForTransactionReceipt({ hash });
  console.log(`Registered in ${hash}`);
}
console.log(`https://www.testnet.bascan.io/schema/${(await known()).uid}`);
