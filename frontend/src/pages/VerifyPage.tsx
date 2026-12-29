import { useCallback, useEffect, useState } from 'react'
import { Link, useParams } from 'react-router-dom'
import { usePageMeta } from '../hooks/usePageMeta'
import './VerificationPages.css'

interface VerifyResponse {
  kind?: 'ticket' | 'order' | 'receipt' | 'payment_reference' | null
  valid?: boolean
  used?: boolean
  reason?: string
  status?: string
  message?: string
  detail?: string
  notice?: string
  can_check?: boolean
  used_at_label?: string
  code?: string
}

function statusLabel(reason: string | undefined, valid: boolean, used: boolean): string {
  if (valid) {
    return 'Valid'
  }
  if (used || reason === 'already_used') return 'Already used'
  switch (reason) {
    case 'too_early':
      return 'Check-in not open yet'
    case 'window_closed':
      return 'Check-in closed'
    case 'event_cancelled':
      return 'Event cancelled'
    case 'ticket_cancelled':
      return 'Ticket cancelled'
    case 'order_cancelled':
      return 'Order cancelled'
    case 'unpaid':
      return 'Not paid yet'
    case 'awaiting_confirmation':
      return 'Awaiting confirmation'
    case 'held_for_review':
      return 'Held for review'
    case 'payment_failed':
      return 'Payment failed'
    case 'payment_reference':
      return 'Payment reference'
    case 'not_found':
      return 'Code not found'
    case 'mfa_required':
      return '2FA code needed'
    case 'sign_in_needed':
      return 'Sign-in needed'
    case 'rate_limited':
      return 'Please wait'
    case 'server_error':
      return 'Could not check right now'
    default:
      return 'Could not check'
  }
}

function VerifyPage() {
  usePageMeta('Verify a code — The Journal', 'Check a ticket, collection code or receipt.')
  const { code = '' } = useParams()
  const [result, setResult] = useState<VerifyResponse | null>(null)
  const [httpStatus, setHttpStatus] = useState(0)
  const [networkError, setNetworkError] = useState(false)
  const [attempt, setAttempt] = useState(0)
  const [loading, setLoading] = useState(true)

  const check = useCallback(() => setAttempt((value) => value + 1), [])

  useEffect(() => {
    let active = true
    setLoading(true)
    setNetworkError(false)
    if (!code.trim()) {
      setResult({ valid: false, reason: 'not_found', message: 'Enter a code to check.' })
      setHttpStatus(404)
      setLoading(false)
      return
    }
    fetch(`/api/v1/verify/${encodeURIComponent(code.trim())}/`, {
      credentials: 'include',
      headers: { Accept: 'application/json' },
    })
      .then(async (response) => {
        const payload = (await response.json().catch(() => ({}))) as VerifyResponse & {
          code?: string
        }
        if (!active) return
        setHttpStatus(response.status)
        if (response.status === 429) {
          setResult({
            valid: false,
            reason: 'rate_limited',
            message: 'Too many checks. Please wait a moment and try again.',
          })
        } else if (response.status === 403 && payload.code === 'mfa_required') {
          setResult({
            valid: false,
            reason: 'mfa_required',
            message: payload.detail || 'Enter your 6-digit authenticator code to continue.',
          })
        } else if (response.status >= 500) {
          setResult({ valid: false, reason: 'server_error' })
        } else {
          setResult(payload)
        }
      })
      .catch(() => {
        if (!active) return
        setNetworkError(true)
        setResult({ valid: false, reason: 'server_error' })
      })
      .finally(() => {
        if (active) setLoading(false)
      })
    return () => {
      active = false
    }
  }, [attempt, code])

  const reason = result?.reason
  const used = Boolean(result?.used) || reason === 'already_used'
  const valid = Boolean(result?.valid) && !used
  const serverError = httpStatus >= 500 || networkError || reason === 'server_error'
  const tone = loading
    ? 'checking'
    : valid
      ? 'valid'
      : used
        ? 'used'
        : 'invalid'
  const label = loading ? 'Checking' : statusLabel(reason, valid, used)
  const message =
    result?.message ||
    result?.detail ||
    (serverError
      ? 'This code could not be checked right now.'
      : reason === 'not_found'
        ? 'No code matches what you entered.'
        : 'This code could not be checked.')

  return (
    <div className="verify-page">
      <section className={`verify-panel is-${tone}`} aria-live="polite">
        <img alt="The Journal" className="verify-logo" height={40} src="/favicon.svg" width={40} />
        <span className="eyebrow">The Journal</span>
        <h1>Code verification</h1>
        {loading ? (
          <p role="status">Checking this code…</p>
        ) : (
          <>
            <span className={`verify-status is-${tone}`}>{label}</span>
            <p className="verify-message" role={valid || used ? 'status' : 'alert'}>
              {message}
            </p>
            {result?.kind === 'receipt' && valid && (
              <p className="verify-notice">This receipt is recorded as paid.</p>
            )}
            {result?.notice && <p className="verify-notice">{result.notice}</p>}
            {reason === 'payment_reference' && (
              <p className="verify-notice">
                Open your ticket, pass or receipt to find the code to use here.
              </p>
            )}
            {reason === 'sign_in_needed' && (
              <Link className="button button-primary" to={`/login?next=/verify/${encodeURIComponent(code)}`}>
                Sign in
              </Link>
            )}
            {reason === 'mfa_required' && (
              <Link className="button button-primary" to="/account">
                Enter your 2FA code
              </Link>
            )}
            {serverError && (
              <button className="button button-primary" onClick={check} type="button">
                Retry
              </button>
            )}
            {!valid && !used && !serverError && reason !== 'not_found' && (
              <p className="verify-notice">
                Only The Journal can confirm a code. Check the code and try again.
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
