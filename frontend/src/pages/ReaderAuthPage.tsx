import { ArrowRight, Eye, EyeOff } from 'lucide-react'
import { useEffect, useState } from 'react'
import type { FormEvent } from 'react'
import { Link, useNavigate, useSearchParams } from 'react-router-dom'
import EditorialPhoto from '../components/common/EditorialPhoto'
import { ApiError } from '../features/auth/apiClient'
import { checkUsernameAvailability } from '../features/auth/authApi'
import { useAuth } from '../features/auth/useAuth'
import { getAuthPath, getSafeReturnPath } from '../features/auth/returnPath'
import { isValidEmail, MIN_PASSWORD_LENGTH } from '../features/auth/validation'
import { editorialPhotos } from '../features/articles/photos'

interface ReaderAuthPageProps {
  mode: 'login' | 'register'
}

const USERNAME_PATTERN = /^[A-Za-z][A-Za-z0-9_]{2,19}$/

type AuthField =
  | 'displayName'
  | 'username'
  | 'email'
  | 'password'
  | 'confirmPassword'
  | 'terms'

function ReaderAuthPage({ mode }: ReaderAuthPageProps) {
  const isRegister = mode === 'register'
  const [searchParams] = useSearchParams()
  const returnTo = getSafeReturnPath(searchParams.get('next'))
  const navigate = useNavigate()
  const { isLoading, login, register, user } = useAuth()
  const [displayName, setDisplayName] = useState('')
  const [username, setUsername] = useState('')
  const [usernameHint, setUsernameHint] = useState('')
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [confirmPassword, setConfirmPassword] = useState('')
  const [termsAccepted, setTermsAccepted] = useState(false)
  const [rememberMe, setRememberMe] = useState(false)
  const [passwordVisible, setPasswordVisible] = useState(false)
  const [confirmationVisible, setConfirmationVisible] = useState(false)
  const [errors, setErrors] = useState<Partial<Record<AuthField, string>>>({})
  const [status, setStatus] = useState('')
  const [isSubmitting, setIsSubmitting] = useState(false)
  const [isGoogleSubmitting, setIsGoogleSubmitting] = useState(false)

  useEffect(() => {
    if (!isLoading && user) {
      if (user.needsUsernameConfirmation) {
        navigate('/choose-username', { replace: true })
        return
      }
      navigate(
        returnTo ?? (user.isPublicationManager ? '/studio' : '/account'),
        { replace: true },
      )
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

    if (isRegister && !displayName.trim()) {
      nextErrors.displayName = 'Enter a display name.'
    }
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
    if (isRegister && !confirmPassword) {
      nextErrors.confirmPassword = 'Confirm your password.'
    } else if (isRegister && confirmPassword !== password) {
      nextErrors.confirmPassword = 'The passwords do not match.'
    }
    if (isRegister && !termsAccepted) {
      nextErrors.terms = 'Agree to the Terms of Service and Privacy Policy to continue.'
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
          displayName: displayName.trim(),
          username: username.trim(),
          email: email.trim(),
          password,
          passwordConfirmation: confirmPassword,
          termsAccepted,
        })
      } else {
        await login({ email: email.trim(), password, rememberMe })
      }
    } catch (error) {
      if (error instanceof ApiError) {
        const fieldNames: Partial<Record<string, AuthField>> = {
          display_name: 'displayName',
          username: 'username',
          email: 'email',
          password: 'password',
          password_confirmation: 'confirmPassword',
        }
        const serverErrors: Partial<Record<AuthField, string>> = {}
        for (const [field, message] of Object.entries(error.fieldErrors)) {
          const formField = fieldNames[field]
          if (formField) serverErrors[formField] = message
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
      <div className="account-layout">
        <div className="account-form-panel">
          <span className="eyebrow">
            {isRegister ? 'A reader account' : 'The readers’ desk'}
          </span>
          <h1 id="account-heading">
            {isRegister
              ? 'Join the conversation.'
              : 'Welcome back to the page.'}
          </h1>
          <p className="account-intro">
            {isRegister
              ? 'Create a reader profile for the conversations and essays ahead.'
              : 'Sign in to return to your reading and join the conversation.'}
          </p>
          {returnTo && (
            <p className="account-return-note">
              After signing in, you’ll return to the page that brought you here.
            </p>
          )}

          <form
            className="account-form"
            noValidate
            onSubmit={handleSubmit}
          >
            {Object.keys(errors).length > 0 && (
              <p className="account-validation-summary" role="alert">
                Please review the highlighted fields.
              </p>
            )}

            {isRegister && (
              <div className="account-field">
                <label htmlFor="account-name">Display name</label>
                <input
                  autoComplete="name"
                  aria-describedby={errors.displayName ? 'account-name-error' : undefined}
                  aria-invalid={Boolean(errors.displayName)}
                  id="account-name"
                  name="displayName"
                  onChange={(event) => {
                    setDisplayName(event.target.value)
                    clearFieldError('displayName')
                  }}
                  required
                  type="text"
                  value={displayName}
                />
                {errors.displayName && (
                  <span className="account-field-error" id="account-name-error">
                    {errors.displayName}
                  </span>
                )}
              </div>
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
                  required
                  type="text"
                  value={username}
                />
                <span className="account-field-hint">
                  3 to 20 letters, numbers, or underscores, starting with a letter.
                </span>
                {usernameHint && !errors.username && (
                  <span className="account-field-hint">{usernameHint}</span>
                )}
                {errors.username && (
                  <span className="account-field-error" id="account-username-error">
                    {errors.username}
                  </span>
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
                <span className="account-field-error" id="account-email-error">
                  {errors.email}
                </span>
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
                  {passwordVisible ? (
                    <EyeOff size={18} aria-hidden="true" />
                  ) : (
                    <Eye size={18} aria-hidden="true" />
                  )}
                </button>
              </div>
              {errors.password && (
                <span className="account-field-error" id="account-password-error">
                  {errors.password}
                </span>
              )}
              {isRegister && !errors.password && (
                <span className="account-field-hint">
                  Use at least {MIN_PASSWORD_LENGTH} characters.
                </span>
              )}
            </div>

            {isRegister && (
              <>
                <div className="account-field">
                  <label htmlFor="account-confirm-password">
                    Confirm password
                  </label>
                  <div className="account-password-input">
                    <input
                      autoComplete="new-password"
                      aria-describedby={
                        errors.confirmPassword
                          ? 'account-confirm-password-error'
                          : undefined
                      }
                      aria-invalid={Boolean(errors.confirmPassword)}
                      id="account-confirm-password"
                      name="confirmPassword"
                      onChange={(event) => {
                        setConfirmPassword(event.target.value)
                        clearFieldError('confirmPassword')
                      }}
                      required
                      type={confirmationVisible ? 'text' : 'password'}
                      value={confirmPassword}
                    />
                    <button
                      aria-label={
                        confirmationVisible
                          ? 'Hide confirmation password'
                          : 'Show confirmation password'
                      }
                      aria-pressed={confirmationVisible}
                      className="password-visibility-toggle"
                      onClick={() =>
                        setConfirmationVisible((visible) => !visible)
                      }
                      type="button"
                    >
                      {confirmationVisible ? (
                        <EyeOff size={18} aria-hidden="true" />
                      ) : (
                        <Eye size={18} aria-hidden="true" />
                      )}
                    </button>
                  </div>
                  {errors.confirmPassword && (
                    <span
                      className="account-field-error"
                      id="account-confirm-password-error"
                    >
                      {errors.confirmPassword}
                    </span>
                  )}
                </div>

                <div className="account-consent-field">
                  <div className="account-checkbox">
                    <input
                      aria-describedby={errors.terms ? 'account-terms-error' : undefined}
                      aria-invalid={Boolean(errors.terms)}
                      aria-label="I agree to the Terms of Service and Privacy Policy"
                      checked={termsAccepted}
                      id="account-terms"
                      onChange={(event) => {
                        setTermsAccepted(event.target.checked)
                        clearFieldError('terms')
                      }}
                      required
                      type="checkbox"
                    />
                    <span>
                      <label htmlFor="account-terms">I agree to the </label>
                      <Link to="/terms-of-service">Terms of Service</Link> and{' '}
                      <Link to="/privacy-policy">Privacy Policy</Link>.
                    </span>
                  </div>
                  {errors.terms && (
                    <span className="account-field-error" id="account-terms-error">
                      {errors.terms}
                    </span>
                  )}
                </div>
              </>
            )}

            {!isRegister && (
              <div className="account-login-options">
                <label className="account-checkbox" htmlFor="account-remember">
                  <input
                    checked={rememberMe}
                    id="account-remember"
                    onChange={(event) => setRememberMe(event.target.checked)}
                    type="checkbox"
                  />
                  <span>Remember me on this device</span>
                </label>
                <Link
                  to={getAuthPath('/forgot-password', returnTo)}
                >
                  Forgot password?
                </Link>
              </div>
            )}

            <p className="account-preview-note">
              {isRegister
                ? 'Your account details are sent to the reader service. Passwords are securely hashed and are not stored in browser storage.'
                : 'Sign in uses a secure server session. Your password is not stored in browser storage.'}
            </p>
            <button
              className="button button-primary account-submit"
              disabled={isSubmitting || isLoading}
              type="submit"
            >
              {isLoading
                ? 'Checking session…'
                : isSubmitting
                ? 'Please wait…'
                : isRegister
                  ? 'Create account'
                  : 'Log in'}
              <ArrowRight size={16} aria-hidden="true" />
            </button>
            {status && (
              <p className="account-notice" role="status">
                {status}
              </p>
            )}

            <button
              className="button button-secondary account-submit"
              disabled={isLoading || isGoogleSubmitting}
              onClick={async () => {
                setIsGoogleSubmitting(true)
                try {
                  const response = await fetch(
                    `/api/v1/auth/google/start/?next=${encodeURIComponent(
                      returnTo ?? '/account',
                    )}`,
                    { credentials: 'include' },
                  )
                  const payload = (await response.json()) as {
                    authorization_url?: string
                    detail?: string
                  }
                  if (!response.ok || !payload.authorization_url) {
                    throw new Error(
                      payload.detail ?? 'Google sign-in is not available.',
                    )
                  }
                  window.location.assign(payload.authorization_url)
                } catch (error) {
                  setStatus(
                    error instanceof Error
                      ? error.message
                      : 'Google sign-in is not available.',
                  )
                  setIsGoogleSubmitting(false)
                }
              }}
              type="button"
            >
              {isGoogleSubmitting ? 'Please wait…' : 'Continue with Google'}
            </button>
          </form>

          <p className="account-switch">
            {isRegister ? 'Already have a reader account?' : 'New to the journal?'}{' '}
            <Link
              to={getAuthPath(isRegister ? '/login' : '/register', returnTo)}
            >
              {isRegister ? 'Log in' : 'Create an account'}
            </Link>
          </p>

        </div>

        <aside
          className="account-visual"
          aria-label="A reading note from The Journal"
        >
          <EditorialPhoto
            caption="An urban portrait"
            className="account-photo"
            loading="eager"
            photo={editorialPhotos.hero}
            sizes="(min-width: 1200px) 560px, (min-width: 801px) 50vw, 100vw"
          />
          <div className="account-visual-copy">
            <span className="account-visual-kicker">The readers’ desk</span>
            <p className="account-visual-statement">
              For stories that stay with you.
            </p>
          </div>
        </aside>
      </div>
    </section>
  )
}

export default ReaderAuthPage
