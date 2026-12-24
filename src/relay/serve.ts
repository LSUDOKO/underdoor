/**
 * The same relay as on Cloudflare, on any computer with Bun. One process, one account.
 *
 *   RELAY_KEY=0x… bun run relay
 *
 * PORT, DOOR, STAMP_BITS, RPC_URL and MEMORY (a file) can be set too. Put it behind HTTPS and turn off the access log
 * of whatever stands in front of it.
 */
import { Database } from "bun:sqlite";
import { isHex, size } from "viem";
import { DOOR } from "../core/config.ts";
import { RPC_HOSTS } from "../core/route.ts";
import { type Env, Payer } from "./worker.ts";

const { RELAY_KEY, PORT = "8787", MEMORY = "relay.sqlite", CHAIN_ID, ...set } = process.env;
if (!isHex(RELAY_KEY) || size(RELAY_KEY) !== 32) {
  throw new Error(
    "Set RELAY_KEY to the private key of an account that holds a little tBNB and nothing else.",
  );
}

const database = new Database(MEMORY, { create: true });
database.run("CREATE TABLE IF NOT EXISTS memory (key TEXT PRIMARY KEY, value TEXT NOT NULL)");
const read = database.query<{ value: string }, [string]>("SELECT value FROM memory WHERE key = ?");
const write = database.query("INSERT OR REPLACE INTO memory VALUES (?, ?)");
const kv = {
  get(key: string): unknown {
    const row = read.get(key);
    return row ? JSON.parse(row.value) : undefined;
  },
  put: (key: string, value: unknown) => void write.run(key, JSON.stringify(value)),
};

const env: Env = {
  RELAY_KEY,
  DOOR: isHex(set.DOOR) ? set.DOOR : DOOR.address,
  STAMP_BITS: set.STAMP_BITS ?? `${DOOR.stampBits}`,
  RPC_URL: set.RPC_URL ?? RPC_HOSTS[0],
  ...(CHAIN_ID && { CHAIN_ID }),
};
const payer = new Payer({ storage: { kv } }, env);
const server = Bun.serve({ port: Number(PORT), fetch: (request) => payer.fetch(request) });
console.log(`Relay for ${env.DOOR} on port ${server.port}. It keeps no log of requests.`);
