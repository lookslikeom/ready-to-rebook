export const kit = {
  code: 'RR-001',
  name: 'USB-C Travel Kit',
  parts: [
    { id: 'adapter', label: '65W wall adapter', position: 'Left' },
    { id: 'cable', label: 'USB-C cable', position: 'Center' },
    { id: 'pouch', label: 'Travel pouch', position: 'Right' },
  ],
}

export const steps = [
  { key: 'origin', title: 'Inspection recorded', liveNetwork: 'Base Sepolia' },
  { key: 'relay', title: 'Event relayed', liveNetwork: 'Reactive Lasna' },
  { key: 'destination', title: 'Booking updated', liveNetwork: 'Unichain Sepolia' },
]

export const samples = {
  missing: { url: `${import.meta.env.BASE_URL}fixtures/missing.webp`, title: 'Missing cable', alt: 'Wall adapter and travel pouch with the center cable slot empty' },
  complete: { url: `${import.meta.env.BASE_URL}fixtures/complete.webp`, title: 'Complete kit', alt: 'Wall adapter, coiled USB-C cable, and travel pouch on a pale workbench' },
}

export const phaseLabels = {
  inspecting: 'Reading the photo',
  recording: 'Recording the verdict',
  relaying: 'Waiting for Reactive',
  applying: 'Waiting for the callback',
  confirmed: 'Callback confirmed',
  superseded: 'Inspection superseded',
  delayed: 'Confirmation delayed',
  failed: 'Inspection failed',
}

export const pendingPhases = new Set(['inspecting', 'recording', 'relaying', 'applying'])
export const shortHash = (hash) => hash ? `${hash.slice(0, 10)}…${hash.slice(-6)}` : ''
export const timeLabel = (value) => new Date(value).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit', second: '2-digit' })

const validSession = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i

export function initialSession() {
  const urlSession = new URLSearchParams(window.location.search).get('session')
  if (validSession.test(urlSession ?? '')) return urlSession
  try {
    const previous = localStorage.getItem('rebook-session')
    if (validSession.test(previous ?? '')) return previous
  } catch {}
  return makeSession()
}

export function makeSession() {
  const session = crypto.randomUUID()
  try { localStorage.setItem('rebook-session', session) } catch {}
  return session
}
