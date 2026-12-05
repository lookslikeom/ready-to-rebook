import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { once } from 'node:events'
import { mkdir, mkdtemp, readFile, writeFile } from 'node:fs/promises'
import { resolve } from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'
import { Contract, JsonRpcProvider, id } from 'ethers'
import { createApp } from '../api/server.mjs'
import { deploy } from './deploy.mjs'
import { startAnvil } from './local-chain.mjs'

const anvil = await startAnvil()
process.env.ANVIL_RPC_URL = anvil.rpc
delete process.env.OPERATOR_TOKEN
delete process.env.VISION_API_KEY
await mkdir('.runtime', { recursive: true })
const runtime = await mkdtemp(resolve('.runtime/check-'))
let app
let rpc
try {
  const deploymentFile = resolve(runtime, 'deployment.json')
  process.env.DEPLOYMENT_FILE = deploymentFile
  const deployment = await deploy('local', { file: deploymentFile })
  app = await createApp({ mode: 'local', dbPath: ':memory:' })
  app.server.listen(0, '127.0.0.1')
  await once(app.server, 'listening')
  const base = `http://127.0.0.1:${app.server.address().port}`
  const session = randomUUID()
  async function request(path, options = {}, status = 200) {
    const res = await fetch(base + path, {
      ...options,
      headers: { 'x-station-session': session, ...options.headers },
    })
    const body = await res.json()
    assert.equal(res.status, status, JSON.stringify(body))
    return body
  }
  const post = (path, body, status) => request(path, {
    method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body),
  }, status)
  async function waitForInspection(verdict, count) {
    for (let attempt = 0; attempt < 75; attempt++) {
      const state = await request('/api/session')
      if (state.inspections.length === count && state.inspections[0].phase === 'confirmed'
          && state.booking.verdict === verdict) return state
      if (state.inspections[0]?.phase === 'failed') assert.fail(JSON.stringify(state.inspections[0]))
      await delay(150)
    }
    assert.fail(`The ${verdict} inspection did not reach the booking contract.`)
  }
  const baseline = await request('/api/session')
  assert.equal(baseline.booking.verdict, 'awaiting')
  await request('/api/inspections', {
    method: 'POST', headers: { 'content-type': 'image/png' }, body: 'invalid data',
  }, 400)

  await post('/api/inspections', { fixture: 'missing' }, 202)
  const incomplete = await waitForInspection('incomplete', 1)
  assert.equal(incomplete.inspections[0].result.parts[1].state, 'missing')
  assert.equal(incomplete.booking.bookable, false)
  const rejected = (await post('/api/reservations', { sequence: incomplete.booking.sequence })).reservation
  assert.equal(rejected.accepted, false)
  assert.match(rejected.hash, /^0x[\da-f]{64}$/i)

  const completeBytes = await readFile(new URL('../web/public/fixtures/complete.webp', import.meta.url))
  await request('/api/inspections', {
    method: 'POST', headers: { 'content-type': 'image/webp' }, body: completeBytes,
  }, 202)
  const complete = await waitForInspection('complete', 2)
  assert.equal(complete.booking.bookable, true)
  await post('/api/reservations', { sequence: incomplete.booking.sequence }, 409)
  const accepted = (await post('/api/reservations', { sequence: complete.booking.sequence })).reservation
  assert.equal(accepted.accepted, true)
  await post('/api/reservations', { sequence: complete.booking.sequence }, 409)
  assert.equal((await request('/api/session')).booking.bookable, false)

  rpc = new JsonRpcProvider(anvil.rpc, undefined, { cacheTimeout: -1, batchMaxCount: 1 })
  const hashes = [
    ...Object.values(incomplete.inspections[0].proof).map(({ hash }) => hash),
    ...Object.values(complete.inspections[0].proof).map(({ hash }) => hash),
  ]
  assert.equal(new Set(hashes).size, 6)
  for (const hash of hashes) assert.equal((await rpc.getTransactionReceipt(hash)).status, 1)
  assert.equal((await rpc.getTransactionReceipt(rejected.hash)).status, 0)
  assert.equal((await rpc.getTransactionReceipt(accepted.hash)).status, 1)

  async function contract(name, signerIndex) {
    const artifact = JSON.parse(await readFile(new URL(`../chain/artifacts/${name}.json`, import.meta.url)))
    return new Contract(deployment.deployMeta[name].address, artifact.abi, await rpc.getSigner(signerIndex))
  }
  const origin = await contract('InspectionRegistry', 3)
  const desk = await contract('BookingDesk', 3)
  const relay = await contract('InspectionRelay', 3)
  const expires = (await rpc.getBlock('latest')).timestamp + 20
  const proofId = id('unauthorized test')
  await assert.rejects(origin.record.staticCall(complete.kitId, proofId, expires, 7, 7, proofId), /Unauthorized/)
  await assert.rejects(desk.applyInspection.staticCall(await relay.getAddress(), complete.kitId, proofId,
    [999, expires, 7, 7, proofId], proofId), /Unauthorized/)
  await assert.rejects(relay.configure.staticCall(await desk.getAddress()), /Unauthorized/)

  const another = await fetch(`${base}/api/session`, { headers: { 'x-station-session': randomUUID() } })
  assert.equal((await another.json()).booking.verdict, 'awaiting')

  const evidence = {
    mode: 'local EVM on Anvil, not public testnet',
    chainId: 31337,
    contracts: Object.fromEntries(Object.entries(deployment.deployMeta).map(([name, row]) => [name, row.address])),
    incomplete: { proof: incomplete.inspections[0].proof, rejected: rejected.hash },
    complete: { proof: complete.inspections[0].proof, accepted: accepted.hash },
  }
  const path = process.env.REBOOK_EVIDENCE_PATH ?? '.runtime/local-evidence.json'
  await writeFile(path, JSON.stringify(evidence, null, 2) + '\n')
  console.log('PASS: real EVM receipts for two inspections, two callbacks, one rejected reservation, and one accepted reservation.')
  console.log('PASS: invalid images, stale sequence, duplicate booking, unauthorized inspection and callback, and isolated session.')
  console.log(`Evidence written to ${path}`)
} finally {
  rpc?.destroy()
  await app?.close()
  anvil.close()
}
