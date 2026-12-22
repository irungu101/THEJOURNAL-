import { useEffect, useState } from 'react'
import type { FormEvent } from 'react'
import { useNavigate, useSearchParams } from 'react-router-dom'
import { ApiError } from '../features/auth/apiClient'
import { checkUsernameAvailability } from '../features/auth/authApi'
import { getSafeReturnPath } from '../features/auth/returnPath'
import { useAuth } from '../features/auth/useAuth'

const USERNAME_PATTERN = /^[A-Za-z][A-Za-z0-9_]{2,19}$/

function ChooseUsernamePage() {
  const navigate = useNavigate()
  const [searchParams] = useSearchParams()
  const nextPath = getSafeReturnPath(searchParams.get('next'))
  const { user, chooseUsername } = useAuth()
  const [username, setUsername] = useState(user?.username ?? '')
  const [error, setError] = useState('')
  const [hint, setHint] = useState('')
  const [saving, setSaving] = useState(false)

  useEffect(() => {
    if (user && !username) setUsername(user.username ?? '')
  }, [user, username])

  useEffect(() => {
    const value = username.trim()
    if (!value || !USERNAME_PATTERN.test(value)) {
      setHint('')
      return
    }
    let active = true
    const timeout = window.setTimeout(() => {
      checkUsernameAvailability(value)
        .then((result) => {
          if (active) setHint(result.available ? 'That username is available.' : result.detail)
        })
        .catch(() => {
          if (active) setHint('')
        })
    }, 350)
    return () => {
      active = false
      window.clearTimeout(timeout)
    }
  }, [username])

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setError('')
    const value = username.trim()
    if (!USERNAME_PATTERN.test(value)) {
      setError('Choose a username with 3 to 20 letters, numbers, or underscores, starting with a letter.')
      return
    }
    if (!chooseUsername) {
      setError('Your username could not be saved. Please refresh and try again.')
      return
    }
    setSaving(true)
    try {
      await chooseUsername(value)
      navigate(nextPath ?? '/account', { replace: true })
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
    <section className="account-page auth-page" aria-labelledby="choose-username-heading">
      <div className="account-layout">
        <div className="account-form-panel">
          <span className="eyebrow">Your reader identity</span>
          <h1 id="choose-username-heading">Choose your username</h1>
          <p className="account-intro">
            Your username is how you appear in the community. You can keep the
            suggestion below or choose your own.
          </p>
          <form className="account-form" noValidate onSubmit={handleSubmit}>
            {error && (
              <p className="account-validation-summary" role="alert">
                {error}
              </p>
            )}
            <div className="account-field">
              <label htmlFor="choose-username">Username</label>
              <input
                autoComplete="username"
                id="choose-username"
                name="username"
                onChange={(event) => {
                  setUsername(event.target.value)
                  setError('')
                }}
                required
                type="text"
                value={username}
              />
              <span className="account-field-hint">
                3 to 20 letters, numbers, or underscores, starting with a letter.
              </span>
              {hint && <span className="account-field-hint">{hint}</span>}
            </div>
            <button
              className="button button-primary"
              disabled={saving || !username.trim()}
              type="submit"
            >
              {saving ? 'Saving…' : 'Save username'}
            </button>
          </form>
        </div>
      </div>
    </section>
  )
}

export default ChooseUsernamePage
