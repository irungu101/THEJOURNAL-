import { useCallback, useEffect, useState } from 'react'
import type { FormEvent, ReactNode } from 'react'
import { ApiError, getJson, postJson } from './apiClient'
import { useAuth } from './useAuth'
import './TwoFactor.css'

interface TwoFactorStatus {
  enabled: boolean
  required: boolean
  verified: boolean
  setup_required: boolean
  recovery_codes_remaining: number
}

interface SetupPayload {
  secret: string
  otpauth_url: string
  qr_data_uri: string
}

function errorMessage(error: unknown, fallback: string) {
  return error instanceof ApiError ? error.message : fallback
}

function TwoFactorGate({ children }: { children: ReactNode }) {
  const { user, isLoading } = useAuth()
  const [status, setStatus] = useState<TwoFactorStatus | null>(null)
  const [mode, setMode] = useState<'code' | 'recovery'>('code')
  const [code, setCode] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [setup, setSetup] = useState<SetupPayload | null>(null)
  const [recoveryCodes, setRecoveryCodes] = useState<string[]>([])
  const [setupStarted, setSetupStarted] = useState(false)

  useEffect(() => {
    if (isLoading || !user) {
      setStatus(null)
      return
    }
    let active = true
    getJson<TwoFactorStatus>('/auth/2fa/status/')
      .then((value) => {
        if (active) setStatus(value)
      })
      .catch(() => {
        if (active) setStatus(null)
      })
    return () => {
      active = false
    }
  }, [isLoading, user])

  const needsSetup = Boolean(status?.required && status.setup_required)
  const needsChallenge = Boolean(status?.required && !status.verified && !needsSetup)

  useEffect(() => {
    if (!needsSetup || setupStarted) return
    setSetupStarted(true)
    postJson<SetupPayload>('/auth/2fa/setup/', {})
      .then((value) => setSetup(value))
      .catch((caught) =>
        setError(errorMessage(caught, 'Two-factor setup could not start. Try again.')),
      )
  }, [needsSetup, setupStarted])

  const submit = useCallback(
    async (event: FormEvent<HTMLFormElement>) => {
      event.preventDefault()
      setError('')
      const trimmed = code.trim()
      if (!trimmed) {
        setError('Enter your code.')
        return
      }
      setBusy(true)
      try {
        if (needsSetup) {
          const result = await postJson<{ recovery_codes: string[] }>(
            '/auth/2fa/enable/',
            { code: trimmed },
          )
          setRecoveryCodes(result.recovery_codes ?? [])
          setStatus((current) =>
            current
              ? { ...current, enabled: true, verified: true, setup_required: false }
              : current,
          )
          setCode('')
        } else if (mode === 'recovery') {
          await postJson('/auth/2fa/recover/', { code: trimmed })
          setStatus((current) => (current ? { ...current, verified: true } : current))
        } else {
          await postJson('/auth/2fa/verify/', { code: trimmed })
          setStatus((current) => (current ? { ...current, verified: true } : current))
        }
      } catch (caught) {
        setError(
          errorMessage(caught, 'That code could not be checked. Try again.'),
        )
      } finally {
        setBusy(false)
      }
    },
    [code, mode, needsSetup],
  )

  if (!user || !status || (!needsSetup && !needsChallenge)) {
    return <>{children}</>
  }

  if (recoveryCodes.length > 0) {
    return (
      <main className="twofactor-gate" id="main-content">
        <div className="twofactor-card">
          <h1>Two-factor authentication is on</h1>
          <p>
            Save these recovery codes somewhere safe. Each code works once if you
            lose your authenticator app.
          </p>
          <ul className="twofactor-codes">
            {recoveryCodes.map((recoveryCode) => (
              <li key={recoveryCode}>{recoveryCode}</li>
            ))}
          </ul>
          <button
            className="button button-primary"
            onClick={() => setRecoveryCodes([])}
            type="button"
          >
            Continue
          </button>
        </div>
      </main>
    )
  }

  return (
    <main className="twofactor-gate" id="main-content">
      <form className="twofactor-card" noValidate onSubmit={(event) => void submit(event)}>
        <h1>
          {needsSetup
            ? 'Set up two-factor authentication'
            : 'Enter your 6-digit code'}
        </h1>
        {needsSetup ? (
          <>
            <p>
              Your publication requires two-factor authentication for owner and staff
              accounts. Scan this QR code with your authenticator app, then enter the
              6-digit code it shows.
            </p>
            {setup ? (
              <>
                <img
                  alt="Two-factor authentication QR code"
                  className="twofactor-qr"
                  height={200}
                  src={setup.qr_data_uri}
                  width={200}
                />
                <p className="twofactor-secret">
                  Or enter this key: <code>{setup.secret}</code>
                </p>
              </>
            ) : (
              <p role="status">Preparing your QR code…</p>
            )}
          </>
        ) : (
          <p>
            {mode === 'recovery'
              ? 'Enter one of your recovery codes.'
              : 'Open your authenticator app and enter the 6-digit code for The Journal.'}
          </p>
        )}
        <label htmlFor="twofactor-code">
          {mode === 'recovery' && !needsSetup ? 'Recovery code' : '6-digit code'}
        </label>
        <input
          autoComplete="one-time-code"
          autoFocus
          id="twofactor-code"
          inputMode={mode === 'recovery' && !needsSetup ? 'text' : 'numeric'}
          maxLength={20}
          onChange={(event) => setCode(event.target.value)}
          type="text"
          value={code}
        />
        {error && (
          <p className="twofactor-error" role="alert">
            {error}
          </p>
        )}
        <button className="button button-primary" disabled={busy} type="submit">
          {busy ? 'Checking…' : needsSetup ? 'Turn on two-factor' : 'Verify'}
        </button>
        {!needsSetup && (
          <button
            className="twofactor-switch"
            onClick={() => {
              setMode(mode === 'code' ? 'recovery' : 'code')
              setCode('')
              setError('')
            }}
            type="button"
          >
            {mode === 'code'
              ? 'Use a recovery code instead'
              : 'Use my authenticator code instead'}
          </button>
        )}
      </form>
    </main>
  )
}

export default TwoFactorGate
