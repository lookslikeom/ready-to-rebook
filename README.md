# Ready to Rebook

**The kit came back. The cable didn’t.**

An equipment desk can mark a kit returned while the next borrower still has no way to tell whether all its parts are there. Ready to Rebook turns a return photo into an inspection the booking contract can enforce. Remove the cable and a reservation reverts. Return it, run the next inspection, and the same reservation button succeeds.

**[Open the live browser demo](https://ready-to-rebook.vercel.app/)** · [GitHub Pages mirror](https://lookslikeom.github.io/ready-to-rebook/) · [Architecture](docs/ARCHITECTURE.md) · [Verification evidence](docs/EVIDENCE.md) · [Native Omni setup](docs/TESTNET.md)

Built for **Reactive Meets AI** at the Reactive Omni Buildathon. The hosted demo runs the vision model and Solidity contracts in your browser. It opens without a sign-in, wallet, or API key and uses an isolated EthereumJS VM with an emulated Omni transport.

## Try it in one minute

| Incomplete return | Complete return |
|---|---|
| <img src="web/public/fixtures/missing.webp" alt="A charger and travel pouch with the cable slot empty" width="440"> | <img src="web/public/fixtures/complete.webp" alt="The same kit with the charger, cable, and pouch" width="440"> |
| **Booking blocked.** The transaction reverts. | **Ready to reserve.** The contract accepts one reservation. |

1. Choose **Missing cable** and click **Run inspection**.
2. Wait for **Callback confirmed**, then click **Reserve kit**. The activity log records the rejected reservation.
3. Choose **Complete kit**, run a new inspection, and click **Reserve kit** again. The same contract confirms this reservation.
4. Open **Activity** to see both outcomes and the three linked inspection transactions. Use **New demo session** to run it again.

The included photos are synthetic fixtures. You can also use the camera or upload a photo of the same overhead layout. Browser demo state stays in the current tab and resets on refresh.

## What each layer proves

- **Vision makes the decision.** SlotNet is a small feed-forward model trained on synthetic slot occupancy. It scores the charger, cable, and pouch independently and can ask for a review when a slot is uncertain.
- **Reactive carries the inspection across systems.** The origin registry publishes an event. The relay filters for the registered event and requests a callback to the booking desk. The callback trace ties both sides to the originating transaction.
- **The destination enforces the result.** The booking contract authenticates the callback proxy and relay, checks expiry and sequence, and rejects incomplete, uncertain, stale, expired, or duplicate reservations. The receipt supplies the outcome shown in the UI.
- **The photo stays off-chain.** The registry stores the normalized image hash with the inspection. The hosted demo processes the pixels in the browser.

## How it fits together

```mermaid
flowchart LR
    A["Return station<br/>camera, upload, or sample"] --> B["SlotNet<br/>slot scores and verdict"]
    B --> C["InspectionRegistry<br/>Base Sepolia"]
    C -->|"InspectionRecorded"| D["InspectionRelay<br/>Reactive Lasna"]
    D -->|"Authenticated callback"| E["BookingDesk<br/>Unichain Sepolia"]
    F["Borrower<br/>Reserve kit"] --> E
    C -. "origin" .-> G["Receipt trail"]
    D -. "reaction" .-> G
    E -. "callback and reservation" .-> G
```

The diagram shows the native testnet topology. The preview and local stack run the same application contracts with an emulated transport.

| Mode | Execution | Evidence |
|---|---|---|
| **Hosted browser demo** | SlotNet and Solidity in a tab-local EthereumJS VM | Inspection, reaction, callback, and reservation transaction hashes from that session |
| **Local full stack** | React, Node, SQLite, SlotNet, and a fresh Anvil chain | [Reproducible Anvil receipt report](docs/EVIDENCE.md) with reverted and accepted reservations |
| **Native Omni testnet** | Base Sepolia → Reactive Lasna → Unichain Sepolia | [Deployment path](docs/TESTNET.md) requires funded testnet signers. Public receipts are pending. |

## Run the full stack locally

**[Open the public demo](https://ready-to-rebook.vercel.app/)** to try it without installing anything.

For local development, use Node.js 22.13+ and [Foundry Anvil](https://getfoundry.sh/introduction/installation/).

```sh
npm ci
npm run demo
```

Keep the terminal running and open the **Local** address it prints (usually `http://127.0.0.1:5173`) in a browser on the same computer. The command deploys the contracts to a fresh local chain and starts the Node API and frontend. Open **Booking desk** in a second tab to watch the borrower’s view update as the return station inspects a kit.

```sh
npm test                 # model and booking policy
npm run test:e2e         # image → contract callback → rejected and accepted reservations
npm run build:hosted    # compile Solidity and build the hosted browser demo
node --test tests/browser-evm.mjs
```

## Repository map

| Path | Purpose |
|---|---|
| `web/` | React return station, booking desk, activity log, and browser demo runtime |
| `api/` | Node HTTP service, photo processing, vision model, SQLite activity, and chain integration |
| `chain/contracts/` | Origin registry, Omni relay, booking contract, and local transport |
| `scripts/` | Build, deploy, configure testnet wallets, train the model, and verify |
| `docs/` | Architecture, trust boundaries, deployment guide, and verification evidence |

The prototype covers one equipment profile per demo session. SlotNet detects occupancy in known slots. The operator is responsible for capturing the actual return, and the model cannot independently verify item identity or photo authenticity.

[MIT license](LICENSE)
