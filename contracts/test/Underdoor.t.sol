// SPDX-License-Identifier: MIT
pragma solidity 0.8.30;

import {Test} from "forge-std/Test.sol";
import {Ownable} from "@openzeppelin/contracts/access/Ownable.sol";
import {AccessControl} from "@openzeppelin/contracts/access/AccessControl.sol";
import {ERC721} from "@openzeppelin/contracts/token/ERC721/ERC721.sol";
import {ECDSA} from "@openzeppelin/contracts/utils/cryptography/ECDSA.sol";
import {Underdoor} from "../src/Underdoor.sol";

contract OwnedProject is Ownable {
    constructor(address owner) Ownable(owner) {}
}

contract RoleProject is AccessControl {
    constructor(address admin) {
        _grantRole(DEFAULT_ADMIN_ROLE, admin);
    }
}

contract Agents is ERC721("AgentIdentity", "AGENT") {
    uint256 private last;

    function mint(address to, uint256 id) external {
        _mint(to, id);
    }

    function register(string calldata) external returns (uint256 id) {
        id = ++last;
        _mint(msg.sender, id);
    }
}

/// @dev ERC-1271 wallet with one signer, standing in for a Safe.
contract Multisig {
    address private immutable SIGNER;

    constructor(address signer) {
        SIGNER = signer;
    }

    function isValidSignature(bytes32 hash, bytes calldata signature) external view returns (bytes4) {
        return ECDSA.recover(hash, signature) == SIGNER ? this.isValidSignature.selector : bytes4(0);
    }
}

contract Hostile {
    fallback() external {
        assembly {
            invalid()
        }
    }
}

