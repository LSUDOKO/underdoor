import { Chacha20Poly1305 } from "@hpke/chacha20poly1305";
import { CipherSuite, HkdfSha256 } from "@hpke/core";
import { DhkemX25519HkdfSha256 } from "@hpke/dhkem-x25519";
import * as v from "valibot";
import { bytesToHex, concat, type Hex, hexToBytes, keccak256 } from "viem";
import { ENVELOPE_SIZE } from "./door.ts";

/**
 * Envelope, always 4096 bytes, no recipient and no message type visible:
 *
 *   commitment 32 | HPKE encapsulated key 32 | ciphertext 4032
 *
 * Inside the ciphertext:
 *
 *   return key 32 | salt 32 | text length 2 | message JSON | zero padding
 *
 * The commitment is keccak256(salt | length | JSON). It binds the envelope to one message, so a reporter can
 * later open it in public and show what they wrote and when. The random salt keeps it from being guessed.
 *
 * Answers are sealed to the return key. Whoever knows it can pose as the project, so the commitment leaves it out and
 * a published proof never contains it.
 */
const COMMITMENT = 32;
const ENCAPSULATED = 32;
const TAG = 16;
const RETURN_KEY = 32;
const SALT = 32;
const PLAINTEXT = ENVELOPE_SIZE - COMMITMENT - ENCAPSULATED - TAG;
export const MAX_MESSAGE_BYTES = PLAINTEXT - RETURN_KEY - SALT - 2;

const INFO = new TextEncoder().encode("underdoor/v1");
const kem = new DhkemX25519HkdfSha256();
const suite = new CipherSuite({ kem, kdf: new HkdfSha256(), aead: new Chacha20Poly1305() });

const Address = v.pipe(
  v.string(),
  v.regex(/^0x[0-9a-fA-F]{40}$/),
  v.transform((x) => x as Hex),
);
export const SEVERITIES = ["critical", "high", "medium", "low"] as const;

const Message = v.variant("kind", [
  v.object({
    kind: v.literal("report"),
    target: Address,
    agentId: v.pipe(v.string(), v.regex(/^\d{1,78}$/)),
    severity: v.picklist(SEVERITIES),
    title: v.string(),
    body: v.string(),
  }),
  v.object({ kind: v.literal("followup"), body: v.string() }),
  v.object({ kind: v.literal("reply"), body: v.string() }),
]);
export type Message = v.InferOutput<typeof Message>;

/** An opened envelope. `opening` is the exact byte string behind the commitment. */
export type Opened = { message: Message; opening: Hex };

/** `returnKey` names the conversation: the reporter's key in a report or follow-up, the project's in a reply. */
export type Received = Opened & { returnKey: Hex };

export type Keys = { publicKey: Hex; privateKey: CryptoKey };

/** Derives an X25519 key pair from a secret, so one short code can restore everything. */
export async function keysFrom(secret: Uint8Array): Promise<Keys> {
  const pair = await kem.deriveKeyPair(new Uint8Array(secret).buffer);
  return {
    publicKey: bytesToHex(new Uint8Array(await kem.serializePublicKey(pair.publicKey))),
    privateKey: pair.privateKey,
  };
}

export class MessageTooLong extends Error {
  readonly over: number;
  constructor(over: number) {
    super(`The message is ${over} bytes too long.`);
    this.over = over;
  }
}

export const messageBytes = (message: Message) => new TextEncoder().encode(JSON.stringify(message)).length;

export async function seal(
  to: Hex,
  message: Message,
  returnKey: Hex,
): Promise<{ envelope: Hex; opening: Hex }> {
  const text = new TextEncoder().encode(JSON.stringify(message));
  if (text.length > MAX_MESSAGE_BYTES) throw new MessageTooLong(text.length - MAX_MESSAGE_BYTES);

  const plaintext = new Uint8Array(PLAINTEXT);
  plaintext.set(hexToBytes(returnKey, { size: RETURN_KEY }));
  const committed = plaintext.subarray(RETURN_KEY, RETURN_KEY + SALT + 2 + text.length);
  crypto.getRandomValues(committed.subarray(0, SALT));
  new DataView(plaintext.buffer).setUint16(RETURN_KEY + SALT, text.length);
  committed.set(text, SALT + 2);
  const commitment = keccak256(committed, "bytes");

  const recipientPublicKey = await kem.deserializePublicKey(new Uint8Array(hexToBytes(to)).buffer);
  const sender = await suite.createSenderContext({ recipientPublicKey, info: INFO });
  const sealed = await sender.seal(plaintext, commitment);
  return {
    envelope: bytesToHex(concat([commitment, new Uint8Array(sender.enc), new Uint8Array(sealed)])),
    opening: bytesToHex(committed),
  };
}

/** Returns null for envelopes sealed to someone else, which is the normal case. */
export async function open(keys: Keys, envelope: Hex): Promise<Received | null> {
  const bytes = hexToBytes(envelope);
  if (bytes.length !== ENVELOPE_SIZE) return null;
  const commitment = bytes.slice(0, COMMITMENT);
  let plaintext: Uint8Array;
  try {
    const recipient = await suite.createRecipientContext({
      recipientKey: keys.privateKey,
      enc: bytes.slice(COMMITMENT, COMMITMENT + ENCAPSULATED),
      info: INFO,
    });
    plaintext = new Uint8Array(await recipient.open(bytes.slice(COMMITMENT + ENCAPSULATED), commitment));
  } catch {
    return null;
  }
  const length = new DataView(plaintext.buffer).getUint16(RETURN_KEY + SALT);
  const opening = bytesToHex(plaintext.slice(RETURN_KEY, RETURN_KEY + SALT + 2 + length));
  const opened = openCommitment(bytesToHex(commitment), opening);
  return opened && { ...opened, returnKey: bytesToHex(plaintext.slice(0, RETURN_KEY)) };
}

/** Checks an opening against a commitment. Anyone can run this, no key needed. */
export function openCommitment(commitment: Hex, opening: Hex): Opened | null {
  if (keccak256(opening) !== commitment) return null;
  try {
    const text = new TextDecoder("utf-8", { fatal: true }).decode(hexToBytes(opening).slice(SALT + 2));
    const parsed = v.safeParse(Message, JSON.parse(text));
    return parsed.success ? { message: parsed.output, opening } : null;
  } catch {
    return null;
  }
}

export const commitmentOf = (envelope: Hex): Hex => `0x${envelope.slice(2, 2 + COMMITMENT * 2)}`;
