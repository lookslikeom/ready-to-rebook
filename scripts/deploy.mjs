import { mkdir, readFile, rename, writeFile } from 'node:fs/promises'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { Contract, ContractFactory, JsonRpcProvider, Wallet, ZeroAddress, formatEther, id, parseEther } from 'ethers'
import { OMNI, rpcUrls } from '../chain/networks.mjs'
import { compileContracts } from './compile.mjs'

const outputDirectory = fileURLToPath(new URL('../.runtime/', import.meta.url))

export async function deploy(mode, { file = resolve(outputDirectory, `deployment-${mode}.json`) } = {}) {
  if (!['local', 'omni'].includes(mode)) throw new Error('Expected deployment mode local or omni.')
  const artifacts = await compileContracts()
  const rpcs = rpcUrls(mode)
  const providers = Object.fromEntries(Object.entries(rpcs).map(([role, url]) => [
    role, new JsonRpcProvider(url, undefined, { cacheTimeout: -1, batchMaxCount: 1 }),
  ]))
  try {
    const networks = Object.fromEntries(await Promise.all(Object.entries(providers).map(async ([role, provider]) => {
      const { chainId } = await provider.getNetwork()
      const expected = mode === 'local' ? 31337 : OMNI[role].chainId
      if (chainId !== BigInt(expected)) throw new Error(`Unexpected ${role} network ID ${chainId}. Expected ${expected}.`)
      return [role, Number(chainId)]
    })))
    let signers
    let inspector
    let mock
    let system = OMNI.relay.system
    let proxy = OMNI.destination.proxy
    const checkpointFile = file + '.progress'
    let checkpoint = { fingerprint: null, contracts: {}, operations: {} }
    async function saveCheckpoint() {
      if (mode === 'omni') await writeManifest(checkpointFile, checkpoint)
    }
    async function deployContract(name, signer, args = []) {
      const { abi, bytecode } = artifacts[name]
      let entry = checkpoint.contracts[name]
      if (!entry) {
        const contract = await new ContractFactory(abi, bytecode, signer).deploy(...args)
        entry = { address: await contract.getAddress(), hash: contract.deploymentTransaction().hash }
        checkpoint.contracts[name] = entry
        await saveCheckpoint()
      }
      const receipt = await getReceipt(signer.provider, entry.hash)
      if (receipt.status !== 1 || (await signer.provider.getCode(entry.address)) === '0x') {
        delete checkpoint.contracts[name]
        await saveCheckpoint()
        throw new Error(`Deployment failed for ${name}. Review the receipt before retrying.`)
      }
      entry.block = receipt.blockNumber
      await saveCheckpoint()
      return new Contract(entry.address, abi, signer)
    }
    if (mode === 'local') {
      signers = {
        origin: await providers.origin.getSigner(0),
        relay: await providers.relay.getSigner(0),
        destination: await providers.destination.getSigner(0),
      }
      inspector = await (await providers.origin.getSigner(1)).getAddress()
      mock = await deployContract('LocalOmniTransport', signers.relay)
      system = proxy = await mock.getAddress()
    } else {
      const key = process.env.DEPLOYER_PRIVATE_KEY
      if (!key) throw new Error('Configure a funded testnet DEPLOYER_PRIVATE_KEY in .env before deploying.')
      const inspectorKey = process.env.INSPECTOR_PRIVATE_KEY
      const borrowerKey = process.env.BORROWER_PRIVATE_KEY
      if (!inspectorKey || !borrowerKey) throw new Error('Provide separate INSPECTOR_PRIVATE_KEY and BORROWER_PRIVATE_KEY values.')
      signers = Object.fromEntries(Object.entries(providers).map(([role, provider]) => [role, new Wallet(key, provider)]))
      inspector = new Wallet(inspectorKey).address
      const borrower = new Wallet(borrowerKey).address
      const fingerprint = id(JSON.stringify({
        deployer: signers.origin.address, inspector, borrower, networks, system, proxy,
        compilerInputs: ['InspectionRegistry', 'InspectionRelay', 'BookingDesk'].map((name) => artifacts[name].bytecode),
      }))
      const existing = await readJson(file)
      if (existing) {
        if (existing.fingerprint !== fingerprint) throw new Error('Use a separate manifest path for a different deployment configuration.')
        return existing
      }
      checkpoint = (await readJson(checkpointFile)) ?? { fingerprint, contracts: {}, operations: {} }
      if (checkpoint.fingerprint !== fingerprint) throw new Error('The existing deployment checkpoint belongs to a different configuration.')
      const need = {
        origin: checkpoint.contracts.InspectionRegistry ? 0n : parseEther('0.00005'),
        relay: checkpoint.operations.relayReserve ? parseEther('0.0001') : relayReserve() + parseEther('0.001'),
        destination: checkpoint.operations.callbackReserve ? parseEther('0.00005') : callbackReserve() + parseEther('0.00005'),
      }
      const addresses = new Set([inspector, borrower, signers.origin.address])
      if (addresses.size !== 3) throw new Error('Use three different addresses for deployer, inspector, and borrower.')
      await Promise.all(Object.keys(providers).map(async (role) => {
        const amount = await providers[role].getBalance(signers[role].address)
        if (amount < need[role]) throw new Error(`Insufficient ${role} test funds. Have ${formatEther(amount)}, need at least ${formatEther(need[role])}.`)
      }))
      const [inspectorBalance, borrowerBalance, systemCode, proxyCode] = await Promise.all([
        providers.origin.getBalance(inspector), providers.destination.getBalance(borrower),
        providers.relay.getCode(system), providers.destination.getCode(proxy),
      ])
      if (!inspectorBalance || !borrowerBalance) throw new Error('Fund the inspector on Base Sepolia and the borrower on Unichain Sepolia.')
      if (systemCode === '0x' || proxyCode === '0x') throw new Error('Reactive system contract or callback proxy is unavailable.')
    }

    const registry = await deployContract('InspectionRegistry', signers.origin, [inspector])
    const relay = await deployContract('InspectionRelay', signers.relay, [
      system, networks.origin, await registry.getAddress(), networks.destination,
    ])
    const desk = await deployContract('BookingDesk', signers.destination, [
      proxy, await relay.getAddress(),
    ])
    async function operation(name, signer, send) {
      if (!checkpoint.operations[name]) {
        const tx = await send()
        checkpoint.operations[name] = tx.hash
        await saveCheckpoint()
      }
      const hash = checkpoint.operations[name]
      if ((await getReceipt(signer.provider, hash)).status !== 1) {
        delete checkpoint.operations[name]
        await saveCheckpoint()
        throw new Error(`${name} reverted. Review the receipt before retrying.`)
      }
      return hash
    }

    if (mode === 'omni') {
      const accounting = [
        'function depositTo(address contract_) payable',
        'function reserves(address contract_) view returns (uint256)',
        'function debt(address contract_) view returns (uint256)',
      ]
      async function fund(name, signer, protocol, recipient, target) {
        const ledger = new Contract(protocol, accounting, signer)
        const [held, debt] = await Promise.all([ledger.reserves(recipient), ledger.debt(recipient)])
        if (checkpoint.operations[name] || held < target || debt) {
          await operation(name, signer, () => ledger.depositTo(recipient, {
            value: (target > held ? target - held : 0n) + debt,
          }))
        }
      }
      await fund('relayReserve', signers.relay, system, await relay.getAddress(), relayReserve())
      await fund('callbackReserve', signers.destination, proxy, await desk.getAddress(), callbackReserve())
    }

    const deskAddress = await desk.getAddress()
    const currentDestination = await relay.destination()
    if (currentDestination !== ZeroAddress && currentDestination !== deskAddress)
      throw new Error('The relay points to a different booking desk.')
    const subscriptionHash = currentDestination === deskAddress ? checkpoint.operations.configure
      : await operation('configure', signers.relay, () => relay.configure(deskAddress))

    const deployment = { mode, fingerprint: checkpoint.fingerprint, networks, system, proxy, inspector,
      deployMeta: checkpoint.contracts, subscriptionHash }
    await writeManifest(file, deployment)
    return deployment
  } finally {
    Object.values(providers).forEach((provider) => provider.destroy())
  }
}

