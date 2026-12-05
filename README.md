# Ready to Rebook

**The kit came back. The cable didn't.**

Ready to Rebook turns an equipment return photo into a decision the next borrower’s booking contract can enforce. With the cable missing, the contract rejects **Reserve kit**. Put the cable back, run a new inspection, and the same button succeeds.

Built for **Reactive Meets AI** at the Reactive Omni Buildathon.

| Incomplete return | Complete return |
|---|---|
| <img src="web/public/fixtures/missing.webp" alt="A charger and travel pouch with the cable slot empty" width="440"> | <img src="web/public/fixtures/complete.webp" alt="The same kit with the charger, cable, and pouch" width="440"> |
| **Booking blocked.** The contract rejects the reservation. | **Ready to reserve.** The contract accepts the reservation once. |

[Architecture](docs/ARCHITECTURE.md) · [60-second demo](docs/DEMO.md) · [Public testnet setup](docs/TESTNET.md) · [Local verification evidence](docs/EVIDENCE.md)

## Run the demo

**Requirements** · Node.js 22.13+ and [Foundry Anvil](https://getfoundry.sh/introduction/installation/).

```sh
npm ci
npm run demo
```

Open **http://127.0.0.1:5173**. The command starts a fresh isolated Anvil chain, deploys the Solidity contracts, starts the API, and opens the local dev frontend port. The bundled vision model works without an API key.

1. Choose **Missing cable** and click **Run inspection**.
2. Wait for **Callback confirmed**. Click **Reserve kit** and check the rejected transaction.
3. Choose **Complete kit** and run the inspection again.
4. Click the same **Reserve kit** button and look for the accepted reservation. **Activity** shows both attempts.
5. Use **New demo session** for another run without modifying any previous reservation.

Open the **Booking desk** in a second tab to see the desk update while the return station runs the inspection. Samples run through the same image normalization, model inference, and transaction path as uploaded photos.

## How it works

```mermaid
flowchart LR
    A["Return station<br/>camera, upload, or sample"] --> B["Node API<br/>normalize photo and run vision"]
    B --> C["InspectionRegistry<br/>Base Sepolia"]
    C -->|"InspectionRecorded"| D["InspectionRelay<br/>Reactive Lasna"]
    D -->|"Authenticated Omni callback"| E["BookingDesk<br/>Unichain Sepolia"]
    F["Borrower view<br/>Reserve kit"] --> E
    C -. "origin receipt" .-> G["Callback trail"]
    D -. "reaction receipt" .-> G
    E -. "callback and booking receipts" .-> G
```

- **Vision** makes the runtime decision. SlotNet is a small feed-forward model trained on synthetic slot occupancy. It checks a fixed overhead layout and can abstain. There is also an optional semantic vision provider for less controlled photos.
- **Reactive Omni** subscribes to the origin registry’s inspection event and requests a callback to the partner’s chain. In native mode, the API observes those two hops through logs.
- **The booking contract** authenticates both the callback proxy and the sending relay. It rejects incomplete, uncertain, stale, expired, and duplicate booking attempts. The UI reads the contract’s state.
- **Evidence** joins the origin, reaction, and callback transactions using the origin transaction hash and inspection ID. The photo stays off-chain. Its normalized image hash is committed on-chain.

### Execution modes

| Mode | Model | Transport | Evidence |
|---|---|---|---|
| **Local EVM** | SlotNet by default | Anvil runs the same application contracts with a local Omni transport | Real local transaction receipts with explicit local labels |
| **Omni testnet** | SlotNet or configured multimodal provider | Base Sepolia → Reactive Lasna → Unichain Sepolia | Native callbacks and public explorer links after deployment |

The included verification report covers the **local EVM** run. The native deployment script requires funded testnet signers. See [public testnet setup](docs/TESTNET.md).

## Validate

```sh
npm run build            # production frontend
npm run contracts:build  # Solidity compiler and ABI validation
npm test                 # vision and policy tests
npm run test:e2e         # inference → EVM callback → rejected/accepted booking
```

The end-to-end test independently checks the transaction receipt status and verifies each callback emitted the expected event. It tests unauthorized writes, stale sequences, duplicate reservations, and separate demo sessions.

## Repository guide

| Path | Purpose |
|---|---|
| `web/` | Responsive React Field Station, borrower view, and activity trail |
| `api/` | Node HTTP service, photo processing, vision model, SQLite activity, and EVM integration |
| `chain/contracts/` | Origin inspection registry, native Omni relay, booking contract, and local transport |
| `scripts/` | Build, deploy, configure testnet wallets, train the model, and verify |
| `docs/` | Architecture, trust boundaries, operational guide, and demo script |

**Scope:** one equipment profile per demo session. The local vision model detects occupancy in known slots. It cannot independently establish the identity of arbitrary items or the authenticity of a photo. The operator is trusted to capture the actual return. The demo uses test networks only.

Field Station design references · [AI Frontend Skill Packs](https://github.com/rschuft/ai-frontend-skill-packs) · [Impeccable](https://impeccable.style/) · [W3C form instructions](https://www.w3.org/WAI/tutorials/forms/instructions/). [Fixture provenance and prompts](docs/DEMO.md#fixture-provenance).

[MIT license](LICENSE)
