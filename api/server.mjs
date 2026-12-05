import { createServer } from 'node:http'
import { readFile, stat } from 'node:fs/promises'
import { createReadStream } from 'node:fs'
import { randomUUID, timingSafeEqual } from 'node:crypto'
import { join, resolve, sep, extname } from 'node:path'
import { fileURLToPath } from 'node:url'
import { id, keccak256 } from 'ethers'
import { createChain, getKitId } from './chain.mjs'
import { KIT } from './kit.mjs'
import { createStore } from './store.mjs'
import { inspectPhoto, normalizePhoto, visionName } from './vision.mjs'

const root = fileURLToPath(new URL('../web/dist/', import.meta.url))
const fixturePath = (name) => new URL(`../web/public/fixtures/${name}.webp`, import.meta.url)
const initialProof = { origin: null, relay: null, destination: null }
const waiting = ['inspecting', 'recording', 'relaying', 'applying']
const UUID = /^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/i
const MAX_PHOTO = 8 * 1024 * 1024
const AMBIGUOUS_VISION = 'The inspection could not finish. Try a clearer photo or retry.'

export async function createApp({ mode = process.env.CHAIN_MODE ?? 'local', dbPath } = {}) {
  if (!['local', 'omni'].includes(mode)) throw new Error('CHAIN_MODE must be local or omni.')
  const operatorToken = process.env.OPERATOR_TOKEN
  if (mode === 'omni' && (!operatorToken || operatorToken.length < 24))
    throw new Error('Omni mode requires an OPERATOR_TOKEN with at least 24 characters.')

  const chain = await createChain(mode, process.env.DEPLOYMENT_FILE)
  const store = createStore(dbPath ?? process.env.SQLITE_PATH
    ?? fileURLToPath(new URL(`../.runtime/${mode}.sqlite`, import.meta.url)))
  const active = new Map()
  const admitting = new Set()
  let chainQueue = Promise.resolve()
  const serialize = (fn) => {
    const run = chainQueue.then(fn)
    chainQueue = run.catch(() => {})
    return run
  }
  function isAuthorized(req) {
    if (!operatorToken) return true
    const supplied = Buffer.from(req.headers.authorization ?? '')
    const expected = Buffer.from(`Bearer ${operatorToken}`)
    return supplied.length === expected.length && timingSafeEqual(supplied, expected)
  }

  function runInspection(record, normalizedPhoto) {
    const displayProgress = (patch) => {
      const elapsed = Date.now() - Date.parse(record.createdAt)
      if (waiting.includes(patch.phase) && elapsed > 3 * 60_000)
        return { ...patch, phase: 'delayed', error: 'The chain is still catching up. You can retry with a fresh inspection.' }
      return { error: null, ...patch }
    }
    const job = (async () => {
      let current = record
      try {
        if (normalizedPhoto) {
          const result = await inspectPhoto(normalizedPhoto)
          current = store.inspections.patch(record.id, { result, phase: 'recording' })
        }
        await serialize(async () => {
          if (!current.originHash) {
            const seen = await chain.recoverOrigin(current)
            const originHash = seen ?? await chain.record(current)
            current = store.inspections.patch(current.id, { originHash })
          }
          const update = (patch) => store.inspections.patch(current.id, displayProgress(patch))
          const proof = await chain.evidence(current, update)
          update(proof)
        })
      } catch (error) {
        console.warn('Inspection update failed.', error.code ?? error.name)
        if (!current.result) store.inspections.patch(current.id, { phase: 'failed', error: AMBIGUOUS_VISION })
        else store.inspections.patch(current.id, displayProgress({
          phase: current.phase, error: 'Chain confirmation is delayed. The station will retry.',
        }))
      } finally {
        active.delete(record.id)
      }
    })()
    active.set(record.id, job)
  }

  function refreshInspections(session) {
    const records = store.inspections.list(session)
    for (const record of records) {
      const elapsed = Date.now() - Date.parse(record.createdAt)
      const stillTrackable = record.phase === 'delayed' && record.originHash && elapsed < 25 * 60_000
      if ((!waiting.includes(record.phase) && !stillTrackable) || active.has(record.id)) continue
      if (!record.result) store.inspections.patch(record.id, { phase: 'failed', error: 'The station restarted. Please retake the photo.' })
      else runInspection(record)
    }
    return store.inspections.list(session)
  }

  async function sessionState(session) {
    const kitId = getKitId(session)
    const inspections = refreshInspections(session)
    const reservations = store.reservations.list(session)
    const pending = reservations.find((item) => item.hash && item.accepted === null && !active.has(item.id))
    if (pending) {
      const outcome = await chain.reservation(pending.hash, kitId)
      if (outcome) store.reservations.patch(pending.id, outcome)
    }
    return {
      kit: KIT, kitId, mode, vision: visionName(), networks: chain.networks,
      booking: await chain.status(kitId),
      inspections: inspections.map(hideInternal),
      reservations: store.reservations.list(session).map(hideInternal),
    }
  }

  async function api(req, res, url) {
    if (url.pathname === '/api/health' && req.method === 'GET') {
      return json(res, 200, { status: 'ok', mode, vision: visionName(), operatorRequired: Boolean(operatorToken) })
    }
    if (!isAuthorized(req)) return json(res, 401, { error: 'Enter the operator passcode to connect.' })
    const session = req.headers['x-station-session']
    if (typeof session !== 'string' || !UUID.test(session)) return json(res, 400, { error: 'A valid station session is required.' })
    const kitId = getKitId(session)

    if (url.pathname === '/api/session' && req.method === 'GET') return json(res, 200, await sessionState(session))

    if (url.pathname === '/api/inspections' && req.method === 'POST') {
      if (admitting.has(session) || store.inspections.list(session).some((record) => waiting.includes(record.phase)))
        return json(res, 409, { error: 'The previous inspection is still in progress.' })
      admitting.add(session)
      try {
        if (store.reservations.list(session).some((item) => item.accepted === null && (active.has(item.id) || item.hash)))
          return json(res, 409, { error: 'Wait for the reservation to finish before inspecting again.' })
        if ((await chain.status(kitId)).borrower)
          return json(res, 409, { error: 'This kit has a reservation. Start a new demo session to inspect again.' })
        const contentType = req.headers['content-type']?.split(';')[0]
        let photo
        let source = 'photo'
        let fixtureName
        if (contentType === 'application/json') {
          const { fixture } = await parseBody(req)
          if (!['missing', 'complete'].includes(fixture)) return json(res, 400, { error: 'Choose a valid sample photo.' })
          photo = await readFile(fixturePath(fixture))
          source = 'sample'
          fixtureName = fixture
        } else if (['image/jpeg', 'image/png', 'image/webp', 'application/octet-stream'].includes(contentType)) {
          photo = await readBody(req, MAX_PHOTO)
        } else {
          return json(res, 415, { error: 'Use a JPEG, PNG, or WebP photo.' })
        }
        const normalized = await normalizePhoto(photo)
        const recordId = randomUUID()
        const entry = store.inspections.insert({
          id: recordId, inspectionId: id(recordId), session, kitId, source, fixture: fixtureName,
          createdAt: new Date().toISOString(), phase: 'inspecting', photoHash: keccak256(normalized),
          proof: initialProof, cursor: await chain.cursor(),
        })
        runInspection(entry, normalized)
        return json(res, 202, { inspection: hideInternal(entry) })
      } finally {
        admitting.delete(session)
      }
    }

    if (url.pathname === '/api/reservations' && req.method === 'POST') {
      const { sequence } = await parseBody(req)
      if (!Number.isSafeInteger(sequence) || sequence < 1)
        return json(res, 400, { error: 'Wait for an inspection callback before requesting a reservation.' })
      if (admitting.has(session) || store.inspections.list(session).some((record) => waiting.includes(record.phase)))
        return json(res, 409, { error: 'Wait for the latest inspection to finish.' })
      const record = await serialize(async () => {
        if (admitting.has(session) || store.inspections.list(session).some((entry) => waiting.includes(entry.phase)))
          throw httpError(409, 'Wait for the latest inspection to finish.')
        const status = await chain.status(kitId)
        if (status.borrower) throw httpError(409, 'This kit is already reserved.')
        if (status.sequence !== sequence) throw httpError(409, 'The inspection changed. Review the current result and try again.')
        if (store.reservations.list(session).some((item) => item.hash && item.accepted === null))
          throw httpError(409, 'A reservation is already waiting for confirmation.')
        if (admitting.has(session)) throw httpError(409, 'A new inspection is being uploaded.')
        const id = randomUUID()
        store.reservations.insert({ id, session, kitId, sequence, createdAt: new Date().toISOString(), accepted: null })
        active.set(id, true)
        try {
          const outcome = await chain.reserve(kitId, sequence, (hash) => store.reservations.patch(id, { hash }))
          return store.reservations.patch(id, outcome)
        } catch (error) {
          const current = store.reservations.list(session).find((item) => item.id === id)
          if (current?.hash) return current
          return store.reservations.patch(id, { accepted: false, error: 'The reservation could not be broadcast.' })
        } finally {
          active.delete(id)
        }
      })
      return json(res, record.accepted === null ? 202 : 200, { reservation: hideInternal(record) })
    }
    return json(res, 404, { error: 'API endpoint not found.' })
  }

  const server = createServer(async (req, res) => {
    res.setHeader('X-Content-Type-Options', 'nosniff')
    res.setHeader('Referrer-Policy', 'no-referrer')
    res.setHeader('Permissions-Policy', 'camera=(self), microphone=(), geolocation=()')
    if (req.method !== 'GET' && req.method !== 'POST' && req.method !== 'HEAD') return json(res, 405, { error: 'Method not supported.' })
    try {
      const url = new URL(req.url, 'http://localhost')
      if (url.pathname.startsWith('/api/')) await api(req, res, url)
      else await serve(res, url.pathname, req.method)
    } catch (error) {
      if (res.headersSent || res.destroyed) return
      const status = error.statusCode ?? 500
      if (status === 500) console.error('Station request failed.', error.code ?? error.name)
      json(res, status, { error: status === 500 ? 'The station could not complete this request. Please try again.' : error.message })
    }
  })
  return {
    server,
    close: async () => {
      await new Promise((done) => server.close(done))
      await Promise.allSettled([...active.values()])
      chain.close()
      store.close()
    },
  }
}

