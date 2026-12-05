import assert from 'node:assert/strict'
import { test } from 'node:test'
import { id } from 'ethers'
import { createBrowserChain } from '../web/src/browser-evm.js'

test('the hosted contract path rejects an incomplete kit and accepts a complete kit once', async () => {
  const chain = await createBrowserChain()
  const kit = id('test kit')
  assert.equal((await chain.status(kit)).verdict, 'awaiting')

  const missing = await chain.inspect(kit, id('first inspection'), id('first photo'), {
    knownMask: 7, presentMask: 5,
  })
  assert.equal((await chain.status(kit)).bookable, false)
  assert.equal((await chain.reserve(kit, missing.sequence)).accepted, false)

  const complete = await chain.inspect(kit, id('second inspection'), id('second photo'), {
    knownMask: 7, presentMask: 7,
  })
  assert.equal((await chain.status(kit)).bookable, true)
  assert.equal((await chain.reserve(kit, missing.sequence)).accepted, false)
  assert.equal((await chain.reserve(kit, complete.sequence)).accepted, true)
  assert.equal((await chain.reserve(kit, complete.sequence)).accepted, false)

  for (const { proof } of [missing, complete]) {
    const receipts = Object.values(proof)
    assert.equal(receipts.length, 3)
    assert.equal(new Set(receipts.map(({ hash }) => hash)).size, 3)
    for (const { hash, url } of receipts) {
      assert.match(hash, /^0x[0-9a-f]{64}$/)
      assert.equal(url, null)
    }
  }
})
