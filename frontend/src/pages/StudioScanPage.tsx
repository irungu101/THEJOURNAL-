import { Camera, Search, Square } from 'lucide-react'
import { useCallback, useEffect, useRef, useState } from 'react'
import type { FormEvent } from 'react'
import { ApiError, getJson, postJson } from '../features/auth/apiClient'
import { usePageMeta } from '../hooks/usePageMeta'
import './VerificationPages.css'

interface ScanResult {
  kind: 'ticket' | 'order' | 'receipt'
  valid?: boolean
  used?: boolean
  status?: string
  message?: string
  code?: string
  title?: string
  event?: string
  ticket_type?: string
  holder_name?: string
  order_number?: string
  order_status?: string
  items?: string[]
  used_at_label?: string
  checked_in_by?: string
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

function StudioScanPage() {
  usePageMeta('Scan — Studio', 'Scan ticket and collection codes.')
  const [code, setCode] = useState('')
  const [result, setResult] = useState<ScanResult | null>(null)
  const [message, setMessage] = useState('')
  const [error, setError] = useState('')
  const [loading, setLoading] = useState(false)
  const [acting, setActing] = useState(false)
  const [cameraError, setCameraError] = useState('')
  const [scanning, setScanning] = useState(false)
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

  const lookup = useCallback(
    async (rawCode: string) => {
      const trimmed = rawCode.trim()
      if (!trimmed) {
        setError('Enter a ticket or collection code.')
        setResult(null)
        return
      }
      setLoading(true)
      setError('')
      setMessage('')
      try {
        const data = await getJson<ScanResult>(
          `/studio/verify/?code=${encodeURIComponent(trimmed)}`,
        )
        setResult({ ...data, code: trimmed })
        setCode(trimmed)
      } catch (caught) {
        setResult(null)
        setError(
          caught instanceof ApiError
            ? caught.message
            : 'This code could not be checked right now.',
        )
      } finally {
        setLoading(false)
      }
    },
    [],
  )

  const startCamera = useCallback(async () => {
    setCameraError('')
    if (!navigator.mediaDevices?.getUserMedia) {
      setCameraError(
        'Camera scanning is not available on this device. Type the code in the field below.',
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

  async function handleAction() {
    if (!result || !result.code) return
    const action = result.kind === 'ticket' ? 'checkin' : 'collect'
    setActing(true)
    setError('')
    setMessage('')
    try {
      const data = await postJson<{ detail?: string; status?: string; used_at_label?: string }>(
        '/studio/verify/',
        { code: result.code, action },
      )
      setMessage(data.detail || (action === 'checkin' ? 'Checked in.' : 'Marked collected.'))
      setResult({
        ...result,
        used: true,
        status: data.status || 'used',
        used_at_label: data.used_at_label || formatWhen(new Date().toISOString()),
      })
    } catch (caught) {
      if (caught instanceof ApiError && caught.status === 409) {
        setError(caught.message)
        setResult({
          ...result,
          used: true,
          status: 'already_used',
          message: caught.message,
        })
      } else {
        setError(
          caught instanceof ApiError
            ? caught.message
            : 'This action could not be completed right now.',
        )
      }
    } finally {
      setActing(false)
    }
  }

  const used = Boolean(result?.used) || result?.status === 'used' || result?.status === 'already_used'
  const actionLabel = result?.kind === 'ticket' ? 'Check in' : 'Mark collected'

  return (
    <main className="scan-page">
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
        </div>
        <video className="scan-video" muted playsInline ref={videoRef} hidden={!scanning} />
        {cameraError && (
          <p className="studio-form-error" role="alert">
            {cameraError}
          </p>
        )}
      </section>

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

      {error && (
        <p className="studio-form-error" role="alert">
          {error}
        </p>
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
              Already used
              {result.used_at_label ? ` at ${result.used_at_label}` : ''}
              {result.checked_in_by ? ` by ${result.checked_in_by}` : ''}
            </p>
          )}
          {result.kind !== 'receipt' && !used && (
            <div className="scan-result-actions">
              <button
                className="button button-primary"
                disabled={acting}
                onClick={() => void handleAction()}
                style={{ minHeight: '52px', fontSize: '18px', padding: '0 28px' }}
                type="button"
              >
                {acting ? 'Saving…' : actionLabel}
              </button>
            </div>
          )}
        </section>
      )}
    </main>
  )
}

export default StudioScanPage
