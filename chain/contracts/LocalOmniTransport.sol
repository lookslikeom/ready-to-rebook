// SPDX-License-Identifier: MIT
pragma solidity 0.8.39;

import {IOmniSystem} from "./IOmniSystem.sol";

/// @notice Local test transport. Never deployed by the native Omni deployment script.
contract LocalOmniTransport is IOmniSystem {
    error OnlyOperator();
    error InvalidRequest();

    struct Pending {
        address recipient;
        bytes payload;
    }

    address public immutable operator = msg.sender;
    mapping(bytes32 id => Pending) private requests;
    bytes32 private activeOrigin;

    event CallbackQueued(bytes32 indexed originTx, address indexed relay);

    function subscribe(uint256, address, uint256, uint256, uint256, uint256) external pure {}

    function deliverOrigin(address relay, IOmniSystem.LogRecord calldata log) external {
        if (msg.sender != operator) revert OnlyOperator();
        activeOrigin = bytes32(log.txHash);
        (bool ok, bytes memory result) = relay.call(abi.encodeWithSignature(
            "react((uint256,address,uint256,uint256,uint256,uint256,bytes,uint256,uint256,uint256,uint256,uint256))",
            log
        ));
        if (!ok) assembly ("memory-safe") { revert(add(result, 0x20), mload(result)) }
        activeOrigin = bytes32(0);
    }

    function requestCallbackV_1_0(CallbackConfiguration memory configuration) external {
        if (activeOrigin == bytes32(0) || configuration.payload.length < 36
            || requests[activeOrigin].recipient != address(0)) revert InvalidRequest();

        bytes memory payload = configuration.payload;
        address relay = msg.sender;
        // Skip the size and the first four bytes of the selector to replace the first ABI word.
        assembly ("memory-safe") { mstore(add(payload, 36), relay) }
        requests[activeOrigin] = Pending(configuration.recipient, payload);
        emit CallbackQueued(activeOrigin, relay);
    }

    function deliverCallback(bytes32 originTx) external {
        if (msg.sender != operator) revert OnlyOperator();
        Pending memory request = requests[originTx];
        if (request.recipient == address(0)) revert InvalidRequest();
        delete requests[originTx];
        (bool ok, bytes memory result) = request.recipient.call(request.payload);
        if (!ok) assembly ("memory-safe") { revert(add(result, 0x20), mload(result)) }
    }

    receive() external payable {}
}
