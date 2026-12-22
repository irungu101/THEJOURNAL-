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

interface ReaderAuthPageProps {
  mode: 'login' | 'register'
}

const USERNAME_PATTERN = /^[A-Za-z][A-Za-z0-9_]{2,19}$/
const SLOW_LOGIN_MS = 20_000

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
  const [slowNotice, setSlowNotice] = useState('')
  const slowTimerRef = useRef<number | null>(null)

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
    return () => {
      if (slowTimerRef.current) window.clearTimeout(slowTimerRef.current)
    }
  }, [])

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
    setSlowNotice('')
    setIsSubmitting(true)
    slowTimerRef.current = window.setTimeout(() => {
      setSlowNotice('This is taking longer than usual. The server may be waking up. Please try again.')
      setIsSubmitting(false)
    }, SLOW_LOGIN_MS)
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

  return (
    <AuthLayout
      eyebrow={isRegister ? 'Create your reader account' : 'Welcome back'}
      footerLinks={[
        { label: 'About The Journal', to: '/about' },
        { label: 'Membership', to: '/membership' },
        { label: 'Community guidelines', to: '/community-guidelines' },
      ]}
      intro={
        isRegister
          ? 'Email, password and a username. That is all you need.'
          : 'Use your email address and password to continue.'
      }
      title={isRegister ? 'Join the journal.' : 'Log in.'}
    >
      {returnTo && (
        <p className="auth-return-note">
          After signing in, you’ll return to the page that brought you here.
        </p>
      )}

      <form className="auth-form" noValidate onSubmit={handleSubmit}>
        {Object.keys(errors).length > 0 && (
          <p className="auth-error" role="alert">
            Please check the highlighted fields.
          </p>
        )}

        {isRegister && (
          <FormField
            error={errors.username}
            hint="3 to 20 letters, numbers, or underscores. This is the name other readers see."
            label="Username"
          >
            <Input
              aria-invalid={Boolean(errors.username)}
              aria-label="Username"
              autoComplete="username"
              id="account-username"
              name="username"
              onChange={(event) => {
                setUsername(event.target.value)
                clearFieldError('username')
              }}
              placeholder="yourname"
              type="text"
              value={username}
            />
          </FormField>
        )}
        {isRegister && usernameHint && !errors.username && (
          <p className="auth-availability is-available" role="status">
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
        {isRegister && !errors.password && (
          <p className="auth-rules">Use at least {MIN_PASSWORD_LENGTH} characters.</p>
        )}

        <Button
          disabled={isSubmitting || isLoading}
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

        {siteSettings.googleEnabled && (
          <>
            <div className="auth-divider">
              <span>or</span>
            </div>
            <Button
              disabled={isLoading || isGoogleSubmitting}
              loading={isGoogleSubmitting}
              onClick={async () => {
                setIsGoogleSubmitting(true)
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
              }}
              type="button"
              variant="secondary"
            >
              {isGoogleSubmitting ? 'Please wait…' : 'Continue with Google'}
            </Button>
          </>
        )}
      </form>

      <div className="auth-secondary-links">
        {!isRegister && (
          <Link to={getAuthPath('/forgot-password', returnTo)}>Forgot password?</Link>
        )}
        <span>
          {isRegister ? 'Already have an account?' : 'New to the journal?'}{' '}
          <Link to={getAuthPath(isRegister ? '/login' : '/register', returnTo)}>
            {isRegister ? 'Log in' : 'Create an account'}
          </Link>
        </span>
      </div>
    </AuthLayout>
  )
}

export default ReaderAuthPage
