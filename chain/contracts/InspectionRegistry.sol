// SPDX-License-Identifier: MIT
pragma solidity 0.8.39;

import {InspectionTypes} from "./InspectionTypes.sol";

/// @notice Origin chain. Only the configured inspection service can attest to a photo.
contract InspectionRegistry {
    error Unauthorized();
    error InvalidEvidence();
    error DuplicateInspection();

    address public immutable inspector;
    mapping(bytes32 kit => uint64) public sequenceOf;
    mapping(bytes32 inspection => bool) public recorded;

    event InspectionRecorded(
        bytes32 indexed kitId,
        bytes32 indexed inspectionId,
        InspectionTypes.Decision decision
    );

    constructor(address inspector_) {
        if (inspector_ == address(0)) revert Unauthorized();
        inspector = inspector_;
    }

    function record(
        bytes32 kitId,
        bytes32 inspectionId,
        uint64 expiresAt,
        uint8 knownMask,
        uint8 presentMask,
        bytes32 photoHash
    ) external {
        if (msg.sender != inspector) revert Unauthorized();
        if (recorded[inspectionId]) revert DuplicateInspection();
        if (
            kitId == bytes32(0) || inspectionId == bytes32(0) || photoHash == bytes32(0)
                || expiresAt <= block.timestamp || expiresAt > block.timestamp + 1 hours
                || (knownMask & ~InspectionTypes.REQUIRED) != 0 || (presentMask & ~knownMask) != 0
        ) revert InvalidEvidence();

        recorded[inspectionId] = true;
        uint64 sequence = ++sequenceOf[kitId];
        emit InspectionRecorded(
            kitId,
            inspectionId,
            InspectionTypes.Decision(sequence, expiresAt, knownMask, presentMask, photoHash)
        );
    }
}
