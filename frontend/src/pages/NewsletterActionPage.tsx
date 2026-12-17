import { ArrowRight } from 'lucide-react'
import { useState } from 'react'
import type { FormEvent } from 'react'
import { Link, useLocation, useNavigate } from 'react-router-dom'
import { ApiError } from '../features/auth/apiClient'
import { completeNewsletterAction } from '../features/newsletter/newsletterApi'

interface NewsletterActionPageProps {
  action: 'confirm' | 'unsubscribe'
}

function NewsletterActionPage({ action }: NewsletterActionPageProps) {
  const { hash, pathname } = useLocation()
  const navigate = useNavigate()
  const token = new URLSearchParams(hash.replace(/^#/, '')).get('token') ?? ''
  const [status, setStatus] = useState('')
  const [error, setError] = useState(
    token
      ? ''
      : 'This link is missing its security token. Open the complete link from your email.',
  )
  const [isSubmitting, setIsSubmitting] = useState(false)
  const [completed, setCompleted] = useState(false)
  const isConfirmation = action === 'confirm'

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!token) {
      setError('This link is missing its security token. Open the complete link from your email.')
      return
    }
    setError('')
    setIsSubmitting(true)
    try {
      const response = await completeNewsletterAction(action, token)
      setStatus(response.detail)
      setCompleted(true)
      navigate(pathname, { replace: true })
    } catch (requestError) {
      if (requestError instanceof ApiError) setError(requestError.message)
      else throw requestError
    } finally {
      setIsSubmitting(false)
    }
  }

  return (
    <section className="account-page auth-page" aria-labelledby="newsletter-action-title">
      <div className="account-layout">
        <div className="account-form-panel">
          <span className="eyebrow">Publication newsletter</span>
          <h1 id="newsletter-action-title">
            {isConfirmation ? 'Confirm your subscription.' : 'Unsubscribe from updates.'}
          </h1>
          <p className="account-intro">
            {isConfirmation
              ? 'Confirm your email address to receive publication updates.'
              : 'Confirm that you no longer want to receive newsletter emails.'}
          </p>
          {completed ? (
            <p className="account-notice" role="status">{status}</p>
          ) : (
            <form className="account-form" onSubmit={(event) => { void submit(event) }}>
              <button
                className="button button-primary account-submit"
                disabled={isSubmitting || !token}
                type="submit"
              >
                {isSubmitting
                  ? 'Updating…'
                  : isConfirmation
                    ? 'Confirm subscription'
                    : 'Unsubscribe'}
                <ArrowRight size={16} aria-hidden="true" />
              </button>
              {error && <p className="account-field-error" role="alert">{error}</p>}
            </form>
          )}
          <p className="account-switch">
            <Link to="/">Return to the publication</Link>
          </p>
        </div>
      </div>
    </section>
  )
}

export default NewsletterActionPage
