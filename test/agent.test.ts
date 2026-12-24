import { afterAll, beforeAll, expect, test } from "bun:test";
import { Client } from "@modelcontextprotocol/client";
import { StdioClientTransport } from "@modelcontextprotocol/client/stdio";
import { throughNym } from "../src/agent/nym.ts";
import { watch } from "../src/agent/watch.ts";
import { newCode, parseCode } from "../src/core/code.ts";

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

test("the agent server offers five tools and says what they cannot protect", async () => {
  const { tools } = await agent.listTools();
  expect(tools.map(({ name }) => name)).toEqual([
    "find_projects",
    "new_return_code",
    "report_hole",
    "read_letters",
    "answer_letter",
  ]);
  expect(agent.getInstructions()).toContain("so does the company that runs your model");
});

test("a wrong code or project is refused before anything connects", async () => {
  const report = { severity: "low", title: "t", body: "b", returnCode: newCode() };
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

test("a return code needs no connection, and a report needs a code", async () => {
  const { content } = await agent.callTool({ name: "new_return_code", arguments: {} });
  const [first] = content;
  expect(first?.type === "text" && parseCode(first.text)).toBeTruthy();
  const report = { project: "1", severity: "low", title: "t", body: "b" };
  expect(await agent.callTool({ name: "report_hole", arguments: report })).toMatchObject({ isError: true });
});

test("a process that cannot connect is replaced, and one that connects is not", async () => {
  const program = new URL("./fixtures/slow-nym.ts", import.meta.url);
  const tries: number[] = [];
  const options = { program, connectMs: 1_500, onConnecting: (n: number) => void tries.push(n) };
  const task = { kind: "find", search: "never" } as const;
  await expect(throughNym(task, options)).rejects.toThrow("Nothing was sent.");
  expect(tries).toEqual([1, 2, 3]);
  expect(await throughNym({ ...task, search: "connects" }, options)).toBe("done");
  expect(tries).toEqual([1, 2, 3, 1]);
  tries.length = 0;
  await expect(throughNym({ ...task, search: "bad exit" }, options)).rejects.toThrow("Nothing was sent.");
  expect(tries).toEqual([1, 2, 3]);
  tries.length = 0;
  const sending = throughNym({ ...task, search: "bad exit while sending" }, options);
  await expect(sending).rejects.toThrow(/^The exit is silent\.$/);
  expect(tries).toEqual([1]);
  await expect(throughNym({ ...task, search: "dies" }, options)).rejects.toThrow("before the task was done");
}, 20_000);