function hideInternal(record) {
  const { session, cursor, originHash, ...publicFields } = record
  return publicFields
}

function httpError(statusCode, message) {
  return Object.assign(new Error(message), { statusCode })
}

function json(res, status, payload) {
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' })
  res.end(JSON.stringify(payload))
}

async function readBody(req, maximum) {
  if (Number(req.headers['content-length']) > maximum) {
    req.resume()
    throw httpError(413, 'This file is too large. The maximum photo size is 8 MB.')
  }
  const buffers = []
  let bytes = 0
  for await (const chunk of req.iterator({ destroyOnReturn: false })) {
    bytes += chunk.length
    if (bytes > maximum) {
      req.resume()
      throw httpError(413, 'This file is too large. The maximum photo size is 8 MB.')
    }
    buffers.push(chunk)
  }
  return Buffer.concat(buffers)
}

async function parseBody(req) {
  try {
    const value = JSON.parse((await readBody(req, 4096)).toString())
    if (!value || typeof value !== 'object' || Array.isArray(value)) throw new TypeError()
    return value
  } catch (error) {
    throw error.statusCode ? error : httpError(400, 'Send a valid JSON object.')
  }
}

const types = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.webp': 'image/webp', '.png': 'image/png', '.woff2': 'font/woff2', '.svg': 'image/svg+xml', '.ico': 'image/x-icon',
}

