import { Camera, History, RotateCcw, Search, Square } from 'lucide-react'
import { useCallback, useEffect, useRef, useState } from 'react'
import type { FormEvent } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { ApiError, getJson, postJson } from '../features/auth/apiClient'
import { usePageMeta } from '../hooks/usePageMeta'
import './VerificationPages.css'

const REASON_TITLES: Record<string, string> = {
  valid: 'Valid code',
  already_used: 'Already used',
  too_early: 'Check-in not open yet',
  window_closed: 'Check-in closed',
  event_cancelled: 'Event cancelled',
  ticket_cancelled: 'Ticket cancelled',
  order_cancelled: 'Order cancelled',
  unpaid: 'Not paid yet',
  awaiting_confirmation: 'Awaiting confirmation',
  held_for_review: 'Held for review',
  payment_failed: 'Payment failed',
  payment_reference: 'Payment reference',
  not_found: 'Code not found',
  wrong_event: 'Wrong event',
  wrong_action: 'Wrong action',
  needs_attention: 'Needs attention',
  not_ready: 'Not ready yet',
}

const REASON_WHY: Record<string, string> = {
  already_used: 'This code was already checked in. Each code works once.',
  too_early: 'Check-in opens 12 hours before the event starts.',
  window_closed: 'Check-in closes 2 hours after the event ends.',
  event_cancelled: 'The owner cancelled this event.',
  ticket_cancelled: 'This ticket was cancelled or refunded.',
  order_cancelled: 'This order was cancelled.',
  unpaid: 'The payment has not been confirmed yet.',
  awaiting_confirmation: 'The payment is still waiting for confirmation.',
  held_for_review: 'The payment needs the owner to check it.',
  payment_failed: 'The payment did not succeed.',
  payment_reference: 'A payment reference is not a ticket or pass code. Use the code on the ticket or pass.',
  not_found: 'No ticket, pass or receipt has this code. Check it for typos.',
  wrong_event: 'This ticket belongs to a different event.',
  wrong_action: 'Use Check in for tickets and Mark collected for shop orders.',
  needs_attention: 'This paid order needs the owner to check it.',
  not_ready: 'This order cannot be handed over in its current state.',
}

interface ScanResult {
  kind: 'ticket' | 'order' | 'receipt'
  valid?: boolean
  used?: boolean
  reason?: string
  status?: string
  message?: string
  short_code?: string
  short_code_display?: string
  code?: string
  title?: string
  event?: string
  ticket_type?: string
  holder_name?: string
  order_number?: string
  order_status?: string
  fulfilment_method?: string
  items?: string[]
  used_at_label?: string
  checked_in_by?: string
}

interface ScanLogEntry {
  code: string
  label: string
  tone: 'success' | 'used' | 'invalid'
  at: string
}

interface BarcodeDetectorLike {
  detect: (source: CanvasImageSource) => Promise<Array<{ rawValue: string }>>
}

type BarcodeDetectorConstructor = new (options?: { formats?: string[] }) => BarcodeDetectorLike

function formatWhen(value: string | null | undefined) {
  if (!value) return ''
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return ''
  return new Intl.DateTimeFormat('en-KE', {
    dateStyle: 'medium',
    timeStyle: 'short',
    timeZone: 'Africa/Nairobi',
  }).format(date)
}

function extractCode(raw: string) {
  const text = raw.trim()
  if (!/^https?:\/\//i.test(text)) return text
  try {
    const parsed = new URL(text)
    const parts = parsed.pathname.split('/').filter(Boolean)
    if (parts.length >= 2 && parts[parts.length - 2] === 'verify') return parts[parts.length - 1]
    return parts[parts.length - 1] || text
  } catch {
    return text
  }
}

function vibrate(pattern: number | number[]) {
  try {
    if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
      navigator.vibrate(pattern)
    }
  } catch {
    // Vibration is optional; ignore unsupported browsers.
  }
}

