import { type Address, getAddress, type Hex, parseAbi } from "viem";

/** ERC-8004 identity registry on BSC testnet. Anyone can register there for free through MegaFuel. */
export const IDENTITY_REGISTRY: Address = "0x8004A818BFB912233c491871b3d84c89A494BD9e";

export const ENVELOPE_SIZE = 4096;

export const doorAbi = parseAbi([
  "struct Inbox { address target; uint64 openedAt; uint256 agentId; bytes32 key; address owner; string name; }",
  "struct Envelope { uint64 droppedAt; bytes data; }",
  "function openInbox(address target, uint256 agentId, bytes32 key, string name, address owner, bytes signature) returns (uint256 index)",
  "function drop(bytes envelope, uint256 stamp) returns (uint256 index)",
  "function nonces(address owner) view returns (uint256)",
  "function controls(address owner, address target, uint256 agentId) view returns (bool)",
  "function inboxCount() view returns (uint256)",
  "function envelopeCount() view returns (uint256)",
  "function inboxes(uint256 from, uint256 count) view returns (Inbox[] list)",
  "function envelopes(uint256 from, uint256 count) view returns (Envelope[] list)",
  "function find(bytes32 id) view returns (uint256 index, uint64 droppedAt)",
  "function STAMP_BITS() view returns (uint256)",
  "error NotOwner()",
  "error BadSignature()",
  "error BadName()",
  "error BadSize()",
  "error BadStamp()",
  "error AlreadyDropped(uint256 index)",
  "error NotDropped()",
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

export function openInboxTypedData(
  door: Door,
  message: Subject & { key: Hex; name: string; owner: Address; nonce: bigint },
) {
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
      ],
    },
    primaryType: "OpenInbox",
    message,
  } as const;
}
