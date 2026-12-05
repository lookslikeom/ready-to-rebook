import { id, keccak256 } from 'ethers'
import { KIT } from '../../api/kit.mjs'
import { height, inspectPixels, width } from '../../api/slot-inspection.mjs'
import weights from '../../api/slot-model-weights.json'
import { samples } from './config.js'

export const isHostedDemo = true
const stations = new Map()

function stall(status, message) {
  return Object.assign(new Error(message), { status })
}
function stationFor(session) {
  if (!stations.has(session)) {
    const station = import('./browser-evm.js').then(async ({ createBrowserChain }) => ({
      chain: await createBrowserChain(), kitId: id(`ready-to-rebook:${session}`),
      inspections: [], reservations: [], queue: Promise.resolve(),
    }))
    stations.set(session, station)
    station.catch(() => stations.delete(session))
  }
  return stations.get(session)
}
function enqueue(station, fn) {
  const run = station.queue.then(fn)
  station.queue = run.catch(() => {})
  return run
}

export async function stationRequest(path, options, session) {
  const station = await stationFor(session)
  if (options.signal?.aborted) throw new DOMException('Aborted', 'AbortError')
  return enqueue(station, async () => {
    const { chain, kitId, inspections, reservations } = station
    if (path === '/api/session') {
      return {
        kit: KIT, kitId, mode: 'browser', vision: weights.family, networks: null,
        booking: await chain.status(kitId), inspections: [...inspections], reservations: [...reservations],
      }
    }
    const booking = await chain.status(kitId)
    if (path === '/api/inspections') {
      if (booking.borrower) throw stall(409, 'This kit has a reservation. Start a new demo session.')
      const fixture = typeof options.body === 'string' ? JSON.parse(options.body).fixture : undefined
      if (fixture && !Object.hasOwn(samples, fixture)) throw stall(400, 'Choose a sample photo.')
      const photo = fixture ? await loadSample(fixture) : options.body
      const { pixels, photoHash } = await readPixels(photo)
      const result = inspectPixels(pixels, weights)
      const inspectionId = crypto.randomUUID()
      const evidence = await chain.inspect(kitId, id(inspectionId), photoHash, result)
      const inspection = {
        id: inspectionId, result, phase: 'confirmed', photoHash, ...evidence,
        source: fixture ? 'sample' : 'photo', fixture, createdAt: new Date().toISOString(),
      }
      inspections.unshift(inspection)
      return { inspection }
    }
    if (path === '/api/reservations') {
      if (booking.borrower) throw stall(409, 'This kit is already reserved.')
      const { sequence } = JSON.parse(options.body)
      if (!sequence || sequence !== booking.sequence) throw stall(409, 'Wait for the latest inspection before reserving.')
      const outcome = await chain.reserve(kitId, sequence)
      const reservation = { id: crypto.randomUUID(), createdAt: new Date().toISOString(), sequence, ...outcome }
      reservations.unshift(reservation)
      return { reservation }
    }
    throw stall(404, 'Unknown station request.')
  })
}

async function loadSample(fixture) {
  const response = await fetch(samples[fixture].url)
  if (!response.ok) throw stall(404, 'This sample could not be loaded.')
  return response.blob()
}

async function readPixels(photo) {
  if (!(photo instanceof Blob) || photo.size > 8 * 1024 * 1024)
    throw stall(400, 'Choose a JPEG, PNG, or WebP under 8 MB.')
  let bitmap
  try {
    bitmap = await createImageBitmap(photo)
  } catch {
    throw stall(400, 'The photo could not be decoded.')
  }
  try {
    if (Math.min(bitmap.width, bitmap.height) < 160 || bitmap.width * bitmap.height > 18_000_000)
      throw stall(400, 'Use a photo of at least 160 pixels per side and at most 18 megapixels.')
    const canvas = document.createElement('canvas')
    canvas.width = width
    canvas.height = height
    const context = canvas.getContext('2d', { willReadFrequently: true })
    context.fillStyle = '#e4e7d9'
    context.fillRect(0, 0, width, height)
    context.drawImage(bitmap, 0, 0, width, height)
    const { data } = context.getImageData(0, 0, width, height)
    const pixels = Uint8Array.from({ length: width * height }, (_, index) => {
      const start = index * 4
      return Math.round(0.2126 * data[start] + 0.7152 * data[start + 1] + 0.0722 * data[start + 2])
    })
    return { pixels, photoHash: keccak256(pixels) }
  } finally {
    bitmap.close()
  }
}
