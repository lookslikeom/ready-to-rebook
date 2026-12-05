import { useState } from 'react'
import {
  Activity, ArrowRight, Box, Cable, Check, CircleAlert, ClipboardCheck, Clock3, Copy, ExternalLink,
  Fingerprint, GitBranch, LoaderCircle, LockKeyhole, PackageCheck, Plug, ShieldCheck, X,
} from 'lucide-react'
import { kit, pendingPhases, phaseLabels, shortHash, steps, timeLabel } from './config.js'

const icons = { adapter: Plug, cable: Cable, pouch: Box }

export function Checklist({ inspection }) {
  const parts = inspection?.result?.parts
  const inspected = parts?.filter(({ state }) => state === 'present').length ?? 0
  return (
    <section className="panel checklist" aria-labelledby="kit-check-heading">
      <div className="section-title">
        <div><h2 id="kit-check-heading">Kit checklist</h2><p>{parts ? 'Latest inspection' : 'Expected kit contents'}</p></div>
        <span className="count-tag">{parts ? `${inspected} / 3 present` : '3 items'}</span>
      </div>
      <ul>
        {kit.parts.map((part) => {
          const state = parts?.find(({ id }) => id === part.id)?.state ?? 'waiting'
          const Icon = icons[part.id]
          return (
            <li key={part.id}>
              <span className="part-icon"><Icon size={19} /></span>
              <span className="part-name"><strong>{part.label}</strong><small>{part.position} slot</small></span>
              <span className={`part-state ${state}`}>
                {state === 'present' ? <><Check size={14} />Present</>
                  : state === 'missing' ? <><X size={14} />Missing</>
                    : state === 'uncertain' ? <><CircleAlert size={14} />Review</> : 'Pending'}
              </span>
            </li>
          )
        })}
      </ul>
      {parts && <p className="model-label"><Fingerprint size={14} />{inspection.result.model}</p>}
    </section>
  )
}

const bookingCopy = {
  awaiting: ['Awaiting inspection', 'The booking contract needs an inspection before it can accept a reservation.', Clock3],
  wait: ['Updating booking', 'Waiting for the inspection to reach the booking contract.', Clock3],
  incomplete: ['Booking blocked', 'The kit is missing a part. Try reserving it to see the contract reject the booking.', LockKeyhole],
  review: ['Inspection required', 'One or more parts could not be confirmed. Retake the photo to continue.', LockKeyhole],
  complete: ['Ready to reserve', 'All three parts are present and the booking contract has been updated.', PackageCheck],
  expired: ['Inspection expired', 'Take a new photo to make this kit eligible for booking.', Clock3],
  reserved: ['Reservation confirmed', 'The booking contract accepted the reservation for this kit.', Check],
}

export function BookingPanel({ booking, inspection, reservation, reserving, reserve, deskLink, standalone = false }) {
  const pending = pendingPhases.has(inspection?.phase)
  const key = booking?.borrower ? 'reserved' : pending ? 'wait'
    : booking?.verdict === 'complete' && !booking.bookable ? 'expired' : booking?.verdict || 'awaiting'
  const [title, description, Icon] = bookingCopy[key] ?? bookingCopy.awaiting
  const currentReservation = reservation?.sequence === booking?.sequence ? reservation : null
  const busy = reserving || currentReservation?.accepted === null
  const eligibleToTry = Boolean(booking?.sequence) && !booking?.borrower && !pending

  return (
    <section className={`panel booking-panel ${standalone ? 'booking-large' : ''}`} data-verdict={key} aria-labelledby="booking-heading">
      <div className="section-title">
        <div><h2 id="booking-heading">Booking desk</h2><p>{standalone ? kit.name : 'Partner reservation'}</p></div>
        {!standalone && deskLink && <a className="icon-button open-desk" href={deskLink} target="_blank" rel="noreferrer" aria-label="Open booking desk in a new tab" title="Open booking desk"><ExternalLink size={16} /></a>}
      </div>
      <div className="booking-state" aria-live="polite">
        <div className="verdict-face" key={key}>
          <span className="status-icon" aria-hidden="true"><Icon size={29} strokeWidth={1.7} /></span>
          <h3>{title}</h3>
        </div>
        <p>{description}</p>
      </div>
      <button className={`button reserve-button ${key === 'complete' ? 'ready' : ''}`} type="button"
        onClick={reserve} disabled={!eligibleToTry || busy}>
        {busy ? <LoaderCircle className="spin" size={16} />
          : key === 'reserved' ? <Check size={17} /> : <ClipboardCheck size={17} />}
        {busy ? 'Confirming reservation' : key === 'reserved' ? 'Reserved' : 'Reserve kit'}{!busy && key !== 'reserved' && <ArrowRight className="button-arrow" size={16} aria-hidden="true" />}
      </button>
      {currentReservation && currentReservation.accepted !== null && (
        <div className={`reservation-result ${currentReservation.accepted ? 'success' : 'blocked'}`} role="status">
          <span>{currentReservation.accepted ? 'Reservation accepted' : currentReservation.error ? currentReservation.error : 'Reservation rejected by the contract'}</span>
          {currentReservation.hash && <Receipt hash={currentReservation.hash} url={currentReservation.url} label="reservation" />}
        </div>
      )}
    </section>
  )
}

