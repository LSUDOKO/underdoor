import { type Address, getAddress, type Hex, isAddress, parseAbi } from "viem";

/** ERC-8004 identity registry on BSC testnet. Anyone can register there for free through MegaFuel. */
export const IDENTITY_REGISTRY: Address = "0x8004A818BFB912233c491871b3d84c89A494BD9e";

export const ENVELOPE_SIZE = 1792;

export const doorAbi = parseAbi([
  "struct Inbox { address target; uint64 openedAt; uint256 agentId; bytes32 key; address owner; string name; }",
  "struct Opening { address target; uint256 agentId; bytes32 key; string name; address owner; uint256 deadline; }",
  "struct Envelope { uint64 droppedAt; bytes data; }",
  "function openInbox(Opening opening, uint256 stamp, bytes signature) returns (uint256 index)",
  "function drop(bytes envelope, uint256 stamp) returns (uint256 index)",
  "function nonces(address owner) view returns (uint256)",
  "function controls(address who, address target, uint256 agentId) view returns (bool)",
  "function envelopeCount() view returns (uint256)",
  "function inboxes(uint256 from, uint256 count) view returns (Inbox[] list)",
  "function envelopes(uint256 from, uint256 count) view returns (Envelope[] list)",
  "function envelopesHash(uint256 from, uint256 count) view returns (bytes32)",
  "event InboxOpened(uint256 indexed index, address indexed target, uint256 agentId, bytes32 key)",
  "event Dropped(uint256 indexed index, bytes32 indexed id)",
  "error NotOwner()",
  "error BadSignature()",
  "error BadName()",
  "error Expired()",
  "error BadSize()",
  "error BadStamp()",
  "error AlreadyDropped(uint256 index)",
  "error StoreFailed()",
]);

export const registryAbi = parseAbi([
  "function register(string agentURI) returns (uint256 agentId)",
  "event Transfer(address indexed from, address indexed to, uint256 indexed tokenId)",
]);

export type Door = { address: Address; chainId: number; stampBits: number };

/** The contract or ERC-8004 agent an inbox speaks for. */
export type Subject = { target: Address; agentId: bigint };

export type Inbox = Subject & { key: Hex; name: string; owner: Address; openedAt: number };

export const sameSubject = (a: Subject, b: Subject) =>
  getAddress(a.target) === getAddress(b.target) && a.agentId === b.agentId;

/** Projects choose their own names. Drop invisible and direction-changing characters that could disguise one. */
export const plain = (name: string) => name.replace(/\p{C}/gu, "").trim();

/** An address is a contract, a number is an ERC-8004 agent. */
export function parseSubject(text: string): Subject | null {
  if (isAddress(text)) return { target: getAddress(text), agentId: 0n };
  return /^\d{1,20}$/.test(text) ? { target: IDENTITY_REGISTRY, agentId: BigInt(text) } : null;
}

/** Browsers keep what follows `#` to themselves, so the web host does not learn which project a visitor came for. */
export const reportLink = (page: string, { target, agentId }: Subject) =>
  `${page}/app#report/${target === IDENTITY_REGISTRY ? agentId : target}`;

/** The file that researchers look for at /.well-known/security.txt. RFC 9116 wants an end date within a year. */
export function securityTxt(page: string, subject: Subject, now: Date): string {
  const expires = new Date(now.getTime() + 360 * 24 * 60 * 60 * 1000);
  return `# Sealed reports through Underdoor. No account, no wallet, no IP address.
Contact: ${reportLink(page, subject)}
Expires: ${expires.toISOString().replace(/\.\d+/, "")}
`;
}

/** What a project owner signs to open an inbox. */
export type Opening = Subject & { key: Hex; name: string; owner: Address; deadline: bigint };

export function openInboxTypedData(door: Door, message: Opening & { nonce: bigint }) {
  return {
    domain: { name: "Underdoor", version: "1", chainId: door.chainId, verifyingContract: door.address },
    types: {
      OpenInbox: [
        { name: "target", type: "address" },
        { name: "agentId", type: "uint256" },
        { name: "key", type: "bytes32" },
        { name: "name", type: "string" },
        { name: "owner", type: "address" },
        { name: "nonce", type: "uint256" },
        { name: "deadline", type: "uint256" },
      ],
    },
    primaryType: "OpenInbox",
    message,
  } as const;
}

/**
 * The registration file of an ERC-8004 agent, kept on chain inside its URI. It tells everyone who looks the agent up
 * where to report a security problem. https://eips.ethereum.org/EIPS/eip-8004
 */
export function agentCard(name: string, page: string): string {
  const card = {
    type: "https://eips.ethereum.org/EIPS/eip-8004#registration-v1",
    name,
    description: "Report security problems through Underdoor.",
    image: "",
    services: [{ name: "security", endpoint: page }],
  };
  return `data:application/json;base64,${btoa(String.fromCharCode(...new TextEncoder().encode(JSON.stringify(card))))}`;
}
