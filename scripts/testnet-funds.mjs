import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { JsonRpcProvider, Wallet, formatEther, parseEther } from 'ethers'
import { OMNI, rpcUrls } from '../chain/networks.mjs'

const key = process.env.DEPLOYER_PRIVATE_KEY
if (!key || !process.env.INSPECTOR_PRIVATE_KEY || !process.env.BORROWER_PRIVATE_KEY)
  throw new Error('Set up isolated test wallets first with npm run testnet:setup.')

const urls = rpcUrls('omni')
const roles = Object.keys(urls)
const providers = Object.fromEntries(roles.map((role) => [
  role, new JsonRpcProvider(urls[role], undefined, { cacheTimeout: -1, batchMaxCount: 1 }),
]))
const deployer = new Wallet(key).address
const inspector = new Wallet(process.env.INSPECTOR_PRIVATE_KEY).address
const borrower = new Wallet(process.env.BORROWER_PRIVATE_KEY).address
const inspectorTarget = parseEther('0.0002')
const borrowerTarget = parseEther('0.0002')
const faucetValue = parseEther('0.002')
const lasnaTarget = parseEther(process.env.LASNA_RELAY_RESERVE ?? '0.1') + parseEther('0.001')

try {
  await Promise.all(roles.map(async (role) => {
    const network = await providers[role].getNetwork()
    if (network.chainId !== BigInt(OMNI[role].chainId)) throw new Error(`Refusing unexpected chain on ${role}.`)
  }))
  const balances = await Promise.all(roles.map((role) => providers[role].getBalance(deployer)))
  const inspectionBalance = await providers.origin.getBalance(inspector)
  const bookingBalance = await providers.destination.getBalance(borrower)
  console.log(JSON.stringify({
    deployer,
    baseSepoliaETH: formatEther(balances[0]),
    lasnaREACT: formatEther(balances[1]),
    unichainSepoliaETH: formatEther(balances[2]),
    inspector: { address: inspector, baseSepoliaETH: formatEther(inspectionBalance) },
    borrower: { address: borrower, unichainSepoliaETH: formatEther(bookingBalance) },
  }, null, 2))

  if (process.argv.includes('--distribute-test-funds')) {
    const originSigner = new Wallet(key, providers.origin)
    const destinationSigner = new Wallet(key, providers.destination)
    const sourceNeeded = (balances[1] < lasnaTarget ? faucetValue : 0n)
      + (inspectionBalance < inspectorTarget ? inspectorTarget - inspectionBalance : 0n) + parseEther('0.0005')
    const destinationNeeded = (bookingBalance < borrowerTarget ? borrowerTarget - bookingBalance : 0n)
      + parseEther(process.env.UNICHAIN_CALLBACK_RESERVE ?? '0.001') + parseEther('0.0005')
    if (balances[0] < sourceNeeded || balances[2] < destinationNeeded)
      throw new Error('The deployer needs additional Base Sepolia ETH or Unichain Sepolia ETH. No transactions sent.')
    if (inspectionBalance < inspectorTarget) {
      const tx = await originSigner.sendTransaction({ to: inspector, value: inspectorTarget - inspectionBalance })
      await tx.wait()
      console.log('Funded testnet inspector', tx.hash)
    }
    if (bookingBalance < borrowerTarget) {
      const tx = await destinationSigner.sendTransaction({ to: borrower, value: borrowerTarget - bookingBalance })
      await tx.wait()
      console.log('Funded testnet borrower', tx.hash)
    }
    if (balances[1] < lasnaTarget) {
      const target = new URL('../.runtime/lasna-faucet.txt', import.meta.url)
      const prior = await readFile(target, 'utf8').catch((error) => {
        if (error.code === 'ENOENT') return null
        throw error
      })
      if (prior) {
        console.log('Lasna faucet request already submitted for this setup:', prior.trim())
      } else {
        const to = '0x2afaFD298b23b62760711756088F75B7409f5967'
        if ((await providers.origin.getCode(to)) === '0x') throw new Error('Base Sepolia faucet contract has no bytecode.')
        const tx = await originSigner.sendTransaction({ to, value: faucetValue })
        await mkdir(new URL('../.runtime/', import.meta.url), { recursive: true })
        await writeFile(target, tx.hash + '\n', { flag: 'wx' })
        await tx.wait()
        console.log('Requested Lasna testnet REACT', tx.hash)
      }
    }
  }
} finally {
  Object.values(providers).forEach((provider) => provider.destroy())
}
