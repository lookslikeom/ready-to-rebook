import { createBlock } from '@ethereumjs/block'
import { createCustomCommon, Hardfork, Mainnet } from '@ethereumjs/common'
import { createLegacyTx } from '@ethereumjs/tx'
import { createAccount, createAddressFromPrivateKey, createAddressFromString, hexToBytes } from '@ethereumjs/util'
import { createVM, runTx } from '@ethereumjs/vm'
import { Interface, ZeroAddress, concat, hexlify, randomBytes } from 'ethers'
import registryArtifact from '../../chain/artifacts/InspectionRegistry.json' with { type: 'json' }
import relayArtifact from '../../chain/artifacts/InspectionRelay.json' with { type: 'json' }
import deskArtifact from '../../chain/artifacts/BookingDesk.json' with { type: 'json' }
import transportArtifact from '../../chain/artifacts/LocalOmniTransport.json' with { type: 'json' }

const emulatorChainId = 31337
const verdicts = ['awaiting', 'incomplete', 'complete', 'review']

export async function createBrowserChain() {
  const common = createCustomCommon({ chainId: emulatorChainId }, Mainnet, { hardfork: Hardfork.Cancun })
  const vm = await createVM({ common })
  const accounts = await Promise.all(Array.from({ length: 3 }, async () => {
    const key = randomBytes(32)
    const address = createAddressFromPrivateKey(key)
    await vm.stateManager.putAccount(address, createAccount({ balance: 10n ** 20n }))
    return { address, key }
  }))
  let height = 0n

  function block() {
    return createBlock({
      header: { number: height, timestamp: BigInt(Math.floor(Date.now() / 1000)), gasLimit: 30_000_000n },
    }, { common, skipConsensusFormatValidation: true })
  }
  async function execute(account, data, to) {
    const sender = accounts[account]
    const { nonce } = await vm.stateManager.getAccount(sender.address)
    const tx = createLegacyTx({ nonce, gasLimit: 7_000_000n, gasPrice: 2_000_000_000n, to, data }, { common }).sign(sender.key)
    height += 1n
    const mined = block()
    const result = await runTx(vm, { tx, block: mined })
    return { ...result, hash: hexlify(tx.hash()), blockHash: hexlify(mined.hash()), blockNumber: height }
  }

  async function deploy(artifact, args = []) {
    const abi = new Interface(artifact.abi)
    const result = await execute(0, concat([artifact.bytecode, abi.encodeDeploy(args)]))
    if (!result.createdAddress || result.execResult.exceptionError)
      throw new Error(`The browser could not deploy ${artifact.contractName}.`)
    return { abi, address: result.createdAddress.toString() }
  }

  const transport = await deploy(transportArtifact)
  const registry = await deploy(registryArtifact, [accounts[1].address.toString()])
  const relay = await deploy(relayArtifact, [transport.address, emulatorChainId, registry.address, emulatorChainId])
  const desk = await deploy(deskArtifact, [transport.address, relay.address])
  const invoke = (actor, contract, name, params) => execute(actor, contract.abi.encodeFunctionData(name, params), contract.address)
  const result = await invoke(0, relay, 'configure', [desk.address])
  if (result.execResult.exceptionError) throw new Error('The browser could not configure its relay.')

  function event(receipt, contract, name, accept = () => true) {
    for (const log of receipt.execResult.logs ?? []) {
      const [address, rawTopics, rawData] = log
      if (hexlify(address).toLowerCase() !== contract.address.toLowerCase()) continue
      const topics = rawTopics.map((topic) => hexlify(topic))
      const data = hexlify(rawData)
      const parsed = contract.abi.parseLog({ topics, data })
      if (parsed?.name === name && accept(parsed)) return { topics, data, parsed }
    }
    throw new Error(`The browser EVM did not emit ${name}.`)
  }

  async function status(kitId) {
    await vm.stateManager.checkpoint()
    try {
      const result = await vm.evm.runCall({
        block: block(),
        caller: accounts[2].address,
        to: createAddressFromString(desk.address),
        data: hexToBytes(desk.abi.encodeFunctionData('status', [kitId])),
        gasLimit: 2_000_000n,
        isStatic: true,
      })
      if (result.execResult.exceptionError) throw new Error('The booking contract could not be read.')
      const [verdict, sequence, expiresAt, borrower, bookable] = desk.abi.decodeFunctionResult('status', result.execResult.returnValue)
      return {
        verdict: verdicts[Number(verdict)], sequence: Number(sequence),
        expiresAt: Number(expiresAt), borrower: borrower === ZeroAddress ? null : borrower, bookable,
      }
    } finally {
      await vm.stateManager.revert()
    }
  }

  async function inspect(kitId, inspectionId, photoHash, decision) {
    const origin = await invoke(1, registry, 'record', [
      kitId, inspectionId, Math.floor(Date.now() / 1000) + 20 * 60,
      decision.knownMask, decision.presentMask, photoHash,
    ])
    const { topics, data } = event(origin, registry, 'InspectionRecorded', (log) => log.args.inspectionId === inspectionId)
    const reaction = await invoke(0, transport, 'deliverOrigin', [
      relay.address,
      [emulatorChainId, registry.address, topics[0], topics[1], topics[2], 0, data,
        origin.blockNumber, topics.length, origin.blockHash, origin.hash, 0],
    ])
    event(reaction, relay, 'InspectionForwarded', (log) => log.args.originTx === origin.hash)
    const callback = await invoke(0, transport, 'deliverCallback', [origin.hash])
    const applied = event(callback, desk, 'InspectionApplied', (log) => log.args.originTx === origin.hash)
    return {
      sequence: Number(applied.parsed.args.sequence),
      proof: {
        origin: { hash: origin.hash, url: null },
        relay: { hash: reaction.hash, url: null },
        destination: { hash: callback.hash, url: null },
      },
    }
  }

  async function reserve(kitId, sequence) {
    const receipt = await invoke(2, desk, 'reserve', [kitId, sequence])
    const accepted = !receipt.execResult.exceptionError
    const borrower = accepted ? event(receipt, desk, 'Reserved').parsed.args.borrower : null
    return { accepted, hash: receipt.hash, url: null, borrower }
  }

  return { status, inspect, reserve }
}
