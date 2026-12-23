/**
 * The reporter's return code: 20 random bytes in Crockford base32, shown as 8 groups of 4.
 * It is the only thing a reporter must keep, and it never leaves the page.
 */
const ALPHABET = "0123456789ABCDEFGHJKMNPQRSTVWXYZ";
const BYTES = 20;

export function newCode(): string {
  return formatCode(crypto.getRandomValues(new Uint8Array(BYTES)));
}

export function formatCode(bytes: Uint8Array): string {
  let bits = 0n;
  for (const byte of bytes) bits = (bits << 8n) | BigInt(byte);
  let out = "";
  for (let i = 0; i < 32; i++) {
    out = ALPHABET.charAt(Number(bits & 31n)) + out;
    bits >>= 5n;
  }
  return out.replace(/(.{4})(?=.)/g, "$1-");
}

/** Accepts any spacing and case, and the letters people mix up with digits. Null when it is not a code. */
export function parseCode(input: string): Uint8Array | null {
  const text = input.toUpperCase().replace(/[\s-]/g, "").replace(/O/g, "0").replace(/[IL]/g, "1");
  if (text.length !== 32) return null;
  let bits = 0n;
  for (const char of text) {
    const value = ALPHABET.indexOf(char);
    if (value < 0) return null;
    bits = (bits << 5n) | BigInt(value);
  }
  const bytes = new Uint8Array(BYTES);
  for (let i = BYTES - 1; i >= 0; i--) {
    bytes[i] = Number(bits & 255n);
    bits >>= 8n;
  }
  return bytes;
}