function StudioScanPage() {
  usePageMeta('Scan — Studio', 'Scan ticket and collection codes.')
  const [code, setCode] = useState('')
  const [result, setResult] = useState<ScanResult | null>(null)
  const [message, setMessage] = useState('')
  const [error, setError] = useState('')
  const [loading, setLoading] = useState(false)
  const [failureTitle, setFailureTitle] = useState('')
  const [failureWhy, setFailureWhy] = useState('')
  const [lastTried, setLastTried] = useState('')
  const [searchParams] = useSearchParams()
  const eventId = searchParams.get('event') || ''
  const [acting, setActing] = useState(false)
  const [cameraError, setCameraError] = useState('')
  const [scanning, setScanning] = useState(false)
  const [feedback, setFeedback] = useState<
    'success' | 'used' | 'invalid' | 'mfa' | 'limited' | 'error' | ''
  >('')
  const [history, setHistory] = useState<ScanLogEntry[]>([])
  const videoRef = useRef<HTMLVideoElement>(null)
  const streamRef = useRef<MediaStream | null>(null)
  const frameRef = useRef<number | null>(null)
  const scanningRef = useRef(false)

  const stopCamera = useCallback(() => {
    scanningRef.current = false
    setScanning(false)
    if (frameRef.current !== null) {
      window.cancelAnimationFrame(frameRef.current)
      frameRef.current = null
    }
    streamRef.current?.getTracks().forEach((track) => track.stop())
    streamRef.current = null
    if (videoRef.current) videoRef.current.srcObject = null
  }, [])

  useEffect(() => {
    return () => {
      stopCamera()
    }
  }, [stopCamera])

  const record = useCallback((entry: Omit<ScanLogEntry, 'at'>) => {
    setHistory((previous) => [
      { ...entry, at: formatWhen(new Date().toISOString()) },
      ...previous,
    ].slice(0, 10))
  }, [])

  const lookup = useCallback(
    async (rawCode: string) => {
      const trimmed = extractCode(rawCode)
      if (!trimmed) {
        setError('Enter a ticket or collection code.')
        setResult(null)
        return
      }
      setLoading(true)
      setError('')
      setMessage('')
      setFeedback('')
      setFailureTitle('')
      setFailureWhy('')
      setLastTried(trimmed)
      try {
        const data = await getJson<ScanResult>(
          `/studio/verify/?code=${encodeURIComponent(trimmed)}${eventId ? `&event=${encodeURIComponent(eventId)}` : ''}`,
        )
        setResult({ ...data, code: data.short_code_display || data.code || trimmed })
        setCode(trimmed)
        if (data.used || data.status === 'used' || data.reason === 'already_used') {
          setFeedback('used')
          setFailureTitle('Already used')
          setFailureWhy(REASON_WHY.already_used)
          vibrate([40, 60, 40])
          record({ code: trimmed, label: 'Already used', tone: 'used' })
        } else {
          setFeedback('success')
          vibrate(60)
          record({
            code: trimmed,
            label: data.kind === 'ticket' ? 'Ticket found' : data.kind === 'order' ? 'Order found' : 'Receipt found',
            tone: 'success',
          })
        }
      } catch (caught) {
        vibrate(140)
        setResult(null)
        if (caught instanceof ApiError) {
          const data = caught.data as unknown as ScanResult & { code?: string; detail?: string }
          const reason = String(data.reason || '')
          const title = REASON_TITLES[reason || ''] || (caught.status === 404 ? 'Code not found' : 'Could not check')
          if (data.kind && data.kind !== 'receipt') {
            setResult({ ...data, code: data.short_code_display || trimmed })
          }
          setFailureTitle(title)
          setFailureWhy(
            REASON_WHY[reason || ''] ||
              (caught.status === 429
                ? 'Too many checks in a short time. Wait a moment and try again.'
                : caught.status === 403 && (caught.code === 'mfa_required' || data.code === 'mfa_required')
                  ? 'Your account needs its 6-digit authenticator code first.'
                  : caught.status === 401
                    ? 'Sign in as the owner or staff to scan codes.'
                    : caught.status >= 500 || caught.status === 0
                      ? 'The server did not answer. Try again in a moment.'
                      : 'This code could not be checked.'),
          )
          if (caught.status === 429) {
            setFeedback('limited')
          } else if (caught.status === 403 && (caught.code === 'mfa_required' || data.code === 'mfa_required')) {
            setFeedback('mfa')
            setFailureTitle('2FA code needed')
          } else if (caught.status === 401) {
            setFeedback('invalid')
            setFailureTitle('Sign-in needed')
          } else if (caught.status >= 500 || caught.status === 0) {
            setFeedback('error')
            setFailureTitle('Could not check right now')
          } else if (reason === 'already_used' || data.used) {
            setFeedback('used')
          } else {
            setFeedback('invalid')
          }
          setError(caught.message || title)
          record({
            code: trimmed,
            label: title,
            tone: data.used || reason === 'already_used' ? 'used' : 'invalid',
          })
        } else {
          setFeedback('error')
          setFailureTitle('Could not check right now')
          setFailureWhy('Check your connection and try again.')
          setError('This code could not be checked right now.')
          record({ code: trimmed, label: 'Could not check', tone: 'invalid' })
        }
      } finally {
        setLoading(false)
      }
    },
    [eventId, record],
  )

  const startCamera = useCallback(async () => {
    setCameraError('')
    if (!navigator.mediaDevices?.getUserMedia) {
      setCameraError(
        'Camera permission was denied or the camera is unavailable. Type the code in the field below.',
      )
      return
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: 'environment' },
        audio: false,
      })
      streamRef.current = stream
      const video = videoRef.current
      if (!video) {
        stopCamera()
        return
      }
      video.srcObject = stream
      await video.play().catch(() => undefined)
      scanningRef.current = true
      setScanning(true)

      const canvas = document.createElement('canvas')
      const context = canvas.getContext('2d', { willReadFrequently: true })
      const detectorConstructor = (
        window as unknown as { BarcodeDetector?: BarcodeDetectorConstructor }
      ).BarcodeDetector
      const detector = detectorConstructor
        ? new detectorConstructor({ formats: ['qr_code'] })
        : null
      let jsQrDecoder: ((data: Uint8ClampedArray, width: number, height: number) => { data?: string } | null) | null = null

      async function onFrame() {
        if (!scanningRef.current) return
        const currentVideo = videoRef.current
        if (currentVideo && currentVideo.readyState >= 2) {
          try {
            let detected = ''
            if (detector) {
              const codes = await detector.detect(currentVideo)
              detected = codes[0]?.rawValue ?? ''
            } else {
              if (!jsQrDecoder) {
                const module = await import('jsqr')
                jsQrDecoder = module.default as unknown as typeof jsQrDecoder
              }
              if (context) {
                canvas.width = currentVideo.videoWidth
                canvas.height = currentVideo.videoHeight
                context.drawImage(currentVideo, 0, 0, canvas.width, canvas.height)
                const image = context.getImageData(0, 0, canvas.width, canvas.height)
                const decoded = jsQrDecoder?.(image.data, image.width, image.height)
                detected = decoded?.data ?? ''
              }
            }
            if (detected) {
              stopCamera()
              setCode(detected)
              await lookup(detected)
              return
            }
          } catch {
            // Keep scanning; a single frame may fail while the camera focuses.
          }
        }
        if (scanningRef.current) {
          frameRef.current = window.requestAnimationFrame(() => void onFrame())
        }
      }
      frameRef.current = window.requestAnimationFrame(() => void onFrame())
    } catch {
      stopCamera()
      setCameraError(
        'Camera permission was denied or the camera is unavailable. Type the code in the field below.',
      )
    }
  }, [lookup, stopCamera])

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    await lookup(code)
  }

  function scanNext() {
    stopCamera()
    setResult(null)
    setMessage('')
    setError('')
    setCode('')
    setFeedback('')
    setFailureTitle('')
    setFailureWhy('')
    setCameraError('')
  }

  async function handleAction() {
    if (!result || !result.code) return
    const action = result.kind === 'ticket' ? 'checkin' : 'collect'
    setActing(true)
    setError('')
    setMessage('')
    try {
      const data = await postJson<{ detail?: string; status?: string; used_at_label?: string }>(
        '/studio/verify/',
        { code: result.code, action, ...(eventId ? { event: Number(eventId) } : {}) },
      )
      setMessage(data.detail || (action === 'checkin' ? 'Checked in.' : 'Marked collected.'))
      setFeedback('success')
      vibrate(60)
      setResult({
        ...result,
        used: true,
        status: data.status || 'used',
        used_at_label: data.used_at_label || formatWhen(new Date().toISOString()),
      })
      record({
        code: result.code,
        label: action === 'checkin' ? 'Checked in' : result.fulfilment_method === 'DELIVERY' ? 'Marked delivered' : 'Marked collected',
        tone: 'success',
      })
    } catch (caught) {
      if (caught instanceof ApiError && caught.status === 409) {
        setError(caught.message)
        setFeedback('used')
        vibrate([40, 60, 40])
        setResult({
          ...result,
          used: true,
          status: 'already_used',
          message: caught.message,
        })
        record({ code: result.code, label: 'Already used', tone: 'used' })
      } else {
        setError(
          caught instanceof ApiError
            ? caught.message
            : 'This action could not be completed right now.',
        )
        setFeedback('invalid')
        vibrate(140)
      }
    } finally {
      setActing(false)
    }
  }

  const used = Boolean(result?.used) || result?.status === 'used' || result?.status === 'already_used'
  const isDelivery = result?.kind === 'order' && result?.fulfilment_method === 'DELIVERY'
  const actionLabel = result?.kind === 'ticket' ? 'Check in' : isDelivery ? 'Mark delivered' : 'Mark collected'

  return (
    <div className="scan-page">
      <header className="studio-page-heading">
        <span className="studio-eyebrow">Studio</span>
        <h1>Scan</h1>
        <p>Scan a ticket or collection QR code, or type the code below.</p>
      </header>

      <section className="scan-panel" aria-labelledby="scan-camera-title">
        <h2 id="scan-camera-title">Camera</h2>
        <div className="scan-actions">
          {!scanning ? (
            <button className="button button-primary" onClick={() => void startCamera()} type="button">
              <Camera aria-hidden="true" size={16} /> Start camera
            </button>
          ) : (
            <button className="button button-outline" onClick={stopCamera} type="button">
              <Square aria-hidden="true" size={16} /> Stop camera
            </button>
          )}
          {result && (
            <button className="button button-outline" onClick={scanNext} type="button">
              <RotateCcw aria-hidden="true" size={16} /> Scan next
            </button>
          )}
        </div>
        {cameraError && (
          <p className="studio-form-error" role="alert">
            {cameraError}
          </p>
        )}
        <video className="scan-video" muted playsInline ref={videoRef} hidden={!scanning} />
      </section>

      {scanning && (
        <div className="scan-camera-fullscreen" role="dialog" aria-label="Camera scanner" aria-modal="true">
          <div className="scan-camera-stage">
            <div className="scan-frame" aria-hidden="true" />
            <p className="scan-camera-hint">Hold the QR code inside the frame.</p>
            <button className="button button-outline" onClick={stopCamera} type="button">
              <Square aria-hidden="true" size={16} /> Stop camera
            </button>
          </div>
        </div>
      )}

      <section className="scan-panel" aria-labelledby="scan-manual-title">
        <h2 id="scan-manual-title">Code</h2>
        <form className="scan-field" noValidate onSubmit={(event) => void handleSubmit(event)}>
          <label htmlFor="scan-code-input">Ticket or collection code</label>
          <input
            autoComplete="off"
            id="scan-code-input"
            onChange={(event) => setCode(event.target.value)}
            placeholder="Paste or type the code"
            type="text"
            value={code}
          />
          <div className="scan-actions">
            <button className="button button-primary" disabled={loading} type="submit">
              <Search aria-hidden="true" size={16} /> {loading ? 'Looking up…' : 'Look up'}
            </button>
          </div>
        </form>
      </section>

      {feedback && (
        <div className={`scan-feedback is-${feedback}`} role="status" aria-live="assertive">
          {feedback === 'success'
            ? 'Valid code'
            : feedback === 'used'
              ? 'Already used'
              : failureTitle || 'Could not check'}
        </div>
      )}
      {error && (
        <p className="studio-form-error" role="alert">
          {error}
        </p>
      )}
      {failureWhy && feedback && feedback !== 'success' && (
        <p className="scan-why">Why? {failureWhy}</p>
      )}
      {feedback === 'mfa' && (
        <p className="scan-why">
          <Link className="text-link" to="/account">
            Enter your 6-digit authenticator code
          </Link>{' '}
          and then come back to Scan.
        </p>
      )}
      {(feedback === 'error' || feedback === 'limited') && (
        <div className="scan-actions">
          <button
            className="button button-primary"
            disabled={loading}
            onClick={() => void lookup(lastTried || code)}
            type="button"
          >
            Retry
          </button>
        </div>
      )}
      {message && (
        <p className="studio-form-success" role="status">
          {message}
        </p>
      )}

      {result && (
        <section className="scan-result" aria-live="polite">
          <h2>
            {result.kind === 'ticket'
              ? 'Event ticket'
              : result.kind === 'order'
                ? 'Shop order'
                : 'Receipt'}
          </h2>
          {result.kind === 'ticket' && (
            <dl>
              <div>
                <dt>Attendee</dt>
                <dd>{result.holder_name || '—'}</dd>
              </div>
              <div>
                <dt>Event</dt>
                <dd>{result.event || result.title || '—'}</dd>
              </div>
              <div>
                <dt>Ticket</dt>
                <dd>{result.ticket_type || '—'}</dd>
              </div>
              <div>
                <dt>Code</dt>
                <dd>
                  <code>{result.code}</code>
                </dd>
              </div>
            </dl>
          )}
          {result.kind === 'order' && (
            <dl>
              <div>
                <dt>Order</dt>
                <dd>{result.order_number || '—'}</dd>
              </div>
              <div>
                <dt>Status</dt>
                <dd>{result.order_status || '—'}</dd>
              </div>
              <div>
                <dt>Items</dt>
                <dd>{result.items?.length ? result.items.join(', ') : '—'}</dd>
              </div>
              <div>
                <dt>Code</dt>
                <dd>
                  <code>{result.code}</code>
                </dd>
              </div>
            </dl>
          )}
          {result.kind === 'receipt' && (
            <p className="verify-message" role="status">
              {result.message || 'Valid receipt'}
            </p>
          )}
          {used && result.kind !== 'receipt' && (
            <p className="studio-form-error" role="alert">
              {result.kind === 'order' ? 'Already completed' : 'Already used'}
              {result.used_at_label ? ` at ${result.used_at_label}` : ''}
              {result.checked_in_by ? ` by ${result.checked_in_by}` : ''}
            </p>
          )}
          {result.kind !== 'receipt' && !used && (
            <div className="scan-result-actions">
              <button
                className="button button-primary scan-checkin-button"
                disabled={acting}
                onClick={() => void handleAction()}
                type="button"
              >
                {acting ? 'Saving…' : actionLabel}
              </button>
            </div>
          )}
        </section>
      )}

      <section className="scan-panel scan-history" aria-labelledby="scan-history-title">
        <h2 id="scan-history-title">
          <History aria-hidden="true" size={16} /> Last 10 scans
        </h2>
        {history.length === 0 ? (
          <p className="scan-history-empty">Scans you check will appear here.</p>
        ) : (
          <ol className="scan-history-list">
            {history.map((entry, index) => (
              <li className={`scan-history-row is-${entry.tone}`} key={`${entry.code}-${index}`}>
                <span className="scan-history-code">{entry.code}</span>
                <span className="scan-history-label">{entry.label}</span>
                <span className="scan-history-time">{entry.at}</span>
              </li>
            ))}
          </ol>
        )}
      </section>
    </div>
  )
}

export default StudioScanPage
