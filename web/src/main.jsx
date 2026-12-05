import { StrictMode, useCallback, useEffect, useRef, useState } from 'react'
import { createRoot } from 'react-dom/client'
import {
  Activity, Aperture, ClipboardCheck, CircleAlert, FlaskConical, Package,
  RotateCcw, ScanLine, Settings2, X,
} from 'lucide-react'
import '@fontsource-variable/manrope/wght.css'
import '@fontsource-variable/space-grotesk/wght.css'
import { isHostedDemo, stationRequest } from '#station-driver'
import { Capture } from './capture.jsx'
import { ActivityPanel, BookingPanel, Checklist, ProofTrail } from './station-panels.jsx'
import { initialSession, kit, makeSession, pendingPhases, phaseLabels, samples, shortHash } from './config.js'
import './station.css'

const navItems = [
  { key: 'station', label: 'Return station', icon: ScanLine },
  { key: 'booking', label: 'Booking desk', icon: ClipboardCheck },
  { key: 'activity', label: 'Activity', icon: Activity },
]
const headings = {
  station: ['Return station', 'Inspect the kit. See if the next borrower can reserve it.'],
  booking: ['Booking desk', 'Reserve a shared kit once its inspection has cleared.'],
  activity: ['Activity', 'Review the decisions and transactions from this session.'],
}

function readView() {
  const key = window.location.hash.slice(1)
  return navItems.some((item) => item.key === key) ? key : 'station'
}

function getPasscode() {
  try { return sessionStorage.getItem('rebook-operator') ?? '' } catch { return '' }
}

