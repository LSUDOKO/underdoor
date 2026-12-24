/**
 * Writes the envelopes that exist now into src/core/snapshot.json, which ships with the app. Everyone then downloads only
 * what came later. Everyone starts at the same place, so this tells a server nothing about a visitor.
 *
 *   bun run snapshot
 */
import { createClient, type Snapshot } from "../src/core/client.ts";
import { DOOR, RELAYS } from "../src/core/config.ts";
import { createRoute } from "../src/core/route.ts";

// A server that builds the site has nothing to hide, so this connects directly.
const client = createClient({ route: createRoute({ transport: fetch, relays: RELAYS }), door: DOOR });
const snapshot: Snapshot = {
  door: DOOR.address,
  envelopes: (await client.envelopes()).map(({ droppedAt, envelope }) => [
    droppedAt,
    Buffer.from(envelope.slice(2), "hex").toString("base64"),
  ]),
};
await Bun.write("src/core/snapshot.json", `${JSON.stringify(snapshot, null, 2)}\n`);
console.log(
  `${snapshot.envelopes.length} envelopes in the snapshot. Run the build to update the fingerprint.`,
);
