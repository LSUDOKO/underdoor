/**
 * Watches one inbox, or the answers to one report, and tells you when a new letter arrives.
 *
 *   bun run watch            asks for the code, looks about every 15 minutes
 *   bun run watch 60         about every 60 minutes
 *
 * It alerts on this computer only. A message to a chat or mail service would be a new connection outside Nym.
 */
import { execFile } from "node:child_process";
import { platform } from "node:os";
import { createInterface } from "node:readline/promises";
import { setTimeout as sleep } from "node:timers/promises";
import * as v from "valibot";
import { throughNym } from "./nym.ts";
import { Read } from "./tasks.ts";

const Letters = v.array(v.object({ envelope: v.number(), kind: v.string() }));
export type Letters = v.InferOutput<typeof Letters>;

/** The first look only learns what is there. A failed look changes nothing, and the next one catches up. */
export async function* watch(
  look: () => Promise<Letters>,
  wait: () => Promise<unknown>,
): AsyncGenerator<{ first: Letters } | { fresh: Letters } | { failed: string }> {
  let seen: Set<number> | undefined;
  while (true) {
    try {
      const letters = await look();
      const fresh = letters.filter(({ envelope }) => !seen?.has(envelope));
      yield seen ? { fresh } : { first: letters };
      seen = new Set(letters.map(({ envelope }) => envelope));
    } catch (error) {
      yield { failed: error instanceof Error ? error.message : String(error) };
    }
    await wait();
  }
}

/** Says that something came, not what. A notification can show on a locked screen. */
function alert(count: number) {
  const text =
    count === 1 ? "A new letter came under the door." : `${count} new letters came under the door.`;
  const ignore = () => {};
  if (platform() === "darwin") {
    execFile("osascript", ["-e", `display notification "${text}" with title "Underdoor"`], ignore);
  } else if (platform() === "linux") {
    execFile("notify-send", ["Underdoor", text], ignore);
  }
  process.stdout.write("\x07");
}

if (import.meta.main) {
  const refuse = (reason: string): never => {
    console.error(reason);
    process.exit(1);
  };
  const minutes = Number(process.argv[2] ?? 15);
  if (!(minutes >= 1 && minutes <= 1440)) refuse("Give a number of minutes between 1 and 1440.");
  const terminal = createInterface({ input: process.stdin, output: process.stdout });
  const typed = process.env.UNDERDOOR_CODE ?? (await terminal.question("Inbox code or return code: "));
  terminal.close();
  const input = v.safeParse(Read, { code: typed.trim() });
  if (!input.success) refuse(input.issues[0].message);
  const code = typed.trim();
  const now = () => new Date().toLocaleTimeString();
  const list = (letters: Letters) => letters.map(({ kind, envelope }) => `${kind} ${envelope}`).join(", ");

  console.log(`Looking through Nym about every ${minutes} minutes. Press Ctrl+C to stop.`);
  const look = async () => v.parse(Letters, await throughNym({ kind: "read", code }));
  // Half to one and a half times the interval, so the looks do not form a pattern.
  const wait = () => sleep(minutes * 60_000 * (0.5 + Math.random()));
  for await (const news of watch(look, wait)) {
    if ("failed" in news) {
      console.log(`${now()}  Could not look: ${news.failed} It will try again through Nym.`);
    } else if ("first" in news) {
      console.log(`${now()}  ${news.first.length} letters so far. ${list(news.first)}`);
    } else if (news.fresh.length) {
      alert(news.fresh.length);
      console.log(`${now()}  New: ${list(news.fresh)}. Open the inbox to read.`);
    } else {
      console.log(`${now()}  Nothing new.`);
    }
  }
}
