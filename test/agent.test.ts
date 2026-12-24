import { afterAll, beforeAll, expect, test } from "bun:test";
import { Client } from "@modelcontextprotocol/client";
import { StdioClientTransport } from "@modelcontextprotocol/client/stdio";
import { watch } from "../src/agent/watch.ts";

/** Talks to the real server process, as an agent does. The tasks behind it are tested in flow.test.ts. */
const agent = new Client({ name: "test", version: "1" });

beforeAll(() =>
  agent.connect(
    new StdioClientTransport({
      command: "node",
      args: ["--experimental-strip-types", "--no-warnings", "src/agent/mcp.ts"],
      stderr: "ignore",
    }),
  ),
);
afterAll(() => agent.close());

test("the agent server offers four tools and says what they cannot protect", async () => {
  const { tools } = await agent.listTools();
  expect(tools.map(({ name }) => name)).toEqual([
    "find_projects",
    "report_hole",
    "read_letters",
    "answer_letter",
  ]);
  expect(agent.getInstructions()).toContain("so does the company that runs your model");
});

test("a wrong code or project is refused before anything connects", async () => {
  const report = { severity: "low", title: "t", body: "b" };
  for (const call of [
    { name: "read_letters", arguments: { code: "not a code" } },
    { name: "answer_letter", arguments: { code: "x", envelope: 0, text: "Hi" } },
    { name: "report_hole", arguments: { project: "somewhere", ...report } },
    { name: "report_hole", arguments: { project: "1", ...report, body: " " } },
  ]) {
    expect(await agent.callTool(call)).toMatchObject({ isError: true });
  }
});

test("the watcher reports only new letters, and a failed look loses none", async () => {
  const letter = (envelope: number) => ({ envelope, kind: "report" });
  const looks = [[letter(1)], [letter(1)], null, [letter(1), letter(5)], [letter(1), letter(5)]];
  const look = async () => {
    const found = looks.shift();
    if (!found) throw new Error("Nym is away.");
    return found;
  };
  const news = watch(look, async () => {});
  const heard = [];
  for (let i = 0; i < 5; i++) heard.push((await news.next()).value);
  expect(heard).toEqual([
    { first: [letter(1)] },
    { fresh: [] },
    { failed: "Nym is away." },
    { fresh: [letter(5)] },
    { fresh: [] },
  ]);
});
