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
  const statusLabel = loading
    ? 'Checking'
    : used
      ? 'Already used'
      : valid
        ? result?.kind === 'receipt'
          ? 'Valid receipt'
          : 'Valid'
        : 'Not valid'

  return (
    <main className="verify-page">
      <section className="verify-panel" aria-live="polite">
        <h1>Code verification</h1>
        {loading ? (
          <p role="status">Checking this code…</p>
        ) : (
          <>
            <span className={`verify-status${valid || used ? '' : ' is-invalid'}`}>
              {statusLabel}
            </span>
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
    </main>
  )
}

export default VerifyPage
