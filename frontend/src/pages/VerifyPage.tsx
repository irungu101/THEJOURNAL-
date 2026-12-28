import { useEffect, useState } from 'react'
import { Link, useParams } from 'react-router-dom'
import { usePageMeta } from '../hooks/usePageMeta'
import './VerificationPages.css'

interface VerifyResponse {
  kind?: 'ticket' | 'order' | 'receipt'
  valid?: boolean
  used?: boolean
  status?: string
  message?: string
  notice?: string
  can_check?: boolean
  used_at_label?: string
}

function VerifyPage() {
  usePageMeta('Verify a code — The Journal', 'Check a ticket, collection code or receipt.')
  const { code = '' } = useParams()
  const [result, setResult] = useState<VerifyResponse | null>(null)
  const [error, setError] = useState('')
  const [loading, setLoading] = useState(true)

  useEffect(() => {
    let active = true
    if (!code.trim()) {
      setError('Not found')
      setLoading(false)
      return
    }
    fetch(`/api/v1/verify/${encodeURIComponent(code.trim())}/`, {
      credentials: 'include',
      headers: { Accept: 'application/json' },
    })
      .then(async (response) => {
        const payload = (await response.json().catch(() => ({}))) as VerifyResponse & {
          detail?: string
        }
        if (!active) return
        if (response.status === 404) {
          setResult({ valid: false, message: 'Not found' })
        } else if (response.status === 429) {
          setResult({
            valid: false,
            message: 'Too many checks. Please wait a moment and try again.',
          })
        } else if (!response.ok) {
          setResult({ valid: false, message: 'This code could not be checked right now.' })
        } else {
          setResult(payload)
        }
      })
      .catch(() => {
        if (active) setResult({ valid: false, message: 'This code could not be checked right now.' })
      })
      .finally(() => {
        if (active) setLoading(false)
      })
    return () => {
      active = false
    }
  }, [code])

  const used = Boolean(result?.used)
  const valid = Boolean(result?.valid) && !used
  const tone = loading ? 'checking' : used ? 'used' : valid ? 'valid' : 'invalid'
  const statusLabel = loading
    ? 'Checking'
    : used
      ? result?.used_at_label
        ? `Already used at ${result.used_at_label}`
        : 'Already used'
      : valid
        ? result?.kind === 'receipt'
          ? 'Valid receipt'
          : 'Valid'
        : 'Not valid'

  return (
    <div className="verify-page">
      <section className={`verify-panel is-${tone}`} aria-live="polite">
        <img alt="The Journal" className="verify-logo" height={40} src="/favicon.svg" width={40} />
        <h1>Code verification</h1>
        {loading ? (
          <p role="status">Checking this code…</p>
        ) : (
          <>
            <span className={`verify-status is-${tone}`}>{statusLabel}</span>
            <p className="verify-message" role={valid || used ? 'status' : 'alert'}>
              {error || result?.message || 'Not found'}
            </p>
            {result?.kind === 'receipt' && valid && (
              <p className="verify-notice">This receipt is recorded as paid.</p>
            )}
            {result?.notice && <p className="verify-notice">{result.notice}</p>}
            {!valid && !used && (
              <p className="verify-notice">
                Check the code and try again. Only The Journal can confirm a code.
              </p>
            )}
          </>
        )}
        <Link className="text-link" to="/">
          Back to The Journal
        </Link>
      </section>
    </div>
  )
}

export default VerifyPage
