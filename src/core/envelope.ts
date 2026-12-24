import { Chacha20Poly1305 } from "@hpke/chacha20poly1305";
import { CipherSuite, HkdfSha256 } from "@hpke/core";
import { DhkemX25519HkdfSha256 } from "@hpke/dhkem-x25519";
import * as v from "valibot";
import { bytesToHex, concat, type Hex, hexToBytes, isHex, keccak256 } from "viem";
import { ENVELOPE_SIZE } from "./door.ts";

/**
 * Envelope, always 1792 bytes, no recipient and no message type visible:
 *
 *   commitment 32 | HPKE encapsulated key 32 | ciphertext 1728
 *
 * Inside the ciphertext:
 *
 *   return key 32 | salt 32 | text length 2 | compressed message JSON | zero padding
 *
 * The commitment is keccak256(salt | length | compressed JSON). It binds the envelope to one message, so a reporter can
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
/** A few hundred bytes can unpack to gigabytes. Nothing an honest page sends comes near this. */
const MAX_UNPACKED = 64 * 1024;

const INFO = new TextEncoder().encode("underdoor/v2");
const kem = new DhkemX25519HkdfSha256();
const suite = new CipherSuite({ kem, kdf: new HkdfSha256(), aead: new Chacha20Poly1305() });

const Address = v.pipe(
  v.string(),
  v.regex(/^0x[0-9a-fA-F]{40}$/),
  v.transform((x) => x as Hex),
);
export const SEVERITIES = ["critical", "high", "medium", "low"] as const;

const Word = v.custom<Hex>((x) => isHex(x) && x.length === 66, "expected 32 bytes");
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
  /** Where to find the project's public badge for the report in envelope `index`, and the salt that connects them. */
  v.object({
    kind: v.literal("badge"),
    index: v.pipe(v.number(), v.integer(), v.minValue(0)),
    uid: Word,
    salt: Word,
  }),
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

/** The message as it goes into the envelope. The padding hides how well it was compressed. */
export async function pack(message: Message): Promise<Uint8Array<ArrayBuffer>> {
  const text = new Blob([JSON.stringify(message)]).stream();
  return new Uint8Array(
    await new Response(text.pipeThrough(new CompressionStream("deflate-raw"))).arrayBuffer(),
  );
}

async function unpack(bytes: Uint8Array): Promise<string> {
  const packed = new Blob([new Uint8Array(bytes)]).stream();
  const reader = packed.pipeThrough(new DecompressionStream("deflate-raw")).getReader();
  const decoder = new TextDecoder("utf-8", { fatal: true });
  let text = "";
  for (let size = 0; ; ) {
    const { done, value } = await reader.read();
    if (done) return text + decoder.decode();
    size += value.length;
    if (size > MAX_UNPACKED) {
      await reader.cancel();
      throw new Error("The message unpacks to too much text.");
    }
    text += decoder.decode(value, { stream: true });
  }
}

export async function seal(
  to: Hex,
  message: Message,
  returnKey: Hex,
): Promise<{ envelope: Hex; opening: Hex }> {
  const text = await pack(message);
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
  const opened = await openCommitment(bytesToHex(commitment), opening);
  return opened && { ...opened, returnKey: bytesToHex(plaintext.slice(0, RETURN_KEY)) };
}

/** Checks an opening against a commitment. Anyone can run this, no key needed. */
export async function openCommitment(commitment: Hex, opening: Hex): Promise<Opened | null> {
  if (keccak256(opening) !== commitment) return null;
  try {
    const text = await unpack(hexToBytes(opening).slice(SALT + 2));
    const parsed = v.safeParse(Message, JSON.parse(text));
    return parsed.success ? { message: parsed.output, opening } : null;
  } catch {
    return null;
  }
}

export const commitmentOf = (envelope: Hex): Hex => `0x${envelope.slice(2, 2 + COMMITMENT * 2)}`;
