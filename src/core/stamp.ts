import { keccak_256 } from "@noble/hashes/sha3.js";
import { encodeAbiParameters, type Hex, hexToBytes } from "viem";
import type { Door } from "./door.ts";

const preimage = (door: Door, id: Hex) =>
  hexToBytes(
    encodeAbiParameters(
      [{ type: "uint256" }, { type: "address" }, { type: "bytes32" }, { type: "uint256" }],
      [BigInt(door.chainId), door.address, id, 0n],
    ),
  );

function leadingZeroBits(hash: Uint8Array): number {
  let bits = 0;
  for (const byte of hash) {
    if (byte !== 0) return bits + Math.clz32(byte) - 24;
    bits += 8;
  }
  return bits;
}

/** Searches for a proof-of-work stamp. Same check as `Underdoor.isStamped`. Blocks, so browsers run it in a worker. */
export function findStamp(door: Door, id: Hex): bigint {
  const bytes = preimage(door, id);
  const view = new DataView(bytes.buffer);
  for (let stamp = 0; stamp <= 0xffffffff; stamp++) {
    view.setUint32(bytes.length - 4, stamp);
    if (leadingZeroBits(keccak_256(bytes)) >= door.stampBits) return BigInt(stamp);
  }
  throw new Error("No stamp found.");
}

export function isStamped(door: Door, id: Hex, stamp: bigint): boolean {
  if (stamp < 0n || stamp > 0xffffffffn) return false;
  const bytes = preimage(door, id);
  new DataView(bytes.buffer).setUint32(bytes.length - 4, Number(stamp));
  return leadingZeroBits(keccak_256(bytes)) >= door.stampBits;
}
