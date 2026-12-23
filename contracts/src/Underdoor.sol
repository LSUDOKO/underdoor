// SPDX-License-Identifier: MIT
pragma solidity 0.8.30;

import {EIP712} from "@openzeppelin/contracts/utils/cryptography/EIP712.sol";
import {SignatureChecker} from "@openzeppelin/contracts/utils/cryptography/SignatureChecker.sol";

/// @title Underdoor
/// @notice Sealed security reports for BNB Chain projects.
/// A project opens an inbox by proving it controls a contract or an ERC-8004 agent.
/// Anyone can drop an envelope. Every envelope has the same size and names no recipient,
/// so a report cannot be told apart from a reply, and nobody learns which project it is for.
contract Underdoor is EIP712 {
    /// @dev `agentId` is only read when `target` is the ERC-8004 identity registry.
    struct Inbox {
        address target;
        uint64 openedAt;
        uint256 agentId;
        bytes32 key;
        address owner;
        string name;
    }

    struct Envelope {
        uint64 droppedAt;
        bytes data;
    }

    struct Slot {
        address store;
        uint64 droppedAt;
    }

    uint256 public constant ENVELOPE_SIZE = 4096;
    uint256 public constant MAX_NAME = 64;
    uint256 private constant PROBE_GAS = 100_000;
    bytes32 private constant OPEN_TYPEHASH =
        keccak256("OpenInbox(address target,uint256 agentId,bytes32 key,string name,address owner,uint256 nonce)");

    address public immutable IDENTITY_REGISTRY;
    /// @notice Leading zero bits a stamp hash needs. The stamp is the only spam cost, so the reporter needs no funds.
    uint256 public immutable STAMP_BITS;

    mapping(address owner => uint256) public nonces;
    Inbox[] private _inboxes;
    Slot[] private _slots;
    /// @dev Envelope hash to index plus one. Zero means never dropped.
    mapping(bytes32 id => uint256) private _indexPlusOne;

    event InboxOpened(uint256 indexed index, address indexed target, uint256 agentId, bytes32 key);
    event Dropped(uint256 indexed index, bytes32 indexed id);

    error NotOwner();
    error BadSignature();
    error BadName();
    error BadSize();
    error BadStamp();
    error AlreadyDropped(uint256 index);
    error NotDropped();
    error StoreFailed();

    constructor(address identityRegistry, uint256 stampBits) EIP712("Underdoor", "1") {
        IDENTITY_REGISTRY = identityRegistry;
        STAMP_BITS = stampBits;
    }

    /// @notice Publish the key reports about `target` are sealed to. The newest entry for a target replaces older ones,
    /// and a zero key closes the inbox. The owner signs, anyone may submit, so the project needs no gas.
    function openInbox(
        address target,
        uint256 agentId,
        bytes32 key,
        string calldata name,
        address owner,
        bytes calldata signature
    ) external returns (uint256 index) {
        if (bytes(name).length == 0 || bytes(name).length > MAX_NAME) revert BadName();
        bytes32 digest = _hashTypedDataV4(
            keccak256(abi.encode(OPEN_TYPEHASH, target, agentId, key, keccak256(bytes(name)), owner, nonces[owner]++))
        );
        if (!SignatureChecker.isValidSignatureNow(owner, digest, signature)) revert BadSignature();
        if (!controls(owner, target, agentId)) revert NotOwner();

        index = _inboxes.length;
        _inboxes.push(Inbox(target, uint64(block.timestamp), agentId, key, owner, name));
        emit InboxOpened(index, target, agentId, key);
    }

    /// @notice Drop a sealed envelope. Reports, replies and follow-ups all use this one function.
    function drop(bytes calldata envelope, uint256 stamp) external returns (uint256 index) {
        if (envelope.length != ENVELOPE_SIZE) revert BadSize();
        bytes32 id = keccak256(envelope);
        if (_indexPlusOne[id] != 0) revert AlreadyDropped(_indexPlusOne[id] - 1);
        if (!isStamped(id, stamp)) revert BadStamp();

        // The envelope is stored as contract code: far cheaper than storage slots, and readable with a plain
        // eth_call on any RPC server, where event history is often limited to recent blocks.
        // 0x00 (STOP) comes first so the stored bytes can never run.
        bytes memory creation = abi.encodePacked(hex"600B5981380380925939F3", hex"00", envelope);
        address store;
        assembly ("memory-safe") {
            store := create(0, add(creation, 0x20), mload(creation))
        }
        if (store == address(0)) revert StoreFailed();

        index = _slots.length;
        _slots.push(Slot(store, uint64(block.timestamp)));
        _indexPlusOne[id] = index + 1;
        emit Dropped(index, id);
    }

    function isStamped(bytes32 id, uint256 stamp) public view returns (bool) {
        return uint256(keccak256(abi.encode(block.chainid, address(this), id, stamp))) >> (256 - STAMP_BITS) == 0;
    }

    /// @notice True when `owner` controls the target: ERC-8004 agent owner, `owner()`, or default admin role.
    function controls(address owner, address target, uint256 agentId) public view returns (bool) {
        if (owner == address(0)) return false;
        if (target == IDENTITY_REGISTRY) {
            return _answers(target, abi.encodeWithSignature("ownerOf(uint256)", agentId), uint160(owner));
        }
        if (agentId != 0) return false;
        return _answers(target, abi.encodeWithSignature("owner()"), uint160(owner))
            || _answers(target, abi.encodeWithSignature("hasRole(bytes32,address)", bytes32(0), owner), 1);
    }

    function inboxCount() external view returns (uint256) {
        return _inboxes.length;
    }

    function envelopeCount() external view returns (uint256) {
        return _slots.length;
    }

    /// @notice Up to `count` inboxes starting at `from`. Clients read the whole list, so no server learns which one matters.
    function inboxes(uint256 from, uint256 count) external view returns (Inbox[] memory list) {
        list = new Inbox[](_span(from, count, _inboxes.length));
        for (uint256 i; i < list.length; ++i) {
            list[i] = _inboxes[from + i];
        }
    }

    /// @notice Up to `count` envelopes starting at `from`.
    function envelopes(uint256 from, uint256 count) external view returns (Envelope[] memory list) {
        list = new Envelope[](_span(from, count, _slots.length));
        for (uint256 i; i < list.length; ++i) {
            Slot memory slot = _slots[from + i];
            bytes memory data = new bytes(ENVELOPE_SIZE);
            address store = slot.store;
            assembly ("memory-safe") {
                extcodecopy(store, add(data, 0x20), 1, mload(data))
            }
            list[i] = Envelope(slot.droppedAt, data);
        }
    }

    /// @notice When an envelope was dropped. A reporter uses this to show what they knew and by when.
    function find(bytes32 id) external view returns (uint256 index, uint64 droppedAt) {
        if (_indexPlusOne[id] == 0) revert NotDropped();
        index = _indexPlusOne[id] - 1;
        droppedAt = _slots[index].droppedAt;
    }

    function domainSeparator() external view returns (bytes32) {
        return _domainSeparatorV4();
    }

    function _span(uint256 from, uint256 count, uint256 length) private pure returns (uint256) {
        if (from >= length) return 0;
        return count < length - from ? count : length - from;
    }

    /// @dev Targets are arbitrary contracts. A call that fails or returns something odd is a "no", never a revert.
    /// The gas cap stops a hostile target from burning everything the relay paid for.
    function _answers(address target, bytes memory query, uint256 expected) private view returns (bool) {
        if (target.code.length == 0) return false;
        (bool ok, bytes memory out) = target.staticcall{gas: PROBE_GAS}(query);
        return ok && out.length == 32 && abi.decode(out, (uint256)) == expected;
    }
}
