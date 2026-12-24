/** The process behind `throughNym`. It connects to Nym, does one task and is thrown away. */
import { createClient } from "../core/client.ts";
import { DOOR, RELAYS } from "../core/config.ts";
import { connectMixnet } from "../core/mixnet.ts";
import { createRoute, type Transport } from "../core/route.ts";
import type { FromTask } from "./nym.ts";
import { perform, type Task } from "./tasks.ts";

const say = (message: FromTask) => process.send?.(message);
process.on("disconnect", () => process.exit());
process.once("message", async (task: Task) => {
  let transport: Transport;
  try {
    ({ transport } = await connectMixnet());
  } catch (error) {
    console.error(error);
    process.exit(1); // The parent starts another process.
  }
  say({ connected: true });
  try {
    const route = createRoute({ transport, relays: RELAYS, onTrace: (trace) => say({ trace }) });
    say({ result: await perform(createClient({ route, door: DOOR }), task) });
  } catch (error) {
    say({ error: error instanceof Error ? error.message : String(error) });
  }
});
