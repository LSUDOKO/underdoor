// SPDX-License-Identifier: MIT
pragma solidity 0.8.30;

import {Script, console} from "forge-std/Script.sol";
import {Underdoor} from "../src/Underdoor.sol";

contract Deploy is Script {
    /// @dev ERC-8004 identity registry on BSC testnet.
    address private constant IDENTITY_REGISTRY = 0x8004A818BFB912233c491871b3d84c89A494BD9e;
    /// @dev About a million hashes, a few seconds in a browser.
    uint256 private constant STAMP_BITS = 20;

    function run() external {
        vm.startBroadcast();
        Underdoor door = new Underdoor(IDENTITY_REGISTRY, STAMP_BITS);
        vm.stopBroadcast();
        console.log("Underdoor", address(door));
        console.log("block", block.number);
    }
}
