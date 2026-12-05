// SPDX-License-Identifier: MIT
pragma solidity 0.8.39;

import {InspectionTypes} from "./InspectionTypes.sol";

/// @notice Destination chain. A current complete inspection gates a real reservation.
contract BookingDesk {
    error Unauthorized();
    error AlreadyReserved();
    error InspectionChanged();
    error NotBookable();
    error TransferFailed();

    struct Kit {
        InspectionTypes.Decision decision;
        address borrower;
    }

    address public immutable callbackProxy;
    address public immutable inspectionRelay;
    mapping(bytes32 kit => Kit) private kits;

    event InspectionApplied(
        bytes32 indexed originTx, bytes32 indexed kitId, bytes32 indexed inspectionId,
        uint64 sequence, InspectionTypes.Verdict verdict
    );
    event InspectionIgnored(
        bytes32 indexed originTx, bytes32 indexed kitId, bytes32 indexed inspectionId,
        uint64 sequence
    );
    event Reserved(bytes32 indexed kitId, address indexed borrower, uint64 sequence);

    constructor(address callbackProxy_, address inspectionRelay_) payable {
        if (callbackProxy_ == address(0) || inspectionRelay_ == address(0)) revert Unauthorized();
        callbackProxy = callbackProxy_;
        inspectionRelay = inspectionRelay_;
    }

    /// @dev Omni inserts the originating reactive contract in the first ABI slot.
    function applyInspection(
        address sender,
        bytes32 kitId,
        bytes32 inspectionId,
        InspectionTypes.Decision calldata decision,
        bytes32 originTx
    ) external {
        if (msg.sender != callbackProxy || sender != inspectionRelay) revert Unauthorized();

        Kit storage kit = kits[kitId];
        if (kit.borrower != address(0) || decision.sequence <= kit.decision.sequence) {
            emit InspectionIgnored(originTx, kitId, inspectionId, decision.sequence);
            return;
        }

        kit.decision = decision;
        emit InspectionApplied(originTx, kitId, inspectionId, decision.sequence, InspectionTypes.verdict(decision));
    }

    function status(bytes32 kitId)
        external view
        returns (InspectionTypes.Verdict verdict, uint64 sequence, uint64 expiresAt, address borrower, bool bookable)
    {
        Kit storage kit = kits[kitId];
        InspectionTypes.Decision memory decision = kit.decision;
        verdict = decision.sequence == 0 ? InspectionTypes.Verdict.Awaiting : InspectionTypes.verdict(decision);
        bookable = verdict == InspectionTypes.Verdict.Complete && decision.expiresAt > block.timestamp
            && kit.borrower == address(0);
        return (verdict, decision.sequence, decision.expiresAt, kit.borrower, bookable);
    }

    function reserve(bytes32 kitId, uint64 inspectedSequence) external {
        Kit storage kit = kits[kitId];
        if (kit.borrower != address(0)) revert AlreadyReserved();
        if (kit.decision.sequence != inspectedSequence) revert InspectionChanged();
        if (kit.decision.expiresAt <= block.timestamp
            || InspectionTypes.verdict(kit.decision) != InspectionTypes.Verdict.Complete) revert NotBookable();

        kit.borrower = msg.sender;
        emit Reserved(kitId, msg.sender, inspectedSequence);
    }

    receive() external payable {}

    function pay(uint256 amount) external {
        if (msg.sender != callbackProxy) revert Unauthorized();
        (bool sent,) = payable(callbackProxy).call{value: amount}("");
        if (!sent) revert TransferFailed();
    }
}
