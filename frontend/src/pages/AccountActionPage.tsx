import { ArrowRight } from 'lucide-react'
import { useState } from 'react'
import type { FormEvent } from 'react'
import { Link, useLocation, useNavigate } from 'react-router-dom'
import { ApiError } from '../features/auth/apiClient'
import {
  confirmPasswordReset,
  redeemAccountInvitation,
} from '../features/auth/authApi'
import { MIN_PASSWORD_LENGTH } from '../features/auth/validation'

interface AccountActionPageProps {
  action: 'setup' | 'reset'
}

function AccountActionPage({ action }: AccountActionPageProps) {
  const { hash, pathname } = useLocation()
  const navigate = useNavigate()
  const fragment = new URLSearchParams(hash.replace(/^#/, ''))
  const token = fragment.get('token') ?? ''
  const invitationPurpose = fragment.get('purpose') === 'manager'
    ? 'manager'
    : 'owner'
  const [password, setPassword] = useState('')
  const [passwordConfirmation, setPasswordConfirmation] = useState('')
  const [error, setError] = useState('')
  const [status, setStatus] = useState('')
  const [isSubmitting, setIsSubmitting] = useState(false)
  const [completed, setCompleted] = useState(false)

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!token) {
      setError('This link is missing its security token. Open the complete link from your email.')
      return
    }
    if (password.length < MIN_PASSWORD_LENGTH) {
      setError(`Use at least ${MIN_PASSWORD_LENGTH} characters for your password.`)
      return
    }
    if (password !== passwordConfirmation) {
      setError('The passwords do not match.')
      return
    }

    setError('')
    setStatus('')
    setIsSubmitting(true)
    try {
      const response = action === 'reset'
        ? await confirmPasswordReset(token, password, passwordConfirmation)
        : await redeemAccountInvitation(
            invitationPurpose,
            token,
            password,
            passwordConfirmation,
          )
      setStatus(response.detail)
      setPassword('')
      setPasswordConfirmation('')
      setCompleted(true)
      navigate(pathname, { replace: true })
    } catch (requestError) {
      if (requestError instanceof ApiError) {
        setError(
          requestError.fieldErrors.password
          ?? requestError.fieldErrors.password_confirmation
          ?? requestError.message,
        )
      }
      else throw requestError
    } finally {
      setIsSubmitting(false)
    }
  }

  const isSetup = action === 'setup'
  const title = isSetup ? 'Set up your account.' : 'Choose a new password.'

  return (
    <section className="account-page auth-page" aria-labelledby="account-heading">
      <div className="account-layout">
        <div className="account-form-panel">
          <span className="eyebrow">{isSetup ? 'Secure invitation' : 'Account recovery'}</span>
          <h1 id="account-heading">{title}</h1>
          <p className="account-intro">
            {isSetup
              ? invitationPurpose === 'manager'
                ? 'Create a password for your separate publication manager account.'
                : 'Create a password for the publication owner account.'
              : 'Choose a new password for your account. The reset link can only be used once.'}
          </p>
          {!completed && (
            <form className="account-form" noValidate onSubmit={handleSubmit}>
              <div className="account-field">
                <label htmlFor="action-password">New password</label>
                <input
                  autoComplete="new-password"
                  id="action-password"
                  minLength={MIN_PASSWORD_LENGTH}
                  onChange={(event) => {
                    setPassword(event.target.value)
                    setError('')
                  }}
                  required
                  type="password"
                  value={password}
                />
              </div>
              <div className="account-field">
                <label htmlFor="action-password-confirmation">Confirm password</label>
                <input
                  autoComplete="new-password"
                  id="action-password-confirmation"
                  onChange={(event) => {
                    setPasswordConfirmation(event.target.value)
                    setError('')
                  }}
                  required
                  type="password"
                  value={passwordConfirmation}
                />
              </div>
              <button
                className="button button-primary account-submit"
                disabled={isSubmitting}
                type="submit"
              >
                {isSubmitting ? 'Saving…' : isSetup ? 'Set password' : 'Update password'}
                <ArrowRight size={16} aria-hidden="true" />
              </button>
              {error && <p className="account-field-error" role="alert">{error}</p>}
              {status && <p className="account-notice" role="status">{status}</p>}
            </form>
          )}
          {completed && <p className="account-notice" role="status">{status}</p>}
          <p className="account-switch">
            <Link to="/login">Return to login</Link>
          </p>
        </div>
      </div>
    </section>
  )
}

export default AccountActionPage
