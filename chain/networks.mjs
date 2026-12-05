export const OMNI = {
  origin: {
    chainId: 84532, label: 'Base Sepolia', rpc: 'https://sepolia.base.org',
    explorer: 'https://sepolia.basescan.org/tx/',
  },
  relay: {
    chainId: 5318007, label: 'Reactive Lasna', rpc: 'https://lasna-rpc.rnk.dev/',
    explorer: 'https://lasna.reactscan.net/tx/',
    system: '0x8888888888888888888888888888888888888888',
  },
  destination: {
    chainId: 1301, label: 'Unichain Sepolia', rpc: 'https://sepolia.unichain.org',
    explorer: 'https://sepolia.uniscan.xyz/tx/',
    proxy: '0x775c9B990ADe401060B78D0e98684eEf8d2466C1',
  },
}

export const localRpc = () => process.env.ANVIL_RPC_URL ?? 'http://127.0.0.1:8545'

export function rpcUrls(mode) {
  if (mode === 'local') {
    const rpc = localRpc()
    return { origin: rpc, relay: rpc, destination: rpc }
  }
  return {
    origin: process.env.BASE_RPC_URL ?? OMNI.origin.rpc,
    relay: process.env.LASNA_RPC_URL ?? OMNI.relay.rpc,
    destination: process.env.UNICHAIN_RPC_URL ?? OMNI.destination.rpc,
  }
}