contract UnderdoorTest is Test {
    bytes32 private constant KEY = bytes32(uint256(0xabc));

    Underdoor private door;
    Agents private agents;
    address private owner;
    uint256 private ownerPk;
    address private thief;
    uint256 private thiefPk;

    function setUp() public {
        agents = new Agents();
        door = new Underdoor(address(agents), 8);
        (owner, ownerPk) = makeAddrAndKey("owner");
        (thief, thiefPk) = makeAddrAndKey("thief");
    }

    function opening(address target, uint256 agentId, address as_) private view returns (Underdoor.Opening memory) {
        return Underdoor.Opening(target, agentId, KEY, "Vault", as_, block.timestamp + 900);
    }

    function sign(uint256 pk, Underdoor.Opening memory o) private view returns (uint256 stamp, bytes memory) {
        bytes32 digest = door.openingDigest(o);
        while (!door.isStamped(digest, stamp)) ++stamp;
        (uint8 v, bytes32 r, bytes32 s) = vm.sign(pk, digest);
        return (stamp, abi.encodePacked(r, s, v));
    }

    function open(uint256 pk, address target, uint256 agentId, address as_) private returns (uint256) {
        Underdoor.Opening memory o = opening(target, agentId, as_);
        (uint256 stamp, bytes memory sig) = sign(pk, o);
        return door.openInbox(o, stamp, sig);
    }

    function refuse(uint256 pk, address target, uint256 agentId, address as_, bytes4 reason) private {
        Underdoor.Opening memory o = opening(target, agentId, as_);
        (uint256 stamp, bytes memory sig) = sign(pk, o);
        vm.expectRevert(reason);
        door.openInbox(o, stamp, sig);
    }

    function envelope(uint256 seed) private view returns (bytes memory data) {
        data = new bytes(door.ENVELOPE_SIZE());
        for (uint256 i; i < data.length; i += 32) {
            bytes32 word = keccak256(abi.encode(seed, i));
            assembly {
                mstore(add(add(data, 0x20), i), word)
            }
        }
    }

    function stampFor(bytes memory data) private view returns (uint256 stamp) {
        while (!door.isStamped(keccak256(data), stamp)) ++stamp;
    }

    function test_contract_owner_opens_an_inbox_someone_else_pays_for() public {
        address target = address(new OwnedProject(owner));
        vm.prank(thief);
        open(ownerPk, target, 0, owner);

        Underdoor.Inbox memory inbox = door.inboxes(0, 10)[0];
        assertEq(inbox.target, target);
        assertEq(inbox.key, KEY);
        assertEq(inbox.owner, owner);
        assertEq(inbox.name, "Vault");
        assertEq(inbox.openedAt, block.timestamp);
    }

    function test_default_admin_opens_an_inbox() public {
        open(ownerPk, address(new RoleProject(owner)), 0, owner);
        assertEq(door.inboxCount(), 1);
    }

    function test_agent_owner_opens_an_inbox() public {
        agents.mint(owner, 7);
        open(ownerPk, address(agents), 7, owner);
        assertEq(door.inboxes(0, 1)[0].agentId, 7);
    }

    function test_multisig_owner_opens_an_inbox() public {
        address safe = address(new Multisig(owner));
        open(ownerPk, address(new OwnedProject(safe)), 0, safe);
        assertEq(door.inboxes(0, 1)[0].owner, safe);
    }

    function test_nobody_can_open_an_inbox_for_a_project_they_do_not_control() public {
        agents.mint(owner, 7);
        address[4] memory targets = [
            address(new OwnedProject(owner)), address(new RoleProject(owner)), address(new Hostile()), address(0xdead)
        ];
        for (uint256 i; i < targets.length; ++i) {
            refuse(thiefPk, targets[i], 0, thief, Underdoor.NotOwner.selector);
        }
        refuse(thiefPk, address(agents), 7, thief, Underdoor.NotOwner.selector);
        refuse(thiefPk, targets[0], 0, owner, Underdoor.BadSignature.selector);
    }

    function test_a_hostile_target_cannot_burn_the_relays_gas() public {
        address target = address(new Hostile());
        uint256 before = gasleft();
        assertFalse(door.controls(thief, target, 0));
        assertLt(before - gasleft(), 250_000);
    }

    /// The stamp is recomputed for the changed text, so only the signature stands in the way.
    function test_relay_cannot_swap_the_key_name_or_deadline() public {
        Underdoor.Opening memory o = opening(address(new OwnedProject(owner)), 0, owner);
        (, bytes memory sig) = sign(ownerPk, o);
        for (uint256 i; i < 3; ++i) {
            Underdoor.Opening memory changed = opening(o.target, 0, owner);
            if (i == 0) changed.key = bytes32(uint256(0xbad));
            if (i == 1) changed.name = "Other";
            if (i == 2) changed.deadline += 1;
            (uint256 stamp,) = sign(thiefPk, changed);
            vm.expectRevert(Underdoor.BadSignature.selector);
            door.openInbox(changed, stamp, sig);
        }
    }

    function test_an_old_signature_cannot_bring_back_an_old_key() public {
        Underdoor.Opening memory o = opening(address(new OwnedProject(owner)), 0, owner);
        (uint256 stamp, bytes memory sig) = sign(ownerPk, o);
        door.openInbox(o, stamp, sig);
        (stamp,) = sign(ownerPk, o);
        vm.expectRevert(Underdoor.BadSignature.selector);
        door.openInbox(o, stamp, sig);
    }

    function test_a_signature_that_was_held_back_expires() public {
        Underdoor.Opening memory o = opening(address(new OwnedProject(owner)), 0, owner);
        (uint256 stamp, bytes memory sig) = sign(ownerPk, o);
        vm.warp(o.deadline + 1);
        vm.expectRevert(Underdoor.Expired.selector);
        door.openInbox(o, stamp, sig);
    }

    function test_an_inbox_needs_its_own_stamp() public {
        Underdoor.Opening memory o = opening(address(new OwnedProject(owner)), 0, owner);
        (uint256 stamp, bytes memory sig) = sign(ownerPk, o);
        while (door.isStamped(door.openingDigest(o), stamp)) ++stamp;
        vm.expectRevert(Underdoor.BadStamp.selector);
        door.openInbox(o, stamp, sig);
    }

    function test_name_length_is_bounded() public {
        Underdoor.Opening memory o = opening(address(new OwnedProject(owner)), 0, owner);
        o.name = "";
        vm.expectRevert(Underdoor.BadName.selector);
        door.openInbox(o, 0, "");
        o.name = string(new bytes(65));
        vm.expectRevert(Underdoor.BadName.selector);
        door.openInbox(o, 0, "");
    }

    function test_dropped_envelopes_read_back_exactly_and_in_order() public {
        bytes[3] memory sent = [envelope(1), envelope(2), envelope(3)];
        for (uint256 i; i < 3; ++i) {
            vm.warp(1000 + i);
            assertEq(door.drop(sent[i], stampFor(sent[i])), i);
        }
        Underdoor.Envelope[] memory page = door.envelopes(1, 50);
        assertEq(page.length, 2);
        assertEq(page[0].data, sent[1]);
        assertEq(page[1].data, sent[2]);
        assertEq(page[1].droppedAt, 1002);
        assertEq(door.envelopes(3, 1).length, 0);
        assertEq(door.envelopesHash(1, 2), keccak256(abi.encode(page)));
    }

    function test_the_same_envelope_lands_once() public {
        bytes memory data = envelope(1);
        uint256 stamp = stampFor(data);
        door.drop(data, stamp);
        vm.expectRevert(abi.encodeWithSelector(Underdoor.AlreadyDropped.selector, 0));
        door.drop(data, stamp);
    }

    function test_envelopes_of_any_other_size_are_refused() public {
        vm.expectRevert(Underdoor.BadSize.selector);
        door.drop(new bytes(1791), 0);
        vm.expectRevert(Underdoor.BadSize.selector);
        door.drop(new bytes(1793), 0);
    }

    function testFuzz_an_unstamped_envelope_is_refused(uint256 seed, uint256 stamp) public {
        bytes memory data = envelope(seed);
        vm.assume(!door.isStamped(keccak256(data), stamp));
        vm.expectRevert(Underdoor.BadStamp.selector);
        door.drop(data, stamp);
    }

    function test_a_stamp_works_on_one_envelope_only() public {
        Underdoor strict = new Underdoor(address(agents), 16);
        bytes32 id = keccak256("a");
        uint256 stamp;
        while (!strict.isStamped(id, stamp)) ++stamp;
        assertFalse(strict.isStamped(keccak256("b"), stamp));
    }
}
