import { postLoginDestination } from '../features/auth/postLoginRedirect'
import { useEffect, useRef, useState } from 'react'
import type { FormEvent } from 'react'
import { useNavigate, useSearchParams } from 'react-router-dom'
import AuthLayout from '../components/auth/AuthLayout'
import { Button, FormField, Input } from '../components/ui/StudioForm'
import { ApiError } from '../features/auth/apiClient'
import { checkUsernameAvailability } from '../features/auth/authApi'
import { getSafeReturnPath } from '../features/auth/returnPath'
import { useAuth } from '../features/auth/useAuth'
import { usePageMeta } from '../hooks/usePageMeta'

const USERNAME_PATTERN = /^[A-Za-z][A-Za-z0-9_]{2,19}$/

function usernameProblem(raw: string): string {
  const value = raw.trim()
  if (!value) return ''
  if (value.length > 20) return 'Use 20 characters or fewer.'
  if (value.length < 3) return 'Use at least 3 characters.'
  if (!/^[A-Za-z]/.test(value)) return 'Start with a letter.'
  if (!/^[A-Za-z0-9_]+$/.test(value)) {
    return 'Use only letters, numbers, and underscores.'
  }
  return ''
}

type AvailabilityState =
  | { status: 'idle'; message: string }
  | { status: 'checking'; message: string }
  | { status: 'available'; message: string }
  | { status: 'unavailable'; message: string }
  | { status: 'error'; message: string }

function ChooseUsernamePage() {
  usePageMeta('Choose your username — The Journal', 'Pick the username readers will see.')
  const navigate = useNavigate()
  const [searchParams] = useSearchParams()
  const nextPath = getSafeReturnPath(searchParams.get('next'))
  const { user, chooseUsername } = useAuth()
  const [username, setUsername] = useState(() => user?.username ?? '')
  const [error, setError] = useState('')
  const [availability, setAvailability] = useState<AvailabilityState>({
    status: 'idle',
    message: '',
  })
  const [saving, setSaving] = useState(false)
  const [termsAccepted, setTermsAccepted] = useState(false)
  const needsTerms = Boolean(user?.needsUsernameConfirmation)
  const suggestionAppliedRef = useRef(Boolean(user?.username))

  // Apply the server suggestion at most once, on the first mount / first user load.
  useEffect(() => {
    if (suggestionAppliedRef.current) return
    if (user) {
      suggestionAppliedRef.current = true
      setUsername((current) => current || (user.username ?? ''))
    }
  }, [user])

  // Sanitize only for validation and submit; the input always keeps what was typed.
  const candidate = username.trim().replace(/^@+/, '')
  const problem = usernameProblem(candidate)

  useEffect(() => {
    if (!candidate || problem) {
      setAvailability({ status: 'idle', message: '' })
      return
    }
    let active = true
    setAvailability({ status: 'checking', message: 'Checking availability…' })
    const timeout = window.setTimeout(() => {
      checkUsernameAvailability(candidate)
        .then((result) => {
          if (!active) return
          setAvailability(
            result.available
              ? { status: 'available', message: 'That username is available.' }
              : {
                  status: 'unavailable',
                  message: result.detail || 'That username is taken. Try another one.',
                },
          )
        })
        .catch(() => {
          if (active) {
            setAvailability({
              status: 'error',
              message: 'We could not check that username right now. Please try again.',
            })
          }
        })
    }, 400)
    return () => {
      active = false
      window.clearTimeout(timeout)
    }
  }, [candidate, problem])

  const canSave =
    Boolean(candidate) &&
    !problem &&
    availability.status === 'available' &&
    (!needsTerms || termsAccepted)

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setError('')
    // Sanitize only on submit; typing is never blocked or rewritten.
    const cleaned = username.trim().replace(/^@+/, '')
    const cleanedProblem = usernameProblem(cleaned)
    if (!cleaned) {
      setError('Choose a username.')
      return
    }
    if (cleanedProblem) {
      setError(cleanedProblem)
      return
    }
    if (!USERNAME_PATTERN.test(cleaned)) {
      setError('Choose a username with 3 to 20 letters, numbers, or underscores, starting with a letter.')
      return
    }
    if (availability.status !== 'available') {
      setError('Wait for the availability check, then try again.')
      return
    }
    if (needsTerms && !termsAccepted) {
      setError('Please agree to the Terms of Service and Privacy Policy to continue.')
      return
    }
    if (!chooseUsername) {
      setError('Your username could not be saved. Please refresh and try again.')
      return
    }
    setSaving(true)
    try {
      if (needsTerms) await chooseUsername(cleaned, termsAccepted)
      else await chooseUsername(cleaned)
      navigate(postLoginDestination(user, nextPath), { replace: true })
    } catch (caught) {
      if (caught instanceof ApiError) {
        setError(caught.fieldErrors.username || caught.message)
      } else {
        setError('Your username could not be saved. Please try again.')
      }
    } finally {
      setSaving(false)
    }
  }

  return (
    <AuthLayout
      eyebrow="Your reader identity"
      footerLinks={[
        { label: 'About The Journal', to: '/about' },
        { label: 'Community guidelines', to: '/community-guidelines' },
      ]}
      intro="This is how other readers will see you."
      title="Choose your username"
      titleId="choose-username-heading"
    >
      <form className="auth-form auth-centered" noValidate onSubmit={(event) => void handleSubmit(event)}>
        {error && (
          <p className="auth-error" role="alert">
            {error}
          </p>
        )}
        <FormField label="Username">
          <div className="auth-username-input">
            <span aria-hidden="true" className="auth-username-prefix">
              @
            </span>
            <Input
              aria-describedby="choose-username-rules"
              aria-label="Username"
              autoCapitalize="none"
              autoComplete="username"
              id="choose-username"
              name="username"
              onChange={(event) => {
                setUsername(event.target.value)
                setError('')
              }}
              placeholder="yourname"
              spellCheck={false}
              type="text"
              value={username}
            />
          </div>
        </FormField>
        <p className="auth-rules" id="choose-username-rules">
          3 to 20 characters: letters, numbers, and underscores. Start with a letter.
        </p>
        {problem && (
          <p className="auth-availability is-unavailable" role="alert">
            {problem}
          </p>
        )}
        {!problem && availability.status !== 'idle' && (
          <p
            className={`auth-availability is-${availability.status}`}
            role={availability.status === 'unavailable' ? 'alert' : 'status'}
          >
            {availability.message}
          </p>
        )}
        {needsTerms && (
          <div className="auth-terms">
            <label className="auth-terms-label" htmlFor="choose-username-terms">
              <input
                checked={termsAccepted}
                id="choose-username-terms"
                name="terms_accepted"
                onChange={(event) => {
                  setTermsAccepted(event.target.checked)
                  setError('')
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
          </div>
        )}
        <Button disabled={!canSave || saving} loading={saving} type="submit" variant="primary">
          {saving ? 'Saving…' : 'Save and continue'}
        </Button>
      </form>
    </AuthLayout>
  )
}

export default ChooseUsernamePage