export function Receipt({ hash, url, label = 'transaction' }) {
  const [copied, setCopied] = useState(false)
  async function copy() {
    try {
      await navigator.clipboard.writeText(hash)
      setCopied(true)
      window.setTimeout(() => setCopied(false), 1600)
    } catch {
      setCopied(false)
    }
  }
  return (
    <span className="receipt">
      {url
        ? <a className="tx-id" href={url} target="_blank" rel="noreferrer" title={hash}>{shortHash(hash)}</a>
        : <span className="tx-id" title={hash}>{shortHash(hash)}</span>}
      <button type="button" className="copy-receipt" onClick={copy} aria-label={copied ? 'Copied' : `Copy ${label} hash`} title={copied ? 'Copied' : 'Copy hash'}>{copied ? <Check size={14} /> : <Copy size={13} />}</button>
    </span>
  )
}

const stepIcons = [Fingerprint, GitBranch, ShieldCheck]

export function ProofTrail({ inspection, mode, networks }) {
  const phase = inspection?.phase
  return (
    <section className="panel proof-panel" aria-labelledby="trail-heading">
      <div className="section-title proof-title">
        <div><h2 id="trail-heading">Callback trail</h2><p>Follow the inspection from its origin to the booking contract.</p></div>
        <span className={`proof-indicator ${phase === 'confirmed' ? 'verified' : ''}`}>
          <i />{phase ? phaseLabels[phase] : 'Awaiting inspection'}
        </span>
      </div>
      <ol className="proof-steps">
        {steps.map(({ key, title, liveNetwork }, index) => {
          const receipt = inspection?.proof?.[key]
          const Icon = stepIcons[index]
          const activity = (index === 0 && ['inspecting', 'recording'].includes(phase)) ||
            (index === 1 && phase === 'relaying') || (index === 2 && phase === 'applying')
          return (
            <li key={receipt?.hash ?? key} data-received={Boolean(receipt)}>
              <div className="proof-step-icon" aria-hidden="true">{receipt ? <Check size={17} /> : activity ? <LoaderCircle className="spin" size={16} /> : <Icon size={17} />}</div>
              <div className="proof-step-detail">
                <span>{mode === 'omni' ? networks?.[key]?.label ?? liveNetwork : mode === 'browser' ? ['Sandbox origin', 'Sandbox relay', 'Sandbox booking'][index] : ['Local origin', 'Local relay', 'Local booking'][index]}</span>
                <h3>{title}</h3>
                {receipt ? <Receipt {...receipt} label={title.toLowerCase()} /> : <small>{activity ? 'In progress' : 'Pending'}</small>}
              </div>
            </li>
          )
        })}
      </ol>
      {inspection?.error && <p className="proof-error" role="status">{inspection.error}</p>}
    </section>
  )
}

export function ActivityPanel({ inspections = [], reservations = [] }) {
  const [filter, setFilter] = useState('all')
  const events = [
    ...inspections.map((item) => ({ ...item, type: 'inspection' })),
    ...reservations.map((item) => ({ ...item, type: 'reservation' })),
  ].sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt))
    .filter(({ type }) => filter === 'all' || filter === type)
  return (
    <section className="panel activity-panel" aria-labelledby="activity-heading">
      <div className="section-title">
        <div><h2 id="activity-heading">Station log</h2><p>Inspections and reservation attempts for this session.</p></div>
        <div className="activity-filters" aria-label="Filter station log">
          {[['all', 'All'], ['inspection', 'Inspections'], ['reservation', 'Reservations']].map(([key, label]) =>
            <button key={key} type="button" className="sample-choice" aria-pressed={filter === key} onClick={() => setFilter(key)}>{label}</button>)}
        </div>
      </div>
      {!events.length ? <div className="empty-log"><Activity size={26} /><h3>No activity here yet</h3><p>Run an inspection to start the station log.</p></div> : (
        <ol className="activity-list">
          {events.map((event) => {
            const isInspection = event.type === 'inspection'
            const title = isInspection ? event.result
              ? { complete: 'Complete kit', incomplete: 'Incomplete kit', review: 'Needs review' }[event.result.verdict]
              : 'Kit inspection'
              : event.accepted ? 'Reservation accepted' : event.accepted === null ? 'Reservation submitted' : 'Reservation rejected'
            const receipt = isInspection ? event.proof?.destination : event.hash ? { hash: event.hash, url: event.url } : null
            return (
              <li key={event.id}>
                <span className="part-icon">{isInspection ? <Fingerprint size={19} /> : <ClipboardCheck size={19} />}</span>
                <div className="activity-name"><strong>{title}</strong><span>{isInspection ? phaseLabels[event.phase] : 'Booking desk'}</span></div>
                <time dateTime={event.createdAt}>{timeLabel(event.createdAt)}</time>
                {receipt && <Receipt {...receipt} label={event.type} />}
              </li>
            )
          })}
        </ol>
      )}
    </section>
  )
}
