import { ArrowRight, Eye, EyeOff } from 'lucide-react'
import { useEffect, useState } from 'react'
import type { FormEvent } from 'react'
import { Link, useNavigate, useSearchParams } from 'react-router-dom'
import { ApiError } from '../features/auth/apiClient'
import { checkUsernameAvailability } from '../features/auth/authApi'
import { useAuth } from '../features/auth/useAuth'
import { getAuthPath, getSafeReturnPath } from '../features/auth/returnPath'
import { isValidEmail, MIN_PASSWORD_LENGTH } from '../features/auth/validation'
import { useSiteSettings } from '../features/site/SiteSettingsContext'

interface ReaderAuthPageProps {
  mode: 'login' | 'register'
}

const USERNAME_PATTERN = /^[A-Za-z][A-Za-z0-9_]{2,19}$/

type AuthField = 'username' | 'email' | 'password'

function googleErrorMessage(code: string | null): string {
  if (!code) return ''
  if (code === 'access_denied' || code === 'cancelled') {
    return 'Google sign-in was cancelled. You can try again or use your email.'
  }
  if (code === 'invalid_state' || code === 'state_expired') {
    return 'Your Google sign-in expired. Please try again.'
  }
  if (code === 'email_unverified') {
    return 'Your Google email is not verified. Verify it with Google or sign up with email.'
  }
  if (code === 'account_disabled') {
    return 'This account is not active. Please contact support.'
  }
  if (code === 'missing_code' || code === 'token_exchange_failed' || code === 'invalid_id_token') {
    return 'We could not sign you in with Google. Please try again.'
  }
  return 'Google sign-in could not be completed. Please try again.'
}

