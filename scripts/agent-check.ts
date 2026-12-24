/**
 * Two agents talk through the real MCP server and the real Nym network: one reports a hole, the other answers.
 *
 *   bun run report:agent
 *
 * The inbox is opened directly first, so that only the agents' own steps are on trial.
 */
import { mkdirSync, writeFileSync } from "node:fs";
import { Client } from "@modelcontextprotocol/client";
import { StdioClientTransport } from "@modelcontextprotocol/client/stdio";
import * as v from "valibot";
import { generatePrivateKey, privateKeyToAccount } from "viem/accounts";
import { createClient } from "../src/core/client.ts";
import { newCode, parseCode } from "../src/core/code.ts";
import { DOOR, PAGE, RELAYS } from "../src/core/config.ts";
import { agentCard, IDENTITY_REGISTRY } from "../src/core/door.ts";
import { keysFrom } from "../src/core/envelope.ts";
import { createRoute } from "../src/core/route.ts";
import { findStamp } from "../src/core/stamp.ts";

const Letter = v.object({ envelope: v.number(), kind: v.string(), body: v.string() });
const Reply = v.object({
  note: v.optional(v.string()),
  result: v.unknown(),
  throughNymTo: v.array(v.string()),
});

const direct = createClient({ route: createRoute({ transport: fetch, relays: RELAYS }), door: DOOR });
const account = privateKeyToAccount(generatePrivateKey());
const agentId = await direct.registerIdentity(account, agentCard("Agent to agent", PAGE));
const inboxCode = newCode();
const { publicKey } = await keysFrom(parseCode(inboxCode) ?? new Uint8Array());
await direct.openInbox(
  account,
  { target: IDENTITY_REGISTRY, agentId, key: publicKey, name: "Agent to agent" },
  (id) => findStamp(DOOR, id),
);
console.log(`Agent ${agentId} has an inbox.`);

const agent = new Client({ name: "agent-check", version: "1" });
await agent.connect(
  new StdioClientTransport({
    command: "node",
    args: ["--experimental-strip-types", "--no-warnings", "src/agent/mcp.ts"],
    stderr: "ignore",
  }),
);
const steps: { tool: string; seconds: number; throughNymTo: string[] }[] = [];
async function call(tool: string, input: Record<string, unknown>) {
  const started = performance.now();
  const { content, isError } = await agent.callTool(
    { name: tool, arguments: input },
    { timeout: 180_000, resetTimeoutOnProgress: true, onprogress: () => {} },
  );
  const [first] = content;
  const text = first?.type === "text" ? first.text : "";
  if (isError) throw new Error(`${tool}: ${text}`);
  if (tool === "new_return_code") return { result: text, throughNymTo: [] };
  const reply = v.parse(Reply, JSON.parse(text));
  const seconds = Math.round((performance.now() - started) / 1000);
  steps.push({ tool, seconds, throughNymTo: reply.throughNymTo });
  console.log(`${seconds} s  ${tool}, through Nym to ${reply.throughNymTo.join(", ")}`);
  return reply;
}
const letters = async (code: string) =>
  v.parse(v.array(Letter), (await call("read_letters", { code })).result);

const project = `${agentId}`;
const found = v.parse(
  v.array(v.object({ project: v.string() })),
  (await call("find_projects", { search: project })).result,
);
if (!found.some((entry) => entry.project === project)) throw new Error("The inbox was not found.");

const report = { project, severity: "low", title: "Agent check", body: "Sent by an agent." };
const returnCode = v.parse(v.string(), (await call("new_return_code", {})).result);
const sent = await call("report_hole", { ...report, returnCode });
const { envelope } = v.parse(v.object({ envelope: v.number() }), sent.result);

const inbox = await letters(inboxCode);
if (inbox.length !== 1 || inbox[0]?.body !== report.body)
  throw new Error("The project did not get the report.");
await call("answer_letter", { code: inboxCode, envelope, text: "Fixed by an agent." });
const answers = await letters(returnCode);
if (answers.length !== 1 || answers[0]?.body !== "Fixed by an agent.")
  throw new Error("No answer came back.");

mkdirSync("docs", { recursive: true });
const envelopes = [envelope, answers[0].envelope];
const facts = { createdAt: new Date().toISOString(), door: DOOR, agentId: project, envelopes, steps };
writeFileSync("docs/agent-check.json", `${JSON.stringify(facts, null, 2)}\n`);
console.log("Wrote docs/agent-check.json");
await agent.close();
process.exit(0);
