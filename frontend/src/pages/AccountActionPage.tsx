import { ArrowRight } from 'lucide-react'
import { useState } from 'react'
import type { FormEvent } from 'react'
import { Link, useLocation, useNavigate } from 'react-router-dom'
import AuthLayout from '../components/auth/AuthLayout'
import { Button, FormField, Input } from '../components/ui/StudioForm'
import { ApiError } from '../features/auth/apiClient'
import {
  confirmPasswordReset,
  redeemAccountInvitation,
} from '../features/auth/authApi'
import { MIN_PASSWORD_LENGTH } from '../features/auth/validation'
import { usePageMeta } from '../hooks/usePageMeta'

interface AccountActionPageProps {
  action: 'setup' | 'reset'
}

function AccountActionPage({ action }: AccountActionPageProps) {
  usePageMeta(
    action === 'reset' ? 'Choose a new password — The Journal' : 'Set up your account — The Journal',
    'Complete your Journal account action.',
  )
  const { hash, pathname } = useLocation()
  const navigate = useNavigate()
  const fragment = new URLSearchParams(hash.replace(/^#/, ''))
  const token = fragment.get('token') ?? ''
  const invitationPurpose = fragment.get('purpose') === 'manager' ? 'manager' : 'owner'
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
      const response =
        action === 'reset'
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
          requestError.fieldErrors.password ??
            requestError.fieldErrors.password_confirmation ??
            requestError.message,
        )
      } else {
        setError('We could not save your password right now. Please try again.')
      }
    } finally {
      setIsSubmitting(false)
    }
  }

  const isSetup = action === 'setup'
  const title = isSetup ? 'Set up your account.' : 'Choose a new password.'

  return (
    <AuthLayout
      eyebrow={isSetup ? 'Secure invitation' : 'Account recovery'}
      footerLinks={[
        { label: 'About The Journal', to: '/about' },
        { label: 'Privacy policy', to: '/privacy-policy' },
      ]}
      intro={
        isSetup
          ? invitationPurpose === 'manager'
            ? 'Create a password for your separate publication manager account.'
            : 'Create a password for the publication owner account.'
          : 'Choose a new password for your account. The reset link can only be used once.'
      }
      title={title}
      titleId="account-heading"
    >
      {!completed && (
        <form className="auth-form" noValidate onSubmit={(event) => void handleSubmit(event)}>
          <FormField label="New password">
            <Input
              aria-label="New password"
              autoComplete="new-password"
              id="action-password"
              onChange={(event) => {
                setPassword(event.target.value)
                setError('')
              }}
              required
              type="password"
              value={password}
            />
          </FormField>
          <FormField label="Confirm password">
            <Input
              aria-label="Confirm password"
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
          </FormField>
          <p className="auth-rules">Use at least {MIN_PASSWORD_LENGTH} characters.</p>
          <Button loading={isSubmitting} type="submit" variant="primary">
            {isSubmitting ? 'Saving…' : isSetup ? 'Set password' : 'Update password'}
            {!isSubmitting && <ArrowRight size={16} aria-hidden="true" />}
          </Button>
          {error && (
            <p className="auth-error" role="alert">
              {error}
            </p>
          )}
          {status && (
            <p className="auth-notice" role="status">
              {status}
            </p>
          )}
        </form>
      )}
      {completed && (
        <p className="auth-notice" role="status">
          {status}
        </p>
      )}
      <div className="auth-secondary-links">
        <Link to="/login">Return to login</Link>
      </div>
    </AuthLayout>
  )
}

export default AccountActionPage