function ReaderAuthPage({ mode }: ReaderAuthPageProps) {
  const isRegister = mode === 'register'
  const [searchParams] = useSearchParams()
  const returnTo = getSafeReturnPath(searchParams.get('next'))
  const siteSettings = useSiteSettings()
  const navigate = useNavigate()
  const { isLoading, login, register, user } = useAuth()
  const [username, setUsername] = useState('')
  const [usernameHint, setUsernameHint] = useState('')
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [passwordVisible, setPasswordVisible] = useState(false)
  const [errors, setErrors] = useState<Partial<Record<AuthField, string>>>({})
  const [status, setStatus] = useState(() => googleErrorMessage(searchParams.get('oauth_error')))
  const [isSubmitting, setIsSubmitting] = useState(false)
  const [isGoogleSubmitting, setIsGoogleSubmitting] = useState(false)

  useEffect(() => {
    if (!isLoading && user) {
      if (user.needsUsernameConfirmation) {
        navigate('/choose-username', { replace: true })
        return
      }
      navigate(returnTo ?? (user.isPublicationManager ? '/studio' : '/account'), { replace: true })
    }
  }, [isLoading, navigate, returnTo, user])

  useEffect(() => {
    if (!isRegister) return
    const value = username.trim()
    if (!USERNAME_PATTERN.test(value)) {
      setUsernameHint('')
      return
    }
    let active = true
    const timeout = window.setTimeout(() => {
      checkUsernameAvailability(value)
        .then((result) => {
          if (active) setUsernameHint(result.available ? 'That username is available.' : result.detail)
        })
        .catch(() => {
          if (active) setUsernameHint('')
        })
    }, 350)
    return () => {
      active = false
      window.clearTimeout(timeout)
    }
  }, [isRegister, username])

  function clearFieldError(field: AuthField) {
    setErrors((previous) => {
      const next = { ...previous }
      delete next[field]
      return next
    })
    setStatus('')
  }

  function validateForm(): boolean {
    const nextErrors: Partial<Record<AuthField, string>> = {}
    if (isRegister && !username.trim()) {
      nextErrors.username = 'Choose a username.'
    } else if (isRegister && !USERNAME_PATTERN.test(username.trim())) {
      nextErrors.username =
        'Choose a username with 3 to 20 letters, numbers, or underscores, starting with a letter.'
    }
    if (!email.trim()) {
      nextErrors.email = 'Enter your email address.'
    } else if (!isValidEmail(email.trim())) {
      nextErrors.email = 'Enter a valid email address.'
    }
    if (!password) {
      nextErrors.password = 'Enter a password.'
    } else if (isRegister && password.length < MIN_PASSWORD_LENGTH) {
      nextErrors.password = `Use at least ${MIN_PASSWORD_LENGTH} characters.`
    }
    setErrors(nextErrors)
    if (Object.keys(nextErrors).length > 0) {
      setStatus('')
      return false
    }
    return true
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!validateForm()) return
    setStatus('')
    setIsSubmitting(true)
    try {
      if (isRegister) {
        await register({
          displayName: username.trim(),
          username: username.trim(),
          email: email.trim(),
          password,
          passwordConfirmation: password,
          termsAccepted: false,
        })
      } else {
        await login({ email: email.trim(), password, rememberMe: false })
      }
    } catch (error) {
      if (error instanceof ApiError) {
        const fieldNames: Partial<Record<string, AuthField>> = {
          username: 'username',
          email: 'email',
          password: 'password',
          password_confirmation: 'password',
        }
        const serverErrors: Partial<Record<AuthField, string>> = {}
        for (const [field, message] of Object.entries(error.fieldErrors)) {
          const formField = fieldNames[field]
          if (formField && !serverErrors[formField]) serverErrors[formField] = message
        }
        setErrors(serverErrors)
        setStatus(Object.keys(serverErrors).length ? '' : error.message)
      } else {
        throw error
      }
    } finally {
      setIsSubmitting(false)
    }
  }

  return (
    <section className="account-page auth-page" aria-labelledby="account-heading">
      <div className="account-layout auth-layout-short">
        <div className="account-form-panel">
          <span className="eyebrow">{isRegister ? 'Create your reader account' : 'Welcome back'}</span>
          <h1 id="account-heading">{isRegister ? 'Join the journal.' : 'Log in.'}</h1>
          <p className="account-intro">
            {isRegister
              ? 'Email, password and a username. That is all you need.'
              : 'Use your email address and password to continue.'}
          </p>
          {returnTo && (
            <p className="account-return-note">
              After signing in, you’ll return to the page that brought you here.
            </p>
          )}

          <form className="account-form" noValidate onSubmit={handleSubmit}>
            {Object.keys(errors).length > 0 && (
              <p className="account-validation-summary" role="alert">
                Please check the highlighted fields.
              </p>
            )}

            {isRegister && (
              <div className="account-field">
                <label htmlFor="account-username">Username</label>
                <input
                  autoComplete="username"
                  aria-describedby={errors.username ? 'account-username-error' : undefined}
                  aria-invalid={Boolean(errors.username)}
                  id="account-username"
                  name="username"
                  onChange={(event) => {
                    setUsername(event.target.value)
                    clearFieldError('username')
                  }}
                  placeholder="yourname"
                  required
                  type="text"
                  value={username}
                />
                <span className="account-field-hint">
                  3 to 20 letters, numbers, or underscores. This is the name other readers see.
                </span>
                {usernameHint && !errors.username && (
                  <span className="account-field-hint">{usernameHint}</span>
                )}
                {errors.username && (
                  <span className="account-field-error" id="account-username-error">{errors.username}</span>
                )}
              </div>
            )}

            <div className="account-field">
              <label htmlFor="account-email">Email address</label>
              <input
                autoComplete="email"
                aria-describedby={errors.email ? 'account-email-error' : undefined}
                aria-invalid={Boolean(errors.email)}
                id="account-email"
                name="email"
                onChange={(event) => {
                  setEmail(event.target.value)
                  clearFieldError('email')
                }}
                required
                type="email"
                value={email}
              />
              {errors.email && (
                <span className="account-field-error" id="account-email-error">{errors.email}</span>
              )}
            </div>

            <div className="account-field">
              <label htmlFor="account-password">Password</label>
              <div className="account-password-input">
                <input
                  autoComplete={isRegister ? 'new-password' : 'current-password'}
                  aria-describedby={errors.password ? 'account-password-error' : undefined}
                  aria-invalid={Boolean(errors.password)}
                  id="account-password"
                  minLength={isRegister ? MIN_PASSWORD_LENGTH : undefined}
                  name="password"
                  onChange={(event) => {
                    setPassword(event.target.value)
                    clearFieldError('password')
                  }}
                  required
                  type={passwordVisible ? 'text' : 'password'}
                  value={password}
                />
                <button
                  aria-label={passwordVisible ? 'Hide password' : 'Show password'}
                  aria-pressed={passwordVisible}
                  className="password-visibility-toggle"
                  onClick={() => setPasswordVisible((visible) => !visible)}
                  type="button"
                >
                  {passwordVisible ? <EyeOff size={18} aria-hidden="true" /> : <Eye size={18} aria-hidden="true" />}
                </button>
              </div>
              {errors.password && (
                <span className="account-field-error" id="account-password-error">{errors.password}</span>
              )}
              {isRegister && !errors.password && (
                <span className="account-field-hint">Use at least {MIN_PASSWORD_LENGTH} characters.</span>
              )}
            </div>

            {!isRegister && (
              <p className="account-forgot-link">
                <Link to={getAuthPath('/forgot-password', returnTo)}>Forgot password?</Link>
              </p>
            )}

            <button
              className="button button-primary account-submit"
              disabled={isSubmitting || isLoading}
              type="submit"
            >
              {isLoading
                ? 'Checking your session…'
                : isSubmitting
                  ? 'Please wait…'
                  : isRegister
                    ? 'Create account'
                    : 'Log in'}
              <ArrowRight size={16} aria-hidden="true" />
            </button>
            {status && <p className="account-notice" role="alert">{status}</p>}

            {siteSettings.googleEnabled && (
              <>
                <div className="account-divider"><span>or</span></div>

                <button
                  className="button button-secondary account-submit"
                  disabled={isLoading || isGoogleSubmitting}
                  onClick={async () => {
                    setIsGoogleSubmitting(true)
                    try {
                      const response = await fetch(
                        `/api/v1/auth/google/start/?next=${encodeURIComponent(returnTo ?? '/account')}`,
                        { credentials: 'include' },
                      )
                      const payload = (await response.json()) as { authorization_url?: string; detail?: string }
                      if (!response.ok || !payload.authorization_url) {
                        throw new Error('Google sign-in is not available right now.')
                      }
                      window.location.assign(payload.authorization_url)
                    } catch {
                      setStatus('Google sign-in is not available right now. Please try again.')
                      setIsGoogleSubmitting(false)
                    }
                  }}
                  type="button"
                >
                  {isGoogleSubmitting ? 'Please wait…' : 'Continue with Google'}
                </button>
              </>
            )}
          </form>

          <p className="account-switch">
            {isRegister ? 'Already have an account?' : 'New to the journal?'}{' '}
            <Link to={getAuthPath(isRegister ? '/login' : '/register', returnTo)}>
              {isRegister ? 'Log in' : 'Create an account'}
            </Link>
          </p>
        </div>
      </div>
    </section>
  )
}

export default ReaderAuthPage
