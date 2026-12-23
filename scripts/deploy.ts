/** Deploys Underdoor to BSC testnet and writes the address into the app and relay settings. Run `forge build` first. */
import { type Address, createPublicClient, createWalletClient, type Hex, http, isHex } from "viem";
import { privateKeyToAccount } from "viem/accounts";
import { bscTestnet } from "viem/chains";
import { DOOR } from "../src/core/config.ts";
import { IDENTITY_REGISTRY } from "../src/core/door.ts";
import { RPC_HOSTS } from "../src/core/route.ts";

const key = process.env.RELAY_KEY;
if (!isHex(key)) throw new Error("RELAY_KEY is missing. Use `bun run deploy:contract`.");

const transport = http(RPC_HOSTS[0]);
const account = privateKeyToAccount(key);
const reader = createPublicClient({ chain: bscTestnet, transport });
const { abi, bytecode }: { abi: []; bytecode: { object: Hex } } = await Bun.file(
  "contracts/out/Underdoor.sol/Underdoor.json",
).json();

const hash = await createWalletClient({ account, chain: bscTestnet, transport }).deployContract({
  abi,
  bytecode: bytecode.object,
  args: [IDENTITY_REGISTRY, BigInt(DOOR.stampBits)] as never,
});
const { contractAddress } = await reader.waitForTransactionReceipt({ hash });
if (!contractAddress) throw new Error(`Not deployed: ${hash}`);

async function setAddress(path: string, pattern: RegExp, address: Address) {
  const text = await Bun.file(path).text();
  await Bun.write(path, text.replace(pattern, `$1"${address}"`));
}
await setAddress("src/core/config.ts", /(address: )"0x[0-9a-fA-F]{40}"/, contractAddress);
await setAddress("wrangler.relay.jsonc", /("DOOR": )"0x[0-9a-fA-F]{40}"/, contractAddress);
console.log(`Underdoor is at ${contractAddress} (${hash})`);
