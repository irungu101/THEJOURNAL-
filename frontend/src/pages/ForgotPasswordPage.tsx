import { ArrowRight, ArrowLeft } from 'lucide-react'
import { useState } from 'react'
import type { FormEvent } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import EditorialPhoto from '../components/common/EditorialPhoto'
import { ApiError } from '../features/auth/apiClient'
import { requestPasswordReset } from '../features/auth/authApi'
import { getAuthPath, getSafeReturnPath } from '../features/auth/returnPath'
import { isValidEmail } from '../features/auth/validation'
import { editorialPhotos } from '../features/articles/photos'

function ForgotPasswordPage() {
  const [searchParams] = useSearchParams()
  const returnTo = getSafeReturnPath(searchParams.get('next'))
  const [email, setEmail] = useState('')
  const [error, setError] = useState('')
  const [status, setStatus] = useState('')
  const [isSubmitting, setIsSubmitting] = useState(false)

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!email.trim()) {
      setError('Enter your email address.')
      setStatus('')
      return
    }
    if (!isValidEmail(email.trim())) {
      setError('Enter a valid email address.')
      setStatus('')
      return
    }

    setError('')
    setStatus('')
    setIsSubmitting(true)
    try {
      const response = await requestPasswordReset(email.trim())
      setStatus(response.detail)
    } catch (requestError) {
      if (requestError instanceof ApiError) setError(requestError.message)
      else throw requestError
    } finally {
      setIsSubmitting(false)
    }
  }

  return (
    <section className="account-page auth-page" aria-labelledby="account-heading">
      <div className="account-layout">
        <div className="account-form-panel">
          <span className="eyebrow">Account access</span>
          <h1 id="account-heading">A way back to your account.</h1>
          <p className="account-intro">
            Enter the email address associated with your account. If it is
            registered, we’ll send instructions to reset your password.
          </p>
          <form className="account-form" noValidate onSubmit={handleSubmit}>
            <div className="account-field">
              <label htmlFor="recovery-email">Email address</label>
              <input
                autoComplete="email"
                aria-describedby={error ? 'recovery-email-error' : undefined}
                aria-invalid={Boolean(error)}
                id="recovery-email"
                name="email"
                onChange={(event) => {
                  setEmail(event.target.value)
                  setError('')
                  setStatus('')
                }}
                required
                type="email"
                value={email}
              />
              {error && (
                <span className="account-field-error" id="recovery-email-error">
                  {error}
                </span>
              )}
            </div>
            <button className="button button-primary account-submit" type="submit">
              {isSubmitting ? 'Sending…' : 'Request password reset'}
              <ArrowRight size={16} aria-hidden="true" />
            </button>
            {status && (
              <p className="account-notice" role="status">
                {status}
              </p>
            )}
          </form>
          <p className="account-switch">
            <Link to={getAuthPath('/login', returnTo)}>
              <ArrowLeft size={14} aria-hidden="true" /> Return to login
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
              Find your way back to the story.
            </p>
          </div>
        </aside>
      </div>
    </section>
  )
}

export default ForgotPasswordPage
