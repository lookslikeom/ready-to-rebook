import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import test from 'node:test'
import sharp from 'sharp'
import { interpretParts } from '../api/kit.mjs'
import { inspectPhoto, normalizePhoto } from '../api/vision.mjs'

test('inference results agree with the Solidity mask semantics', () => {
  const complete = interpretParts({ adapter: 'present', cable: 'present', pouch: 'present' }, 'example')
  assert.deepEqual([complete.knownMask, complete.presentMask, complete.verdict], [7, 7, 'complete'])
  const missing = interpretParts({ adapter: 'present', cable: 'missing', pouch: 'present' }, 'example')
  assert.deepEqual([missing.knownMask, missing.presentMask, missing.verdict], [7, 5, 'incomplete'])
  const review = interpretParts({ adapter: 'present', cable: 'unrecognized', pouch: 'present' }, 'example')
  assert.deepEqual([review.knownMask, review.presentMask, review.verdict], [5, 5, 'review'])
})

test('the bundled neural model distinguishes both fixtures from their pixels', async () => {
  for (const [name, verdict, cable] of [['missing', 'incomplete', 'missing'], ['complete', 'complete', 'present']]) {
    const photo = await readFile(new URL(`../web/public/fixtures/${name}.webp`, import.meta.url))
    const result = await inspectPhoto(await normalizePhoto(photo))
    assert.equal(result.verdict, verdict)
    assert.equal(result.parts.find((part) => part.id === 'cable').state, cable)
  }
})

test('dark, unsuitable photos go to review and invalid bytes are rejected', async () => {
  await assert.rejects(normalizePhoto(Buffer.from('not an image')), { statusCode: 400 })
  const dark = await sharp({ create: { width: 200, height: 180, channels: 3, background: '#171c17' } }).jpeg().toBuffer()
  const result = await inspectPhoto(await normalizePhoto(dark))
  assert.equal(result.verdict, 'review')
  assert.equal(result.presentMask, 0)
})
