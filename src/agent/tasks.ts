import * as v from "valibot";
import { keccak256 } from "viem";
import type { Client } from "../core/client.ts";
import { parseCode } from "../core/code.ts";
import { IDENTITY_REGISTRY, parseSubject, plain, sameSubject } from "../core/door.ts";
import { type Keys, keysFrom, type Message, open, SEVERITIES, seal } from "../core/envelope.ts";
import { findStamp } from "../core/stamp.ts";

const Code = v.pipe(
  v.string(),
  v.regex(/^([0-9A-Za-z]{4}[ -]?){8}$/, "This is not an Underdoor code. A code has 8 groups of 4."),
  v.description("A return code or an inbox code: 8 groups of 4 letters and digits."),
);
const Project = v.pipe(
  v.string(),
  v.regex(
    /^(0x[0-9a-fA-F]{40}|[0-9]{1,20})$/,
    "Give a contract address, or the number of an ERC-8004 agent.",
  ),
  v.description("A contract address, or the number of an ERC-8004 agent."),
);
const Text = v.pipe(v.string(), v.regex(/\S/, "This cannot be empty."));

export const Find = v.object({ search: v.optional(v.string(), "") });
export const Report = v.object({
  project: Project,
  severity: v.picklist(SEVERITIES),
  title: Text,
  body: Text,
  returnCode: Code,
});
export const Read = v.object({ code: Code });
export const Answer = v.object({
  code: Code,
  envelope: v.pipe(v.number(), v.integer(), v.minValue(0)),
  text: Text,
});

/** What an agent can do. `report` gets its return code from outside, so that nothing can lose it on the way. */
export type Task =
  | ({ kind: "find" } & v.InferOutput<typeof Find>)
  | ({ kind: "report" } & v.InferOutput<typeof Report>)
  | ({ kind: "read" } & v.InferOutput<typeof Read>)
  | ({ kind: "answer" } & v.InferOutput<typeof Answer>);

function keysOf(code: string): Promise<Keys> {
  const secret = parseCode(code);
  if (!secret) throw new Error("This is not an Underdoor code. Nothing was sent.");
  return keysFrom(secret);
}
const date = (seconds: number) => new Date(seconds * 1000).toISOString();

async function lettersFor(client: Client, keys: Keys) {
  const all = await client.envelopes();
  const opened = await Promise.all(
    all.map(async ({ index, droppedAt, envelope }) => {
      const letter = await open(keys, envelope);
      return letter && { index, droppedAt, ...letter };
    }),
  );
  return opened.flatMap((letter) => letter ?? []);
}

/** Does one task with the same client as the page. The result is plain data for an agent. */
export async function perform(client: Client, task: Task): Promise<unknown> {
  const send = async (to: `0x${string}`, message: Message, keys: Keys) => {
    const { envelope, opening } = await seal(to, message, keys.publicKey);
    const { index, droppedAt } = await client.drop(envelope, findStamp(client.door, keccak256(envelope)));
    return { index, droppedAt: date(droppedAt), opening };
  };

  switch (task.kind) {
    case "find": {
      const wanted = task.search.trim().toLowerCase();
      const projects = (await client.directory()).map(({ target, agentId, name, owner, openedAt }) => ({
        project: target === IDENTITY_REGISTRY ? `${agentId}` : target,
        name: plain(name),
        owner,
        openedAt: date(openedAt),
      }));
      return projects.filter((project) =>
        Object.values(project).some((value) => value.toLowerCase().includes(wanted)),
      );
    }
    case "report": {
      const { project, severity, title, body, returnCode } = task;
      const subject = parseSubject(project);
      const inbox = subject && (await client.directory()).find((entry) => sameSubject(entry, subject));
      if (!inbox) throw new Error("This project has no open inbox on Underdoor. Nothing was sent.");
      const { target, agentId } = inbox;
      const message = { kind: "report", target, agentId: `${agentId}`, severity, title, body } as const;
      const { index, droppedAt, opening } = await send(inbox.key, message, await keysOf(returnCode));
      const { address, chainId } = client.door;
      return {
        sentTo: plain(inbox.name),
        envelope: index,
        droppedAt,
        proofFile: { door: address, chainId, index, opening },
      };
    }
    case "read":
      return (await lettersFor(client, await keysOf(task.code))).map(
        ({ index, droppedAt, returnKey, message }) => ({
          envelope: index,
          droppedAt: date(droppedAt),
          conversation: returnKey,
          ...message,
        }),
      );
    case "answer": {
      const keys = await keysOf(task.code);
      const letter = (await lettersFor(client, keys)).find(({ index }) => index === task.envelope);
      if (!letter) throw new Error(`This code does not open envelope ${task.envelope}. Nothing was sent.`);
      const fromProject = letter.message.kind === "reply" || letter.message.kind === "badge";
      const kind = fromProject ? "followup" : "reply";
      const { index, droppedAt } = await send(letter.returnKey, { kind, body: task.text }, keys);
      return { envelope: index, droppedAt };
    }
  }
}
