// SPDX-License-Identifier: MIT
pragma solidity 0.8.30;

/// @dev Its own owner, and it accepts every signature. Someone can deploy one for each inbox they want to open.
contract SaysYes {
    function owner() external view returns (address) {
        return address(this);
    }

    function isValidSignature(bytes32, bytes calldata) external view virtual returns (bytes4) {
        return this.isValidSignature.selector;
    }
}

/// @dev Same, but checking a signature costs about ten million gas.
contract BurnsGas is SaysYes {
    function isValidSignature(bytes32, bytes calldata) external view override returns (bytes4) {
        uint256 start = gasleft();
        while (start - gasleft() < 10_000_000) {}
        return this.isValidSignature.selector;
    }
}

/// @dev Accepts the signature in the relay's simulation, where gas is free, and refuses it on chain. The failed
/// transaction restores the nonce, so the same stamp stays valid.
contract FailsOnChain is SaysYes {
    function isValidSignature(bytes32, bytes calldata) external view override returns (bytes4) {
        return tx.gasprice == 0 ? this.isValidSignature.selector : bytes4(0);
    }
}
