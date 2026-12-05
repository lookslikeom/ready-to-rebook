import { useEffect, useRef, useState } from 'react'
import { ArrowDownRight, Camera, Check, CircleAlert, LoaderCircle, ScanLine, Upload, X } from 'lucide-react'
import { kit, samples } from './config.js'

export function Capture({ source, setSource, inspect, busy, inhibited, differsFromResult, phase, result }) {
  const input = useRef(null)
  const video = useRef(null)
  const currentStream = useRef(null)
  const cameraRequest = useRef(0)
  const [stream, setStream] = useState(null)
  const [askingCamera, setAskingCamera] = useState(false)
  const [photoUrl, setPhotoUrl] = useState(null)
  const [cameraError, setCameraError] = useState('')
  const [dragging, setDragging] = useState(false)
  const sample = source.type === 'sample' ? samples[source.key] : null
  const imageUrl = sample?.url ?? photoUrl
  const frameResult = !busy && !stream ? result : null

  useEffect(() => {
    if (source.type !== 'photo') {
      setPhotoUrl(null)
      return
    }
    const url = URL.createObjectURL(source.file)
    setPhotoUrl(url)
    return () => URL.revokeObjectURL(url)
  }, [source])

  useEffect(() => {
    if (video.current && stream) video.current.srcObject = stream
  }, [stream])

  useEffect(() => () => {
    cameraRequest.current++
    currentStream.current?.getTracks().forEach((track) => track.stop())
  }, [])

  function closeCamera() {
    cameraRequest.current++
    currentStream.current?.getTracks().forEach((track) => track.stop())
    currentStream.current = null
    setStream(null)
    setAskingCamera(false)
  }

  async function openCamera() {
    setCameraError('')
    if (!navigator.mediaDevices?.getUserMedia) {
      setCameraError('Camera access needs HTTPS or localhost. You can still upload a photo.')
      return
    }
    const request = ++cameraRequest.current
    setAskingCamera(true)
    try {
      const next = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: { ideal: 'environment' }, width: { ideal: 1280 }, height: { ideal: 853 } },
        audio: false,
      })
      if (request !== cameraRequest.current) {
        next.getTracks().forEach((track) => track.stop())
        return
      }
      currentStream.current = next
      setStream(next)
    } catch {
      if (request === cameraRequest.current) setCameraError('Camera access is unavailable. Upload a photo or use a sample.')
    } finally {
      if (request === cameraRequest.current) setAskingCamera(false)
    }
  }

  function useFile(file) {
    if (!file) return
    if (!['image/jpeg', 'image/png', 'image/webp'].includes(file.type)) {
      setCameraError('Choose a JPEG, PNG, or WebP photo.')
      return
    }
    if (file.size > 8 * 1024 * 1024) {
      setCameraError('This image is over 8 MB. Choose a smaller photo.')
      return
    }
    setCameraError('')
    closeCamera()
    setSource({ type: 'photo', file })
  }

  function snapshot() {
    const camera = video.current
    if (!camera?.videoWidth) {
      setCameraError('The camera is still warming up. Try again in a moment.')
      return
    }
    const canvas = document.createElement('canvas')
    const frame = 1.5
    const width = Math.min(camera.videoWidth, Math.floor(camera.videoHeight * frame))
    const height = Math.min(camera.videoHeight, Math.floor(camera.videoWidth / frame))
    canvas.width = Math.min(width, 1080)
    canvas.height = Math.round(canvas.width / frame)
    canvas.getContext('2d').drawImage(camera, (camera.videoWidth - width) / 2, (camera.videoHeight - height) / 2,
      width, height, 0, 0, canvas.width, canvas.height)
    canvas.toBlob((blob) => {
      if (blob) useFile(new File([blob], 'station-photo.jpg', { type: 'image/jpeg' }))
      else setCameraError('Could not capture the image. Try again or upload a photo.')
    }, 'image/jpeg', 0.9)
  }

  return (
    <section className="panel capture-panel" aria-labelledby="photo-heading">
      <div className="panel-heading">
        <div><h2 id="photo-heading">Inspection photo</h2><p>Lay out the kit with each part in its marked slot.</p></div>
        <ScanLine size={23} strokeWidth={1.6} aria-hidden="true" />
      </div>
      <div className="camera-bezel">
        <div className="camera-rail" aria-hidden="true"><i /><i /></div>
        <div className="photo-frame"
          data-dragging={dragging || undefined}
          data-source={stream ? 'camera' : source.type}
          onDragOver={(event) => { event.preventDefault(); if (!busy) setDragging(true) }}
          onDragLeave={() => setDragging(false)}
          onDrop={(event) => {
            event.preventDefault()
            setDragging(false)
            if (!busy) useFile(event.dataTransfer.files[0])
          }}
        >
          {stream
            ? <video ref={video} autoPlay playsInline muted aria-label="Live equipment camera" />
            : imageUrl && <img src={imageUrl} alt={sample?.alt ?? 'Photo selected for inspection'} />}
          <span className="photo-tag"><i className={stream ? 'live' : undefined} />{stream ? 'Camera on' : sample ? 'Sample photo' : 'Your photo'}</span>
          <div className="image-guides" aria-hidden="true">
            {kit.parts.map(({ id }) => {
              const mark = frameResult?.result?.parts.find((part) => part.id === id)?.state
              const MarkIcon = mark === 'present' ? Check : mark === 'missing' ? X : CircleAlert
              return <div className="slot-guide" data-slot={id} data-state={mark} key={id}>
                <i /><i /><i /><i />
                <span>{id === 'adapter' ? 'Adapter' : id === 'cable' ? 'Cable' : 'Pouch'}{mark && <MarkIcon size={12} />}</span>
              </div>
            })}
          </div>
          {(busy || frameResult?.result) && <div key={busy ? 'scanning' : frameResult.id} className={busy ? 'scan-sweep scanning' : 'scan-sweep scanned'} aria-hidden="true" />}
        </div>
        <div className="camera-rail" aria-hidden="true"><i /><i /></div>
      </div>
      <div className="capture-inputs">
        <div className="sample-controls" aria-label="Choose a sample photo">
          {Object.entries(samples).map(([key, choice]) => (
            <button key={key} className="sample-choice" type="button"
              aria-pressed={sample === choice && !stream} disabled={busy}
              onClick={() => { closeCamera(); setCameraError(''); setSource({ type: 'sample', key }) }}>
              <img src={choice.url} alt="" aria-hidden="true" />
              <span>{choice.title}</span>
            </button>
          ))}
        </div>
        <input ref={input} type="file" accept="image/jpeg,image/png,image/webp" hidden
          aria-label="Upload an inspection photo" onChange={(event) => { useFile(event.target.files?.[0]); event.target.value = '' }} />
        <div className="file-controls">
          <button className="icon-button" type="button" disabled={busy} aria-label="Upload photo" title="Upload photo" onClick={() => input.current.click()}><Upload size={17} /></button>
          <button className="icon-button" type="button" disabled={busy || askingCamera} aria-label={stream ? 'Close camera' : 'Use camera'} title={stream ? 'Close camera' : 'Use camera'} onClick={stream ? closeCamera : openCamera}>
            {askingCamera ? <LoaderCircle className="spin" size={17} /> : stream ? <X size={17} /> : <Camera size={18} />}
          </button>
        </div>
        {stream
          ? <button className="button primary capture-action" type="button" onClick={snapshot}><Camera size={17} />Take photo</button>
          : <button className="button primary capture-action" type="button" onClick={inspect} disabled={busy || inhibited}>
              {busy ? <LoaderCircle className="spin" size={17} /> : <ScanLine size={18} />}{busy ? (phase || 'Starting inspection') : 'Run inspection'}{!busy && <ArrowDownRight className="button-arrow" size={16} aria-hidden="true" />}
            </button>}
      </div>
      {cameraError && <p className="inline-error" role="alert">{cameraError}</p>}
      {(stream || differsFromResult) && <p className="capture-hint">
        {stream ? 'Fit the three parts inside the frame.' : 'Run an inspection to update the checklist.'}
      </p>}
    </section>
  )
}