async function serve(res, urlPath, method) {
  if (!['GET', 'HEAD'].includes(method)) return json(res, 405, { error: 'Method not supported.' })
  let decoded
  try { decoded = decodeURIComponent(urlPath) } catch { return json(res, 400, { error: 'Invalid URL.' }) }
  const path = resolve(root, `.${decoded === '/' ? '/index.html' : decoded}`)
  if (!path.startsWith(resolve(root) + sep)) return json(res, 404, { error: 'File not found.' })
  try {
    const info = await stat(path)
    if (!info.isFile()) return json(res, 404, { error: 'File not found.' })
    res.writeHead(200, {
      'Content-Type': types[extname(path)] ?? 'application/octet-stream',
      'Content-Length': info.size,
      'Content-Security-Policy': "default-src 'self'; img-src 'self' blob: data:; media-src 'self' blob:; object-src 'none'; base-uri 'none'; frame-ancestors 'none'",
      'Cache-Control': urlPath.startsWith('/assets/') ? 'public, max-age=31536000, immutable' : 'no-cache',
    })
    if (method === 'HEAD') res.end()
    else createReadStream(path).pipe(res)
  } catch {
    const message = path === join(root, 'index.html') ? 'Build the frontend with npm run build first.' : 'File not found.'
    json(res, 404, { error: message })
  }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const app = await createApp()
  const port = Number(process.env.PORT ?? 8787)
  const host = process.env.HOST ?? '127.0.0.1'
  app.server.listen(port, host, () => console.log(`Ready to Rebook API at http://${host}:${port}`))
  const shutdown = async () => {
    await app.close()
    process.exit()
  }
  process.once('SIGTERM', shutdown)
  process.once('SIGINT', shutdown)
}
