// SPDX-License-Identifier: MIT
pragma solidity 0.8.39;

library InspectionTypes {
    uint8 internal constant REQUIRED = 0x07;

    enum Verdict {
        Awaiting,
        Incomplete,
        Complete,
        Review
    }

    struct Decision {
        uint64 sequence;
        uint64 expiresAt;
        uint8 knownMask;
        uint8 presentMask;
        bytes32 photoHash;
    }

    function verdict(Decision memory decision) internal pure returns (Verdict) {
        if ((decision.knownMask & ~decision.presentMask) != 0) return Verdict.Incomplete;
        if (decision.presentMask == REQUIRED) return Verdict.Complete;
        return Verdict.Review;
    }
}