function App() {
  const [view, setView] = useState(readView)
  const [session, setSession] = useState(initialSession)
  const [token, setToken] = useState(getPasscode)
  const [state, setState] = useState(null)
  const [connected, setConnected] = useState(false)
  const [connectionError, setConnectionError] = useState('')
  const [actionError, setActionError] = useState('')
  const [sending, setSending] = useState(false)
  const [reserving, setReserving] = useState(false)
  const [source, setSource] = useState(null)
  const [settings, setSettings] = useState(false)
  const refreshOrder = useRef(0)
  const activeSession = useRef(session)
  activeSession.current = session

  useEffect(() => {
    const updateView = () => setView(readView())
    window.addEventListener('hashchange', updateView)
    return () => window.removeEventListener('hashchange', updateView)
  }, [])

  const request = useCallback((path, options = {}) =>
    stationRequest(path, options, session, token), [session, token])

  const refresh = useCallback(async (signal) => {
    const order = ++refreshOrder.current
    try {
      const next = await request('/api/session', { signal })
      if (!signal?.aborted && activeSession.current === session && order === refreshOrder.current) {
        setState(next)
        setConnected(true)
        setConnectionError('')
      }
      return next
    } catch (error) {
      if (error.name !== 'AbortError' && !signal?.aborted && activeSession.current === session && order === refreshOrder.current) {
        setConnected(false)
        setConnectionError(error.status === 401
          ? 'Enter the operator passcode in connection settings.'
          : isHostedDemo ? 'The browser sandbox could not start. Retry or refresh the page.' : 'The station is offline. Start the API or check its connection.')
      }
    }
  }, [request, session])

  useEffect(() => {
    let timer
    const controller = new AbortController()
    async function poll() {
      const data = await refresh(controller.signal)
      if (controller.signal.aborted) return
      const moving = pendingPhases.has(data?.inspections?.[0]?.phase) || data?.reservations?.[0]?.accepted === null
      timer = window.setTimeout(poll, moving ? 650 : 2200)
    }
    poll()
    return () => { controller.abort(); window.clearTimeout(timer) }
  }, [refresh])

  const latest = state?.inspections[0]
  const captureSource = source ?? { type: 'sample', key: latest?.fixture ?? 'missing' }
  const reservation = state?.reservations[0]
  const displayedInspection = captureSource.type === 'sample' && latest?.fixture === captureSource.key ? latest : null
  const busy = sending || pendingPhases.has(latest?.phase)
  const deskLink = isHostedDemo ? null : `?session=${encodeURIComponent(session)}#booking`
  const mode = state?.mode ?? (isHostedDemo ? 'browser' : 'local')
  const connectionLabel = connected
    ? { omni: 'Omni testnet', browser: 'Browser EVM', local: 'Local EVM' }[mode]
    : connectionError ? 'Offline' : 'Connecting'
  const [heading, subtitle] = headings[view]

  async function inspect() {
    if (busy) return
    setActionError('')
    setSending(true)
    try {
      const sample = captureSource.type === 'sample'
      await request('/api/inspections', {
        method: 'POST',
        headers: { 'content-type': sample ? 'application/json' : captureSource.file.type },
        body: sample ? JSON.stringify({ fixture: captureSource.key }) : captureSource.file,
      })
      await refresh()
    } catch (error) {
      setActionError(error.message)
    } finally {
      setSending(false)
    }
  }

  async function reserve() {
    if (reserving || !state?.booking.sequence) return
    setActionError('')
    setReserving(true)
    try {
      await request('/api/reservations', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ sequence: state.booking.sequence }),
      })
      await refresh()
    } catch (error) {
      setActionError(error.message)
      await refresh()
    } finally {
      setReserving(false)
    }
  }

  function newSession() {
    if (busy || reserving || reservation?.accepted === null) return
    const next = makeSession()
    const url = new URL(window.location.href)
    url.searchParams.delete('session')
    url.hash = 'station'
    window.history.replaceState(null, '', url)
    setState(null)
    setConnected(false)
    setConnectionError('')
    setActionError('')
    setSession(next)
    setSource(null)
    setView('station')
  }

  function saveSettings(value) {
    const trimmed = value.trim()
    try {
      if (trimmed) sessionStorage.setItem('rebook-operator', trimmed)
      else sessionStorage.removeItem('rebook-operator')
    } catch {}
    setToken(trimmed)
    setSettings(false)
  }

  const bookingProps = { booking: state?.booking, inspection: latest, reservation, reserving, reserve, deskLink }
  return (
    <div className="page">
      <a className="skip-link" href="#main-content" onClick={(event) => {
        event.preventDefault()
        document.getElementById('main-content').focus()
      }}>Skip to content</a>
      <header className="topbar">
        <div className="topbar-inner">
          <a className="wordmark" href="#station" aria-label="Ready to Rebook home">
            <span className="brand-symbol"><Aperture size={23} strokeWidth={1.75} /></span>
            <span>Ready to Rebook<small>Equipment checkout</small></span>
          </a>
          <nav className="view-nav" aria-label="Station views">
            {navItems.map(({ key, label, icon: Icon }) => (
              <a key={key} href={`#${key}`} aria-current={view === key ? 'page' : undefined}><Icon size={17} />{label}</a>
            ))}
          </nav>
          <button type="button" className="connection-button" onClick={() => setSettings(true)} aria-label="Connection settings">
            <span className={`connection-dot ${connected ? 'connected' : ''}`} />
            <span>{connectionLabel}</span>
            <Settings2 size={16} />
          </button>
        </div>
      </header>
      <main className="container" id="main-content" tabIndex={-1}>
        <div className="page-intro">
          <div>
            <h1>{heading}<span className="heading-period" aria-hidden="true">.</span></h1>
            <p>{subtitle}</p>
          </div>
          <div className="kit-ident">
            <span className="kit-ident-icon"><Package size={24} strokeWidth={1.65} /></span>
            <div><span className="kit-code">{kit.code} / 3 PIECES</span><strong>{kit.name}</strong></div>
          </div>
        </div>

        {connectionError && <div className="notice error-banner" role="status"><CircleAlert size={19} /><span>{connectionError}</span><button type="button" onClick={() => refresh()}>Retry</button></div>}
        {actionError && <div className="notice error-banner" role="alert"><CircleAlert size={19} /><span>{actionError}</span><button type="button" onClick={() => setActionError('')} aria-label="Dismiss error"><X size={17} /></button></div>}

        {view === 'station' && (
          <div className="station-grid">
            <Capture source={captureSource} setSource={setSource} inspect={inspect} busy={busy} inhibited={!connected || Boolean(state?.booking.borrower)}
              differsFromResult={Boolean(latest?.result && latest.fixture !== captureSource.key && captureSource.type === 'sample')}
              phase={pendingPhases.has(latest?.phase) ? phaseLabels[latest.phase] : undefined}
              result={displayedInspection} />
            <div className="right-column">
              <BookingPanel {...bookingProps} />
              <Checklist inspection={latest} />
            </div>
            <ProofTrail inspection={latest} mode={mode} networks={state?.networks} />
          </div>
        )}

        {view === 'booking' && (
          <div className="station-grid borrower-grid">
            <section className="panel booking-photo" aria-labelledby="equipment-heading">
              <img src={samples.complete.url} alt={samples.complete.alt} />
              <div><span className="kit-code">{kit.code} · 3 pieces</span><h2 id="equipment-heading">{kit.name}</h2><p>65W wall adapter, USB-C cable, and travel pouch.</p></div>
            </section>
            <BookingPanel {...bookingProps} standalone />
            <ProofTrail inspection={latest} mode={mode} networks={state?.networks} />
          </div>
        )}

        {view === 'activity' && <ActivityPanel inspections={state?.inspections} reservations={state?.reservations} />}

        <footer className="station-footer">
          <div><FlaskConical size={16} /><span>{state?.mode === 'omni' ? 'Reactive Omni testnet' : isHostedDemo ? 'Browser demo' : 'Local EVM demo'}<span className="footer-divider" />{state?.mode === 'omni' ? 'Testnet assets only' : isHostedDemo ? 'EthereumJS sandbox · resets on refresh' : 'Isolated Anvil chain'}</span></div>
          <button type="button" className="reset-button" onClick={newSession} disabled={busy || reserving || reservation?.accepted === null}><RotateCcw size={15} />New demo session</button>
        </footer>
      </main>
      {settings && <ConnectionDialog state={state} token={token} connected={connected} close={() => setSettings(false)} save={saveSettings} />}
    </div>
  )
}

