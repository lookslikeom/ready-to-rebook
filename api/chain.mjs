import { readFile } from 'node:fs/promises'
import { Contract, JsonRpcProvider, Wallet, ZeroAddress, id } from 'ethers'
import { OMNI, rpcUrls } from '../chain/networks.mjs'

const contractFile = (name) => new URL(`../chain/artifacts/${name}.json`, import.meta.url)
const roles = ['origin', 'relay', 'destination']
const verdicts = ['awaiting', 'incomplete', 'complete', 'review']
const receiptEvents = ['InspectionRecorded', 'InspectionForwarded', 'InspectionApplied']

export const getKitId = (session) => id(`ready-to-rebook:${session}`)

export async function createChain(mode, file = new URL(`../.runtime/deployment-${mode}.json`, import.meta.url)) {
  const deployment = JSON.parse(await readFile(file, 'utf8'))
  if (deployment.mode !== mode) throw new Error('Chain mode does not match the deployment manifest.')
  const artifacts = await Promise.all(['InspectionRegistry', 'InspectionRelay', 'BookingDesk', 'LocalOmniTransport']
    .map(async (name) => JSON.parse(await readFile(contractFile(name), 'utf8'))))
  const urls = rpcUrls(mode)
  const providers = roles.map((role) => new JsonRpcProvider(urls[role], undefined, {
    cacheTimeout: -1, batchMaxCount: 1,
  }))
  const [origin, relay, destination] = providers
  const inspector = mode === 'local'
    ? await origin.getSigner(1)
    : wallet('INSPECTOR_PRIVATE_KEY', origin)
  const borrower = mode === 'local'
    ? await destination.getSigner(2)
    : wallet('BORROWER_PRIVATE_KEY', destination)
  const make = (index, connection) => {
    const artifact = artifacts[index]
    return new Contract(deployment.deployMeta[artifact.contractName].address, artifact.abi, connection)
  }
  const registry = make(0, inspector)
  const forwarder = make(1, relay)
  const booking = make(2, borrower)
  const transport = mode === 'local' ? make(3, await relay.getSigner(0)) : null

  try {
    const networks = await Promise.all(providers.map((provider) => provider.getNetwork()))
    networks.forEach((network, index) => {
      const role = roles[index]
      if (network.chainId !== BigInt(deployment.networks[role])
          || network.chainId !== BigInt(mode === 'local' ? 31337 : OMNI[role].chainId))
        throw new Error(`Unexpected ${role} network ID ${network.chainId}.`)
    })
    const addresses = await Promise.all([registry, forwarder, booking].map((contract) => contract.getAddress()))
    const codes = await Promise.all(providers.map((provider, index) => provider.getCode(addresses[index])))
    if (codes.includes('0x')) throw new Error('A configured contract has no bytecode. Redeploy before starting the API.')
    const [attestor, protocol, destinationDesk, callbackProxy, callbackSender] = await Promise.all([
      registry.inspector(), forwarder.system(), forwarder.destination(), booking.callbackProxy(), booking.inspectionRelay(),
    ])
    if (attestor !== await inspector.getAddress() || protocol !== deployment.system
        || destinationDesk !== addresses[2] || callbackProxy !== deployment.proxy || callbackSender !== addresses[1])
      throw new Error('On-chain wiring does not match the deployment manifest.')
  } catch (error) {
    providers.forEach((provider) => provider.destroy())
    throw error
  }

  function urlsFor(hashes) {
    return Object.fromEntries(roles.map((role, index) => [
      role,
      hashes[index] ? { hash: hashes[index], url: explorer(role, hashes[index]) } : null,
    ]))
  }

  const explorer = (role, hash) => mode === 'omni' ? OMNI[role].explorer + hash : null

  async function cursor() {
    return Object.fromEntries(await Promise.all(roles.map(async (role, index) => [
      role, await providers[index].getBlockNumber(),
    ])))
  }

  async function status(kitId) {
    const [verdict, sequence, expiresAt, borrowerAddress, bookable] = await booking.status(kitId)
    return {
      verdict: verdicts[Number(verdict)], sequence: Number(sequence), expiresAt: Number(expiresAt),
      borrower: borrowerAddress === ZeroAddress ? null : borrowerAddress, bookable,
    }
  }

  async function record(entry) {
    const { kitId, inspectionId, photoHash, result } = entry
    const latest = await origin.getBlock('latest')
    const expiresAt = latest.timestamp + 20 * 60
    const tx = await registry.record(
      kitId, inspectionId, expiresAt, result.knownMask, result.presentMask, photoHash,
    )
    return tx.hash
  }

  async function recoverOrigin(entry) {
    const filter = registry.filters.InspectionRecorded(entry.kitId, entry.inspectionId)
    const log = await findLog(registry, filter, entry.cursor.origin)
    return log?.transactionHash ?? null
  }

  async function evidence(entry, onUpdate = async () => {}) {
    const { originHash, cursor } = entry
    const proof = { origin: null, relay: null, destination: null }
    if (!originHash) return { proof, phase: 'recording' }
    const receipt = await origin.getTransactionReceipt(originHash)
    if (!receipt) return { proof, phase: 'recording' }
    if (receipt.status !== 1) return { proof, phase: 'failed', error: 'The origin transaction reverted.' }
    const originLog = receipt.logs.find((log) => {
      if (log.address !== registry.target) return false
      const parsed = readLog(registry, log)
      return parsed?.name === receiptEvents[0] && parsed.args.inspectionId === entry.inspectionId
        && parsed.args.kitId === entry.kitId
    })
    if (!originLog) return { proof, phase: 'failed', error: 'The origin receipt had no matching inspection.' }
    Object.assign(proof, urlsFor([originHash, null, null]))
    await onUpdate({ proof, phase: 'relaying' })

    const findReaction = () => findLog(forwarder,
      forwarder.filters.InspectionForwarded(originHash, entry.kitId, entry.inspectionId), cursor.relay)
    let reaction = await findReaction()
    if (!reaction && transport) {
      const log = {
        chainId: deployment.networks.origin,
        contractAddress: originLog.address,
        topic0: originLog.topics[0],
        topic1: originLog.topics[1],
        topic2: originLog.topics[2],
        topic3: 0,
        data: originLog.data,
        blockNumber: originLog.blockNumber,
        opCode: originLog.topics.length,
        blockHash: originLog.blockHash,
        txHash: originHash,
        logIndex: originLog.index,
      }
      const sent = await transport.deliverOrigin(forwarder.target, log)
      await sent.wait()
      reaction = await findReaction()
    }
    if (!reaction) return { proof, phase: 'relaying' }
    Object.assign(proof, urlsFor([originHash, reaction.transactionHash, null]))
    await onUpdate({ proof, phase: 'applying' })

    const findOutcome = () => Promise.all([
      findLog(booking, booking.filters.InspectionApplied(originHash, entry.kitId, entry.inspectionId), cursor.destination),
      findLog(booking, booking.filters.InspectionIgnored(originHash, entry.kitId, entry.inspectionId), cursor.destination),
    ])
    let [applied, ignored] = await findOutcome()
    if (!applied && !ignored && transport) {
      const sent = await transport.deliverCallback(originHash)
      await sent.wait()
      const outcomes = await findOutcome()
      applied = outcomes[0]
      ignored = outcomes[1]
    }
    const outcome = applied ?? ignored
    if (!outcome) return { proof, phase: 'applying' }
    Object.assign(proof, urlsFor([originHash, reaction.transactionHash, outcome.transactionHash]))
    const sequence = Number(outcome.args.sequence)
    return { proof, phase: applied ? 'confirmed' : 'superseded', sequence }
  }

  async function reserve(kitId, sequence, onBroadcast) {
    const tx = await booking.reserve(kitId, sequence, { gasLimit: 175_000 })
    onBroadcast(tx.hash)
    let receipt
    try {
      receipt = await tx.wait(1, 90_000)
    } catch (error) {
      if (!error.receipt) throw error
      receipt = error.receipt
    }
    return reservationOutcome(receipt, kitId)
  }

  function reservationOutcome(receipt, kitId) {
    const hash = receipt?.hash
    if (!hash) return null
    if (receipt.status !== 1) return { accepted: false, hash, url: explorer('destination', hash) }
    const reserved = receipt.logs.map((log) => readLog(booking, log)).find((log) =>
      log?.name === 'Reserved' && log.args.kitId === kitId)
    if (!reserved) throw new Error('The reservation receipt is missing its booking event.')
    return { accepted: true, hash, url: explorer('destination', hash), borrower: reserved.args.borrower }
  }

  async function reservation(hash, kitId) {
    return reservationOutcome(await destination.getTransactionReceipt(hash), kitId)
  }

  return {
    networks: Object.fromEntries(roles.map((role) => [role, {
      ...((mode === 'omni') ? { label: OMNI[role].label } : { label: 'Local EVM' }),
      chainId: deployment.networks[role],
      address: deployment.deployMeta[artifacts[roles.indexOf(role)].contractName].address,
    }])),
    status, cursor, record, recoverOrigin, evidence, reserve, reservation,
    close: () => providers.forEach((provider) => provider.destroy()),
  }
}

function wallet(name, provider) {
  if (!process.env[name]) throw new Error(`${name} is required in Omni mode.`)
  return new Wallet(process.env[name], provider)
}

function readLog(contract, log) {
  if (log.address !== contract.target) return null
  try { return contract.interface.parseLog(log) } catch { return null }
}

async function findLog(contract, filter, fromBlock) {
  const latest = await contract.runner.provider.getBlockNumber()
  for (let end = latest; end >= fromBlock; end -= 1_500) {
    const logs = await contract.queryFilter(filter, Math.max(fromBlock, end - 1_499), end)
    if (logs.length) return logs.at(-1)
  }
  return null
}
