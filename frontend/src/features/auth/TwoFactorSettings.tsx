import { useEffect, useState } from 'react'
import type { FormEvent } from 'react'
import { ApiError, getJson, postJson } from './apiClient'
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

function message(error: unknown, fallback: string) {
  return error instanceof ApiError ? error.message : fallback
}

/** Account security card for owners and staff: enrol or turn off TOTP 2FA. */
function TwoFactorSettings() {
  const [status, setStatus] = useState<TwoFactorStatus | null>(null)
  const [setup, setSetup] = useState<SetupPayload | null>(null)
  const [code, setCode] = useState('')
  const [password, setPassword] = useState('')
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [recoveryCodes, setRecoveryCodes] = useState<string[]>([])
  const [busy, setBusy] = useState(false)

  useEffect(() => {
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
  }, [])

  async function startSetup() {
    setError('')
    setNotice('')
    setBusy(true)
    try {
      setSetup(await postJson<SetupPayload>('/auth/2fa/setup/', {}))
    } catch (caught) {
      setError(message(caught, 'Two-factor setup could not start. Try again.'))
    } finally {
      setBusy(false)
    }
  }

  async function enable(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setError('')
    setBusy(true)
    try {
      const result = await postJson<{ recovery_codes: string[] }>(
        '/auth/2fa/enable/',
        { code: code.trim() },
      )
      setRecoveryCodes(result.recovery_codes ?? [])
      setSetup(null)
      setCode('')
      setStatus(await getJson<TwoFactorStatus>('/auth/2fa/status/'))
      setNotice('Two-factor authentication is on.')
    } catch (caught) {
      setError(message(caught, 'That code did not match. Try again.'))
    } finally {
      setBusy(false)
    }
  }

  async function disable(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setError('')
    setNotice('')
    setBusy(true)
    try {
      await postJson('/auth/2fa/disable/', {
        password,
        code: code.trim(),
      })
      setPassword('')
      setCode('')
      setStatus(await getJson<TwoFactorStatus>('/auth/2fa/status/'))
      setNotice('Two-factor authentication is off.')
    } catch (caught) {
      setError(
        message(caught, 'Enter your password and a valid code to turn it off.'),
      )
    } finally {
      setBusy(false)
    }
  }

  return (
    <section aria-labelledby="twofactor-settings-title" className="twofactor-card">
      <h2 id="twofactor-settings-title">Account security: two-factor authentication</h2>
      {status ? (
        <p>
          {status.enabled
            ? `Two-factor authentication is on. Recovery codes left: ${status.recovery_codes_remaining}.`
            : 'Two-factor authentication is off.'}
        </p>
      ) : (
        <p role="status">Loading security status…</p>
      )}
      {notice && <p role="status">{notice}</p>}
      {error && (
        <p className="twofactor-error" role="alert">
          {error}
        </p>
      )}
      {recoveryCodes.length > 0 && (
        <>
          <p>Save these recovery codes now. They are shown only once.</p>
          <ul className="twofactor-codes">
            {recoveryCodes.map((recoveryCode) => (
              <li key={recoveryCode}>{recoveryCode}</li>
            ))}
          </ul>
        </>
      )}
      {status && !status.enabled && !setup && (
        <button
          className="studio-membership-primary"
          disabled={busy}
          onClick={() => void startSetup()}
          type="button"
        >
          Set up two-factor authentication
        </button>
      )}
      {setup && (
        <form noValidate onSubmit={(event) => void enable(event)}>
          <p>Scan this QR code with your authenticator app, then enter its code.</p>
          <img
            alt="Two-factor authentication QR code"
            className="twofactor-qr"
            height={180}
            src={setup.qr_data_uri}
            width={180}
          />
          <p>
            Or enter this key: <code>{setup.secret}</code>
          </p>
          <label htmlFor="twofactor-setup-code">6-digit code</label>
          <input
            autoComplete="one-time-code"
            id="twofactor-setup-code"
            inputMode="numeric"
            maxLength={6}
            onChange={(event) => setCode(event.target.value)}
            type="text"
            value={code}
          />
          <button
            className="studio-membership-primary"
            disabled={busy}
            type="submit"
          >
            Turn on two-factor
          </button>
        </form>
      )}
      {status?.enabled && (
        <form noValidate onSubmit={(event) => void disable(event)}>
          <label htmlFor="twofactor-disable-password">Your password</label>
          <input
            autoComplete="current-password"
            id="twofactor-disable-password"
            onChange={(event) => setPassword(event.target.value)}
            type="password"
            value={password}
          />
          <label htmlFor="twofactor-disable-code">
            Authenticator or recovery code
          </label>
          <input
            autoComplete="one-time-code"
            id="twofactor-disable-code"
            onChange={(event) => setCode(event.target.value)}
            type="text"
            value={code}
          />
          <button
            className="studio-membership-secondary"
            disabled={busy}
            type="submit"
          >
            Turn off two-factor
          </button>
        </form>
      )}
    </section>
  )
}

export default TwoFactorSettings
