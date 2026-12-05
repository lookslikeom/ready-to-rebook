// SPDX-License-Identifier: MIT
pragma solidity 0.8.39;

import {BookingDesk} from "./BookingDesk.sol";
import {InspectionTypes} from "./InspectionTypes.sol";
import {IOmniSystem} from "./IOmniSystem.sol";

/// @notice Runs natively on Reactive Omni. The only off-chain participant is the photo inspector.
contract InspectionRelay {
    error Unauthorized();
    error AlreadyConfigured();
    error BadConfiguration();
    error TransferFailed();

    uint256 private constant IGNORE = 0xa65f96fc951c35ead38878e0f0b7a3c744a6f5ccc1476b313353ce31712313ad;
    uint256 public constant INSPECTION_TOPIC = uint256(keccak256(
        "InspectionRecorded(bytes32,bytes32,(uint64,uint64,uint8,uint8,bytes32))"
    ));

    IOmniSystem public immutable system;
    address public immutable owner;
    uint256 public immutable originChainId;
    address public immutable registry;
    uint256 public immutable destinationChainId;
    address public destination;

    event InspectionForwarded(
        bytes32 indexed originTx, bytes32 indexed kitId, bytes32 indexed inspectionId, uint64 sequence
    );

    constructor(address system_, uint256 originChainId_, address registry_, uint256 destinationChainId_) payable {
        if (system_ == address(0) || originChainId_ == 0 || registry_ == address(0) || destinationChainId_ == 0)
            revert BadConfiguration();
        system = IOmniSystem(system_);
        owner = msg.sender;
        originChainId = originChainId_;
        registry = registry_;
        destinationChainId = destinationChainId_;
    }

    function configure(address destination_) external {
        if (msg.sender != owner) revert Unauthorized();
        if (destination != address(0)) revert AlreadyConfigured();
        if (destination_ == address(0)) revert BadConfiguration();
        destination = destination_;
        system.subscribe(originChainId, registry, INSPECTION_TOPIC, IGNORE, IGNORE, IGNORE);
    }

    function react(IOmniSystem.LogRecord calldata log) external {
        if (msg.sender != address(system)) revert Unauthorized();

        if (destination == address(0) || log.chainId != originChainId || log.contractAddress != registry
            || log.topic0 != INSPECTION_TOPIC || log.opCode != 3) return;

        InspectionTypes.Decision memory decision = abi.decode(log.data, (InspectionTypes.Decision));
        bytes32 kitId = bytes32(log.topic1);
        bytes32 inspectionId = bytes32(log.topic2);
        bytes32 originTx = bytes32(log.txHash);

        system.requestCallbackV_1_0(IOmniSystem.CallbackConfiguration({
            chainId: destinationChainId,
            recipient: destination,
            gasLimit: 1_000_000,
            payload: abi.encodeCall(BookingDesk.applyInspection, (address(0), kitId, inspectionId, decision, originTx))
        }));

        emit InspectionForwarded(originTx, kitId, inspectionId, decision.sequence);
    }

    receive() external payable {}

    function pay(uint256 amount) external {
        if (msg.sender != address(system)) revert Unauthorized();
        (bool sent,) = payable(address(system)).call{value: amount}("");
        if (!sent) revert TransferFailed();
    }
}