async function getReceipt(provider, hash) {
  const receipt = (await provider.getTransactionReceipt(hash))
    ?? await provider.waitForTransaction(hash, 1, 90_000)
  if (!receipt) throw new Error(`Transaction ${hash} is still pending. Resume after confirmation.`)
  return receipt
}

async function readJson(file) {
  try { return JSON.parse(await readFile(file, 'utf8')) } catch (error) {
    if (error.code === 'ENOENT') return null
    throw error
  }
}

async function writeManifest(file, data) {
  await mkdir(dirname(file), { recursive: true })
  const temporary = file + '.tmp'
  await writeFile(temporary, JSON.stringify(data, null, 2) + '\n')
  await rename(temporary, file)
}

function relayReserve() {
  return parseEther(process.env.LASNA_RELAY_RESERVE ?? '0.1')
}

function callbackReserve() {
  return parseEther(process.env.UNICHAIN_CALLBACK_RESERVE ?? '0.001')
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    const mode = process.argv[2]
    const file = mode === 'omni' && process.env.DEPLOYMENT_FILE ? resolve(process.env.DEPLOYMENT_FILE) : undefined
    const deployment = await deploy(mode, { file })
    console.log(JSON.stringify(deployment, null, 2))
  } catch (error) {
    console.error(error.shortMessage ?? error.message)
    process.exitCode = 1
  }
}
