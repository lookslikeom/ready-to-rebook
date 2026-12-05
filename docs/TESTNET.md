# Native Omni testnet

The public deployment path uses Base Sepolia **84532**, Reactive Lasna **5318007**, and Unichain Sepolia **1301**. It rejects different networks before deploying. Use faucet assets and isolated test wallets.

The [live browser demo](https://lookslikeom.github.io/ready-to-rebook/) is available with emulated transport. Use the steps below to deploy the contracts to public testnets and capture explorer receipts.

## 1. Configure wallets and fund them

```sh
npm ci
npm run testnet:setup
npm run testnet:funds
```

The setup command creates a gitignored `.env` with permissions limited to your account and prints public addresses. It preserves any existing `.env`. If using your own keys, configure the variables in [the environment example](../.env.example) and keep the deployer, inspector, and borrower separate.

| Signer | Needed |
|---|---|
| Deployer | Base Sepolia ETH for registry gas and funding the inspector, Lasna REACT for relay deployment and reserves, and Unichain Sepolia ETH for booking deployment and proxy reserves |
| Inspector | Base Sepolia ETH to record photo verdicts |
| Borrower | Unichain Sepolia ETH for test reservations |

Starting from the generated wallets, request approximately **0.005 Base Sepolia ETH** and **0.005 Unichain Sepolia ETH** to the deployer from the official faucet options. The following command distributes a bounded amount on testnets and requests Lasna REACT from the Base Sepolia Reactive faucet when needed.

```sh
npm run testnet:funds -- --distribute-test-funds
npm run testnet:funds
```

The readiness command is read-only unless the distribution flag is supplied. Lasna faucet fulfillment is asynchronous. [Base faucets](https://docs.base.org/get-started/get-funds) · [Unichain faucets](https://developers.uniswap.org/docs/unichain/tools/faucets) · [Lasna faucet](https://dev.reactive.network/reactive-mainnet#get-testnet-react)

## 2. Deploy and start

```sh
npm run deploy:omni
npm run build
npm start
```

The deployment creates the registry, relay, and booking contracts, funds both protocol reserves, and subscribes the relay to the origin event. Public addresses and deployment hashes are stored in `.runtime/deployment-omni.json`. The deployment records each broadcast in its adjacent progress file so the same command can resume a partial installation. The default frontend is **http://127.0.0.1:8787**. Open **Connection settings** and enter the generated `OPERATOR_TOKEN` locally.

For frontend hot reload, use `npm run dev` once the native deployment is configured. For a browser camera outside localhost, serve the application over HTTPS. Keep operator secrets on the server in your own deployment environment.

## 3. Capture proof

Run both fixture cases from [the run instructions](../README.md#try-it-in-one-minute). Open the origin, relay, booking callback, and reservation receipts. If a receipt is pending, search for the origin hash in [Lasna Reactscan](https://lasna.reactscan.net/) and verify the subscription plus reserves on Lasna and at the destination proxy. A successful reactive receipt alone does not prove delivery. Look for the booking contract’s `InspectionApplied` event and current sequence.

If the operator chooses to enable an external multimodal model, set `VISION_API_KEY`, `VISION_API_URL`, and `VISION_MODEL` in the server environment. The default keyless SlotNet path is sufficient for the bundled samples. External model configuration sends normalized inspection photos to that provider.

## Protocol setup

[Supported chains and proxies](https://dev.reactive.network/origins-and-destinations) · [Contract reserves and debt](https://dev.reactive.network/economy) · [Native reactive contract interface](https://dev.reactive.network/reactive-contracts)
