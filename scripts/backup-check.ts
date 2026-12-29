/** Read-only by default. --write publishes one sealed test envelope through the standby alone. */
import { keccak256 } from "viem";
import { createClient } from "../src/core/client.ts";
import { BACKUP, DOOR } from "../src/core/config.ts";
import { keysFrom, seal } from "../src/core/envelope.ts";
import { connectMixnet } from "../src/core/mixnet.ts";
import { createRoute } from "../src/core/route.ts";
import { findStamp } from "../src/core/stamp.ts";

if (DOOR.chainId !== 97) throw new Error("BSC testnet only");
const mix = await connectMixnet();
try {
  const route = createRoute({ transport: mix.transport, relays: [BACKUP] });
  const response = await route.request("dropByRelay", `${BACKUP}/ready`);
  const state = await response.json();
  if (!response.ok || state.chainId !== 97 || state.door !== DOOR.address || typeof state.ready !== "boolean")
    throw new Error("Standby deployment mismatch");
  console.log("Standby reached through Nym. Ready to pay:", state.ready);
  if (!state.ready) process.exitCode = 2;
  else if (process.argv.includes("--write")) {
    const { publicKey } = await keysFrom(crypto.getRandomValues(new Uint8Array(32)));
    const { envelope } = await seal(publicKey, { kind: "reply", body: "Standby delivery check" }, publicKey);
    const client = createClient({ route, door: DOOR });
    const landed = await client.drop(envelope, findStamp(DOOR, keccak256(envelope)), "relay");
    console.log("Confirmed on BSC testnet at index", landed.index);
  }
} finally {
  mix.cut();
}
// The Nym worker can keep the Node event loop alive after a completed check.
process.exit(process.exitCode ?? 0);
