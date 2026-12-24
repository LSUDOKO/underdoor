import { describe, expect, test } from "bun:test";
import { bytesToHex, concat, type Hex, hexToBytes, keccak256, size } from "viem";
import { formatCode, newCode, parseCode } from "../src/core/code.ts";
import {
  agentCard,
  type Door,
  IDENTITY_REGISTRY,
  parseSubject,
  reportLink,
  securityTxt,
} from "../src/core/door.ts";
import {
  commitmentOf,
  keysFrom,
  MAX_MESSAGE_BYTES,
  type Message,
  MessageTooLong,
  open,
  openCommitment,
  pack,
  seal,
} from "../src/core/envelope.ts";
import { findStamp, isStamped } from "../src/core/stamp.ts";

const secret = (n: number) => new Uint8Array(32).fill(n);
const reply = (body: string): Message => ({ kind: "reply", body });
const returnKey: Hex = `0x${"11".repeat(32)}`;

describe("envelope", () => {
  test("only the recipient can open it", async () => {
    const project = await keysFrom(secret(1));
    const other = await keysFrom(secret(2));
    const { envelope } = await seal(project.publicKey, reply("drain() has no access check"), returnKey);
    expect((await open(project, envelope))?.message).toEqual(reply("drain() has no access check"));
    expect(await open(other, envelope)).toBeNull();
  });

  test("a short reply and a full report look the same from outside", async () => {
    const a = await keysFrom(secret(1));
    const b = await keysFrom(secret(2));
    const report: Message = {
      kind: "report",
      target: "0x000000000000000000000000000000000000dEaD",
      agentId: "0",
      severity: "critical",
      title: "Anyone can drain the vault",
      body: "x".repeat(3000),
    };
    const envelopes = [
      (await seal(a.publicKey, reply("ok"), returnKey)).envelope,
      (await seal(b.publicKey, report, a.publicKey)).envelope,
      (await seal(a.publicKey, reply("ok"), returnKey)).envelope,
    ];
    for (const e of envelopes) {
      expect(size(e)).toBe(1792);
      expect(e).not.toContain(a.publicKey.slice(2));
      expect(e).not.toContain(b.publicKey.slice(2));
    }
    expect(envelopes[0]).not.toBe(envelopes[2]);
  });

  test("a changed byte anywhere makes it unreadable", async () => {
    const keys = await keysFrom(secret(1));
    const { envelope } = await seal(keys.publicKey, reply("ok"), returnKey);
    for (const at of [0, 40, 70, 1791]) {
      const bytes = hexToBytes(envelope);
      bytes[at] = (bytes[at] ?? 0) ^ 1;
      const changed = `0x${Buffer.from(bytes).toString("hex")}` as Hex;
      expect(await open(keys, changed)).toBeNull();
    }
  });

  test("the reporter can prove the content later, and cannot swap it", async () => {
    const keys = await keysFrom(secret(1));
    const { envelope, opening } = await seal(keys.publicKey, reply("found on Monday"), returnKey);
    expect((await open(keys, envelope))?.returnKey).toBe(returnKey);
    expect(opening).not.toContain(returnKey.slice(2));
    expect((await openCommitment(commitmentOf(envelope), opening))?.message).toEqual(
      reply("found on Monday"),
    );
    const other = await seal(keys.publicKey, reply("found on Tuesday"), returnKey);
    expect(await openCommitment(commitmentOf(envelope), other.opening)).toBeNull();
  });

  test("an ordinary report of 2500 letters fits, and one that does not is refused", async () => {
    const keys = await keysFrom(secret(1));
    const lines = Array.from({ length: 50 }, (_, i) => `Step ${i}: call withdraw(${i * 7}) as a stranger.`);
    const report = reply(`${lines.join("\n")}`.padEnd(2500, " and again"));
    const { envelope } = await seal(keys.publicKey, report, returnKey);
    expect((await open(keys, envelope))?.message).toEqual(report);

    const noise = (length: number) =>
      reply(Buffer.from(crypto.getRandomValues(new Uint8Array(length))).toString("base64"));
    const long = noise(2000);
    expect((await pack(long)).length).toBeGreaterThan(MAX_MESSAGE_BYTES);
    await expect(seal(keys.publicKey, long, returnKey)).rejects.toBeInstanceOf(MessageTooLong);
  });

  test("a few bytes that unpack to megabytes are refused", async () => {
    const bomb = concat([new Uint8Array(34), await pack(reply("a".repeat(5_000_000)))]);
    expect(await openCommitment(keccak256(bomb), bytesToHex(bomb))).toBeNull();
    const fine = concat([new Uint8Array(34), await pack(reply("a"))]);
    expect((await openCommitment(keccak256(fine), bytesToHex(fine)))?.message).toEqual(reply("a"));
  });
});

describe("return code", () => {
  test("survives being retyped by hand", () => {
    const code = newCode();
    const bytes = parseCode(code);
    expect(bytes && formatCode(bytes)).toBe(code);
    expect(parseCode(` ${code.toLowerCase().replaceAll("-", " ")} `)).toEqual(bytes);
    expect(parseCode(code.replaceAll("0", "o").replaceAll("1", "l"))).toEqual(bytes);
  });

  test("rejects what is not a code", () => {
    for (const bad of ["", "ABCD", `${newCode()}X`, "U".repeat(32)]) expect(parseCode(bad)).toBeNull();
  });
});

describe("stamp", () => {
  const door: Door = { address: "0x000000000000000000000000000000000000bEEF", chainId: 97, stampBits: 10 };
  test("fits one envelope, one contract and one chain", () => {
    const id = keccak256("0x01");
    const strict = { ...door, stampBits: 14 };
    const stamp = findStamp(strict, id);
    expect(isStamped(strict, id, stamp)).toBe(true);
    expect(isStamped(strict, keccak256("0x02"), stamp)).toBe(false);
    expect(isStamped({ ...strict, chainId: 56 }, id, stamp)).toBe(false);
    expect(isStamped(strict, id, -1n)).toBe(false);
  });
});

test("a project's public link leads back to that project", () => {
  const vault = "0x000000000000000000000000000000000000dEaD";
  for (const subject of [
    { target: vault, agentId: 0n },
    { target: IDENTITY_REGISTRY, agentId: 3404n },
  ] as const) {
    const { pathname, hash } = new URL(reportLink("https://page.test", subject));
    expect(pathname).toBe("/app");
    expect(parseSubject(hash.split("/")[1] ?? "")).toEqual(subject);
  }
  for (const bad of ["", "0x12", "-1", "1e9", `${vault}0`]) expect(parseSubject(bad)).toBeNull();

  const file = securityTxt(
    "https://page.test",
    { target: vault, agentId: 0n },
    new Date("2026-12-24T10:00:00.5Z"),
  );
  expect(file).toContain(`\nContact: https://page.test/app#report/${vault}\n`);
  expect(file).toContain("\nExpires: 2027-12-19T10:00:00Z\n");
});

test("an agent card follows ERC-8004 and says where to report", async () => {
  const card = await (await fetch(agentCard("Tür & Töchter 门", "https://page.test"))).json();
  expect(card).toMatchObject({
    type: "https://eips.ethereum.org/EIPS/eip-8004#registration-v1",
    name: "Tür & Töchter 门",
    services: [{ name: "security", endpoint: "https://page.test" }],
  });
});
