import { ArrowRight } from 'lucide-react'
import { useState } from 'react'
import type { FormEvent } from 'react'
import { ApiError } from '../../features/auth/apiClient'
import { subscribeToNewsletter } from '../../features/newsletter/newsletterApi'

function NewsletterForm() {
  const [email, setEmail] = useState('')
  const [feedback, setFeedback] = useState('')
  const [error, setError] = useState('')
  const [isSubmitting, setIsSubmitting] = useState(false)

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setFeedback('')
    setError('')
    setIsSubmitting(true)
    try {
      const response = await subscribeToNewsletter(email)
      setFeedback(response.detail)
      setEmail('')
    } catch (requestError) {
      if (requestError instanceof ApiError) setError(requestError.message)
      else throw requestError
    } finally {
      setIsSubmitting(false)
    }
  }

  return (
    <div>
      <form className="newsletter-form" onSubmit={(event) => { void handleSubmit(event) }}>
        <label className="sr-only" htmlFor="newsletter-email">
          Your email address
        </label>
        <input
          autoComplete="email"
          id="newsletter-email"
          name="email"
          onChange={(event) => setEmail(event.target.value)}
          placeholder="Your email address"
          required
          type="email"
          value={email}
        />
        <button className="button button-primary" disabled={isSubmitting} type="submit">
          {isSubmitting ? 'Submitting…' : 'Subscribe'}
          <ArrowRight size={14} aria-hidden="true" />
        </button>
      </form>
      <p className="newsletter-consent">
        Confirm by email to receive publication updates. You can unsubscribe at
        any time from a message.
      </p>
      {error && <p className="newsletter-feedback" role="alert">{error}</p>}
      <p className="newsletter-feedback" aria-live="polite" role="status">
        {feedback}
      </p>
    </div>
  )
}

export default NewsletterForm
