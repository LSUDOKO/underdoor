import {
  type Address,
  concat,
  decodeAbiParameters,
  encodeAbiParameters,
  encodePacked,
  type Hex,
  keccak256,
  parseAbi,
  parseAbiParameters,
  zeroAddress,
  zeroHash,
} from "viem";
import type { Subject } from "./door.ts";

/**
 * A badge is a statement on BNB Attestation Service: the project says that one report was valid and is fixed.
 *
 * It names the project but not the report. It holds a hash of the envelope's commitment and a random salt, and only the
 * project and the reporter know the salt. The reporter decides whether to show it. The project cannot take it back.
 */
export const BAS: Address = "0x6c2270298b1e6046898a322acB3Cbad6F99f7CBD";
export const SCHEMA_REGISTRY: Address = "0x08C8b8417313fF130526862f90cd822B55002D72";
export const SCHEMA = "bytes32 report, address target, uint256 agentId, string verdict";
export const SCHEMA_UID = keccak256(
  encodePacked(["string", "address", "bool"], [SCHEMA, zeroAddress, false]),
);
const VERDICT = "valid and fixed";

export const basAbi = parseAbi([
  "struct Attestation { bytes32 uid; bytes32 schema; uint64 time; uint64 expirationTime; uint64 revocationTime; bytes32 refUID; address recipient; address attester; bool revocable; bytes data; }",
  "struct AttestationRequestData { address recipient; uint64 expirationTime; bool revocable; bytes32 refUID; bytes data; uint256 value; }",
  "struct Signature { uint8 v; bytes32 r; bytes32 s; }",
  "struct DelegatedAttestationRequest { bytes32 schema; AttestationRequestData data; Signature signature; address attester; uint64 deadline; }",
  "function attestByDelegation(DelegatedAttestationRequest request) payable returns (bytes32)",
  "function getAttestation(bytes32 uid) view returns (Attestation)",
  "function getNonce(address account) view returns (uint256)",
  "event Attested(address indexed recipient, address indexed attester, bytes32 uid, bytes32 indexed schemaUID)",
  "error InvalidSignature()",
  "error DeadlineExpired()",
  "error InvalidSchema()",
]);
export const schemaAbi = parseAbi([
  "struct SchemaRecord { bytes32 uid; address resolver; bool revocable; string schema; }",
  "function register(string schema, address resolver, bool revocable) returns (bytes32)",
  "function getSchema(bytes32 uid) view returns (SchemaRecord)",
]);

const FIELDS = parseAbiParameters(SCHEMA);
export type Badge = Subject & { report: Hex };

export const reportHash = (commitment: Hex, salt: Hex) => keccak256(concat([commitment, salt]));
export const encodeBadge = ({ report, target, agentId }: Badge) =>
  encodeAbiParameters(FIELDS, [report, target, agentId, VERDICT]);
export function decodeBadge(data: Hex): Badge | null {
  try {
    const [report, target, agentId, verdict] = decodeAbiParameters(FIELDS, data);
    return verdict === VERDICT ? { report, target, agentId } : null;
  } catch {
    return null;
  }
}

/** The fixed part of every badge. Nobody is named as its recipient. */
export const badgeRequest = (badge: Badge) => ({
  recipient: zeroAddress,
  expirationTime: 0n,
  revocable: false,
  refUID: zeroHash,
  data: encodeBadge(badge),
  value: 0n,
});

/** What a project owner signs. The relay pays, and the contract checks the signature. */
export function badgeTypedData(
  chainId: number,
  badge: Badge,
  signed: { attester: Address; nonce: bigint; deadline: bigint },
) {
  return {
    domain: { name: "EAS", version: "1.3.0", chainId, verifyingContract: BAS },
    types: {
      Attest: [
        { name: "attester", type: "address" },
        { name: "schema", type: "bytes32" },
        { name: "recipient", type: "address" },
        { name: "expirationTime", type: "uint64" },
        { name: "revocable", type: "bool" },
        { name: "refUID", type: "bytes32" },
        { name: "data", type: "bytes" },
        { name: "value", type: "uint256" },
        { name: "nonce", type: "uint256" },
        { name: "deadline", type: "uint64" },
      ],
    },
    primaryType: "Attest",
    message: { ...badgeRequest(badge), schema: SCHEMA_UID, ...signed },
  } as const;
}