function ConnectionDialog({ state, token, connected, close, save }) {
  const dialog = useRef(null)
  const [draft, setDraft] = useState(token)
  useEffect(() => { dialog.current.showModal() }, [])
  return (
    <dialog className="connection-dialog" ref={dialog} onCancel={close} aria-labelledby="connection-heading">
      <div className="section-title"><h2 id="connection-heading">Connection settings</h2><button className="icon-button" type="button" aria-label="Close settings" onClick={close}><X size={19} /></button></div>
      <p>{connected ? state?.mode === 'omni' ? 'Connected to Reactive Omni testnet.' : isHostedDemo ? 'The contracts run in an isolated EthereumJS VM with emulated Omni transport. Refreshing resets the sandbox.' : 'Connected to the local EVM demo.' : 'Connect to the station first.'}</p>
      {state?.networks && <dl className="network-list">
        {Object.entries(state.networks).map(([role, entry]) => (
          <div key={role}><dt>{role === 'destination' ? 'Booking' : role === 'relay' ? 'Relay' : 'Inspection'} · {entry.label}</dt><dd title={entry.address}>{shortHash(entry.address)}</dd></div>
        ))}
      </dl>}
      {!isHostedDemo && <form onSubmit={(event) => { event.preventDefault(); save(draft) }}>
        <label htmlFor="operator-passcode">Operator passcode</label>
        <p id="operator-hint">Required when the station signs transactions on Omni testnet.</p>
        <input id="operator-passcode" type="password" value={draft} onChange={(event) => setDraft(event.target.value)} aria-describedby="operator-hint" autoComplete="off" />
        <button type="submit" className="button primary">{connected ? 'Save settings' : 'Connect station'}</button>
      </form>}
    </dialog>
  )
}

createRoot(document.getElementById('root')).render(<StrictMode><App /></StrictMode>)
