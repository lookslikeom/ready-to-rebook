# Architecture

Ready to Rebook joins a physical inspection and a reservation owned by separate desks. The inspection service attests to observations. Reactive moves the decision to the booking chain. The booking desk alone decides whether to accept a reservation.

The [live browser demo](https://lookslikeom.github.io/ready-to-rebook/) runs the same model and Solidity contracts in EthereumJS with an emulated transport. The diagrams below describe the full-stack native testnet topology.

## Components

```mermaid
flowchart TB
    subgraph UI["Browser"]
        S["Return station"]
        D["Borrower desk"]
        P["Activity and transaction proof"]
    end
    subgraph API["Node service"]
        H["HTTP and session handling"]
        V["Image normalization and model"]
        O[("SQLite activity journal")]
        W["Inspector and test borrower signers"]
        R["Receipt reader"]
    end
    subgraph EVM["Native testnet topology"]
        I["InspectionRegistry<br/>Base Sepolia"]
        L["InspectionRelay<br/>Reactive Lasna"]
        C["BookingDesk<br/>Unichain Sepolia"]
        I -->|event| L
        L -->|Omni callback proxy| C
    end
    S --> H
    D --> H
    H --> V
    H <--> O
    V --> W
    W --> I
    W --> C
    I -.-> R
    L -.-> R
    C -.-> R
    R --> O
    O --> P
```

| Component | Authority |
|---|---|
| `InspectionRegistry` | Accepts an inspection from one authorized signer. Validates masks, evidence ID, and expiry, then increments the kit sequence. |
| `InspectionRelay` | Accepts normalized events from the Omni System Contract. Filters chain, emitter, event signature, and topic count. Subscribes to a single registry. |
| `BookingDesk` | Accepts decisions from the deployed callback proxy and designated reactive contract. Applies only newer sequences. Enforces eligibility and single booking on its own chain. |
| Station API | Signs origin inspections with a dedicated test wallet and relays test reservations using a different wallet. In Omni mode, it reads the relay and callback receipts. |
| SQLite | Records inspection and reservation attempts. The booking contract remains the source of truth for eligibility. |

## Sequence

```mermaid
sequenceDiagram
    actor Operator
    participant API as Station API
    participant Model as Vision model
    participant Base as Base inspection registry
    participant Lasna as Lasna reactive contract
    participant Desk as Unichain booking desk
    actor Borrower

    Operator->>API: Upload or sample photo
    API->>Model: Inspect normalized pixels
    Model-->>API: Present, missing, or uncertain per slot
    API->>Base: Record masks, image hash, and expiry
    Base-->>Lasna: InspectionRecorded event
    Lasna-->>Desk: Authenticated Omni callback
    Desk-->>API: InspectionApplied receipt
    Borrower->>Desk: Reserve kit with the displayed sequence
    alt Complete, current, and unreserved
        Desk-->>Borrower: Reserved event
    else Incomplete, uncertain, expired, or already reserved
        Desk-->>Borrower: Rejected transaction
    end
```

In local mode, a small test-only transport delivers the same event payload and emulates the callback proxy’s sender injection. The registry, relay, and booking desk still execute as Solidity contracts, with separate mined receipts in one Anvil instance. The native deployment omits the test transport.

## Booking state

```mermaid
stateDiagram-v2
    [*] --> AwaitingInspection
    AwaitingInspection --> Blocked: Missing part
    AwaitingInspection --> Review: Uncertain image
    AwaitingInspection --> Bookable: Complete inspection
    Blocked --> Bookable: New complete inspection
    Review --> Bookable: New complete inspection
    Bookable --> Blocked: New incomplete inspection
    Bookable --> Review: New uncertain image
    Bookable --> Expired: Inspection validity runs out
    Expired --> Bookable: New complete inspection
    Bookable --> Reserved: Verified reservation
    Reserved --> [*]
```

A new demo session generates a new kit ID. A later inspection cannot clear a reservation for an existing kit ID. There is no payment or escrow.

## Data and trust

- Uploads are bounded to 8 MB and validated as non-animated JPEG, PNG, or WebP. The API orients and normalizes the image without retaining the original bytes. SQLite keeps the verdict, image hash, timestamps, and transaction metadata.
- SlotNet uses a small trained neural network on a predictable light mat with dark kit parts. It classifies occupancy in the three expected zones. Training uses synthetic silhouettes. The deterministic training script and weights are checked in. Its synthetic test score is not a real-world accuracy measurement.
- The optional semantic vision API receives a normalized photo when configured. The returned structure maps only to three allowed labels per part. Missing, malformed, and uncertain responses cannot create a complete verdict.
- The source operator and configured model are trusted to supply an honest inspection. The contract verifies authorized attestation and delivery, not image authenticity.
- The origin records separate known and present bit masks for the adapter, cable, and pouch. A bit that is present must also be known. All three present is the only complete verdict.
- Consistent event IDs, strictly newer sequences, an expiry, and immutable callback authentication limit stale, repeated, or fabricated deliveries. A reservation also supplies the sequence it reviewed.
- A random session ID creates one test kit identity. Shared borrower links carry the session ID and can view the same record. Native access uses a separate operator passcode. Run a single API instance for this prototype’s in-process signing queue and use HTTPS if exposing it beyond localhost.
- Native callbacks are asynchronous. The UI stays pending until it sees the destination’s receipt. Reports distinguish on-chain delivery from the inference decision.

## API surface

Send an `x-station-session` UUID v4 with station requests. Native mode also requires `Authorization: Bearer <operator token>`.

| Method | Route | Input |
|---|---|---|
| GET | `/api/health` | Health and selected execution mode |
| GET | `/api/session` | Kit, authoritative booking state, inspections, and reservations |
| POST | `/api/inspections` | JPEG, PNG, or WebP request body, or JSON `{"fixture":"missing"}` / `{"fixture":"complete"}` |
| POST | `/api/reservations` | JSON with the latest applied `sequence` |

## Protocol references

[Reactive contracts](https://dev.reactive.network/reactive-contracts) · [Callback authorization](https://dev.reactive.network/callback-contracts) · [Protocol reserves](https://dev.reactive.network/economy) · [Explorer and callback tracing](https://dev.reactive.network/reactscan)
