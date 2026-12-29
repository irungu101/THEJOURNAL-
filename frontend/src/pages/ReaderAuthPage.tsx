import { postLoginDestination, rememberLoginIntent } from '../features/auth/postLoginRedirect'
import { ArrowRight, Eye, EyeOff } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import type { FormEvent } from 'react'
import { Link, useNavigate, useSearchParams } from 'react-router-dom'
import AuthLayout from '../components/auth/AuthLayout'
import { Button, FormField, Input } from '../components/ui/StudioForm'
import { ApiError } from '../features/auth/apiClient'
import { checkUsernameAvailability } from '../features/auth/authApi'
import { useAuth } from '../features/auth/useAuth'
import { getAuthPath, getSafeReturnPath } from '../features/auth/returnPath'
import { isValidEmail, MIN_PASSWORD_LENGTH } from '../features/auth/validation'
import { useSiteSettings } from '../features/site/SiteSettingsContext'
import { usePageMeta } from '../hooks/usePageMeta'
import TurnstileField from '../components/ui/TurnstileField'

interface ReaderAuthPageProps {
  mode: 'login' | 'register'
}

const USERNAME_PATTERN = /^[A-Za-z][A-Za-z0-9_]{2,19}$/
const SLOW_LOGIN_MS = 20_000

type AuthField = 'name' | 'username' | 'email' | 'password' | 'terms'

export const BANNED_ACCOUNT_MESSAGE =
  'This account has been suspended. Contact us if you think this is a mistake.'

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
  if (code === 'account_disabled' || code === 'banned') {
    return BANNED_ACCOUNT_MESSAGE
  }
  if (code === 'missing_code' || code === 'token_exchange_failed' || code === 'invalid_id_token') {
    return 'We could not sign you in with Google. Please try again.'
  }
  return 'Google sign-in could not be completed. Please try again.'
}

function passwordStrength(value: string): { score: number; label: string; percent: number } {
  let score = 0
  if (value.length >= MIN_PASSWORD_LENGTH) score += 1
  if (value.length >= 12) score += 1
  if (/[a-z]/.test(value) && /[A-Z]/.test(value)) score += 1
  if (/\d/.test(value)) score += 1
  if (/[^A-Za-z0-9]/.test(value)) score += 1
  const label = score <= 1 ? 'Weak' : score === 2 ? 'Fair' : score === 3 ? 'Good' : 'Strong'
  return { score, label, percent: Math.min(100, score * 20) }
}

function ReaderAuthPage({ mode }: ReaderAuthPageProps) {
  const isRegister = mode === 'register'
  usePageMeta(
    isRegister ? 'Create your account — The Journal' : 'Log in — The Journal',
    isRegister
      ? 'Join The Journal to read, comment and support independent writing.'
      : 'Log in to your Journal account.',
  )
  const [searchParams] = useSearchParams()
  const returnTo = getSafeReturnPath(searchParams.get('next'))
  const siteSettings = useSiteSettings()
  const navigate = useNavigate()
  const { isLoading, login, register, user } = useAuth()
  const [name, setName] = useState('')
  const [username, setUsername] = useState('')
  const [usernameHint, setUsernameHint] = useState('')
  const [usernameHintStatus, setUsernameHintStatus] = useState<'available' | 'unavailable' | ''>('')
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [passwordVisible, setPasswordVisible] = useState(false)
  const [termsAccepted, setTermsAccepted] = useState(false)
  const [errors, setErrors] = useState<Partial<Record<AuthField, string>>>({})
  const [status, setStatus] = useState(() => googleErrorMessage(searchParams.get('oauth_error')))
  const [isSubmitting, setIsSubmitting] = useState(false)
  const [isGoogleSubmitting, setIsGoogleSubmitting] = useState(false)
  const [slowNotice, setSlowNotice] = useState('')
  const [turnstileToken, setTurnstileToken] = useState('')
  const [loginFailures, setLoginFailures] = useState(0)
  const turnstileSiteKey = siteSettings.turnstileSiteKey ?? ''
  const slowTimerRef = useRef<number | null>(null)

  useEffect(() => {
    if (!isLoading && user) {
      if (user.needsUsernameConfirmation) {
        navigate('/choose-username', { replace: true })
        return
      }
      navigate(postLoginDestination(user, returnTo), { replace: true })
    }
  }, [isLoading, navigate, returnTo, user])

  useEffect(() => {
    return () => {
      if (slowTimerRef.current) window.clearTimeout(slowTimerRef.current)
    }
  }, [])

  useEffect(() => {
    if (!isRegister) return
    const value = username.trim()
    if (!USERNAME_PATTERN.test(value)) {
      setUsernameHint('')
      setUsernameHintStatus('')
      return
    }
    let active = true
    const timeout = window.setTimeout(() => {
      checkUsernameAvailability(value)
        .then((result) => {
          if (!active) return
          setUsernameHintStatus(result.available ? 'available' : 'unavailable')
          setUsernameHint(
            result.available
              ? 'That username is available.'
              : result.detail || 'That username is already taken. Try another one.',
          )
        })
        .catch(() => {
          if (active) {
            setUsernameHint('')
            setUsernameHintStatus('')
          }
        })
    }, 350)
    return () => {
      active = false
      window.clearTimeout(timeout)
    }
  }, [isRegister, username])

  const strength = passwordStrength(password)
  const registerValid =
    Boolean(name.trim()) &&
    USERNAME_PATTERN.test(username.trim()) &&
    isValidEmail(email.trim()) &&
    password.length >= MIN_PASSWORD_LENGTH &&
    termsAccepted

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
    if (isRegister && !name.trim()) {
      nextErrors.name = 'Enter your name.'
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
    if (isRegister && !termsAccepted) {
      nextErrors.terms = 'Please agree to the Terms of Service and Privacy Policy to create an account.'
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
    if (isRegister && !registerValid) {
      validateForm()
      return
    }
    if (!validateForm()) return
    setStatus('')
    setSlowNotice('')
    setIsSubmitting(true)
    slowTimerRef.current = window.setTimeout(() => {
      setSlowNotice('This is taking longer than usual. The server may be waking up. Please try again.')
      setIsSubmitting(false)
    }, SLOW_LOGIN_MS)
    try {
      if (isRegister) {
        await register({
          displayName: name.trim(),
          username: username.trim(),
          email: email.trim(),
          password,
          passwordConfirmation: password,
          termsAccepted,
          turnstileToken: turnstileToken || undefined,
        })
      } else {
        await login({
          email: email.trim(),
          password,
          rememberMe: false,
          turnstileToken: turnstileToken || undefined,
        })
      }
    } catch (error) {
      if (!isRegister) {
        setLoginFailures((count) => count + 1)
        setTurnstileToken('')
      }
      if (error instanceof ApiError) {
        const fieldNames: Partial<Record<string, AuthField>> = {
          display_name: 'name',
          username: 'username',
          email: 'email',
          password: 'password',
          password_confirmation: 'password',
          terms_accepted: 'terms',
        }
        const serverErrors: Partial<Record<AuthField, string>> = {}
        for (const [field, message] of Object.entries(error.fieldErrors)) {
          const formField = fieldNames[field]
          if (formField && !serverErrors[formField]) serverErrors[formField] = message
        }
        setErrors(serverErrors)
        setStatus(Object.keys(serverErrors).length ? '' : error.message)
      } else {
        setStatus('We could not reach the server. Please try again.')
      }
    } finally {
      if (slowTimerRef.current) {
        window.clearTimeout(slowTimerRef.current)
        slowTimerRef.current = null
      }
      setIsSubmitting(false)
    }
  }

  async function handleGoogleStart() {
    setIsGoogleSubmitting(true)
    if (returnTo) rememberLoginIntent(returnTo, 'google')
    try {
      const response = await fetch(
        `/api/v1/auth/google/start/?next=${encodeURIComponent(returnTo ?? '/account')}`,
        { credentials: 'include' },
      )
      const payload = (await response.json()) as {
        authorization_url?: string
        detail?: string
      }
      if (!response.ok || !payload.authorization_url) {
        throw new Error('Google sign-in is not available right now.')
      }
      window.location.assign(payload.authorization_url)
    } catch {
      setStatus('Google sign-in is not available right now. Please try again.')
      setIsGoogleSubmitting(false)
    }
  }

  const googleButton = (
    <Button
      disabled={isLoading || isGoogleSubmitting}
      loading={isGoogleSubmitting}
      onClick={handleGoogleStart}
      type="button"
      variant="secondary"
    >
      {isGoogleSubmitting ? 'Please wait…' : 'Continue with Google'}
    </Button>
  )

  return (
    <AuthLayout
      eyebrow={isRegister ? 'Create your reader account' : 'Welcome back'}
      footerLinks={[
        { label: 'About The Journal', to: '/about' },
        { label: 'Membership', to: '/membership' },
        { label: 'Community guidelines', to: '/community-guidelines' },
      ]}
      title={isRegister ? 'Join the journal.' : 'Log in.'}
    >
      <form className="auth-form" noValidate onSubmit={handleSubmit}>
        {isRegister && siteSettings.googleEnabled && (
          <>
            {googleButton}
            <div className="auth-divider">
              <span>or</span>
            </div>
          </>
        )}

        {Object.keys(errors).length > 0 && (
          <p className="auth-error" role="alert">
            Please check the highlighted fields.
          </p>
        )}

        {isRegister && (
          <FormField error={errors.name} label="Name">
            <Input
              aria-invalid={Boolean(errors.name)}
              aria-label="Name"
              autoComplete="name"
              id="account-name"
              name="name"
              onChange={(event) => {
                setName(event.target.value)
                clearFieldError('name')
              }}
              placeholder="Your name"
              type="text"
              value={name}
            />
          </FormField>
        )}

        {isRegister && (
          <FormField
            error={errors.username}
            hint="3 to 20 letters, numbers, or underscores. This is the name other readers see."
            label="Username"
          >
            <Input
              aria-describedby="account-username-rules"
              aria-invalid={Boolean(errors.username)}
              aria-label="Username"
              autoCapitalize="none"
              autoComplete="username"
              id="account-username"
              name="username"
              onChange={(event) => {
                setUsername(event.target.value)
                clearFieldError('username')
              }}
              placeholder="yourname"
              spellCheck={false}
              type="text"
              value={username}
            />
          </FormField>
        )}
        {isRegister && (
          <p className="auth-rules" id="account-username-rules">
            Start with a letter. Letters, numbers and underscores only.
          </p>
        )}
        {isRegister && usernameHint && !errors.username && (
          <p
            className={`auth-availability is-${usernameHintStatus || 'available'}`}
            role={usernameHintStatus === 'unavailable' ? 'alert' : 'status'}
          >
            {usernameHint}
          </p>
        )}

        <FormField error={errors.email} label="Email address">
          <Input
            aria-invalid={Boolean(errors.email)}
            aria-label="Email address"
            autoComplete="email"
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
        </FormField>

        <FormField error={errors.password} label="Password">
          <div className="auth-password-wrap">
            <Input
              aria-describedby={isRegister ? 'account-password-rules' : undefined}
              aria-invalid={Boolean(errors.password)}
              aria-label="Password"
              autoComplete={isRegister ? 'new-password' : 'current-password'}
              id="account-password"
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
              className="auth-password-toggle"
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
        </FormField>
        {isRegister && (
          <div className="auth-password-help" id="account-password-rules">
            {password && (
              <div className="auth-strength" aria-live="polite">
                <div className="auth-strength-head">
                  <span>Password strength</span>
                  <strong>{strength.label}</strong>
                </div>
                <div
                  aria-label="Password strength"
                  aria-valuemax={4}
                  aria-valuemin={0}
                  aria-valuenow={strength.score}
                  className="auth-strength-meter"
                  role="progressbar"
                >
                  <span
                    className={`auth-strength-fill is-${strength.label.toLowerCase()}`}
                    style={{ width: `${strength.percent}%` }}
                  />
                </div>
              </div>
            )}
            <ul className="auth-rules-list">
              <li>At least {MIN_PASSWORD_LENGTH} characters</li>
              <li>Mix letters and numbers</li>
              <li>Add a symbol to make it stronger</li>
            </ul>
          </div>
        )}

        {isRegister && (
          <div className="auth-terms">
            <label className="auth-terms-label" htmlFor="account-terms">
              <input
                aria-describedby={errors.terms ? 'account-terms-error' : undefined}
                aria-invalid={Boolean(errors.terms)}
                checked={termsAccepted}
                id="account-terms"
                name="terms_accepted"
                onChange={(event) => {
                  setTermsAccepted(event.target.checked)
                  clearFieldError('terms')
                }}
                type="checkbox"
              />
              <span>
                I agree to the{' '}
                <a href="/terms-of-service" rel="noopener noreferrer" target="_blank">
                  Terms of Service
                </a>{' '}
                and{' '}
                <a href="/privacy-policy" rel="noopener noreferrer" target="_blank">
                  Privacy Policy
                </a>
              </span>
            </label>
            {errors.terms && (
              <p className="auth-field-error" id="account-terms-error" role="alert">
                {errors.terms}
              </p>
            )}
          </div>
        )}

        {turnstileSiteKey && (isRegister || loginFailures >= 3) && (
          <TurnstileField onToken={setTurnstileToken} siteKey={turnstileSiteKey} />
        )}
        <Button
          disabled={isSubmitting || isLoading || (isRegister && !registerValid)}
          loading={isSubmitting || isLoading}
          type="submit"
          variant="primary"
        >
          {isLoading
            ? 'Checking your session…'
            : isSubmitting
              ? 'Please wait…'
              : isRegister
                ? 'Create account'
                : 'Log in'}
          {!isLoading && !isSubmitting && <ArrowRight size={16} aria-hidden="true" />}
        </Button>

        {slowNotice && (
          <p className="auth-notice" role="status">
            {slowNotice}
          </p>
        )}
        {status && (
          <p className="auth-error" role="alert">
            {status}
          </p>
        )}

        {!isRegister && siteSettings.googleEnabled && (
          <>
            <div className="auth-divider">
              <span>or</span>
            </div>
            {googleButton}
          </>
        )}
      </form>

      <div className="auth-secondary-links">
        {!isRegister && (
          <Link
            onClick={() => returnTo && rememberLoginIntent(returnTo, 'auth')}
            to={getAuthPath('/forgot-password', returnTo)}
          >
            Forgot password?
          </Link>
        )}
        <span>
          {isRegister ? 'Already have an account?' : 'New to the journal?'}{' '}
          <Link
            onClick={() => returnTo && rememberLoginIntent(returnTo, 'auth')}
            to={getAuthPath(isRegister ? '/login' : '/register', returnTo)}
          >
            {isRegister ? 'Log in' : 'Create an account'}
          </Link>
        </span>
      </div>
    </AuthLayout>
  )
}

export default ReaderAuthPage