import { LoaderCircle } from 'lucide-react'
import { useState } from 'react'
import type { FormEvent } from 'react'
import TurnstileField from '../components/ui/TurnstileField'
import { ApiError, postJson } from '../features/auth/apiClient'
import { useSiteSettings } from '../features/site/SiteSettingsContext'
import { usePageMeta } from '../hooks/usePageMeta'

function ContactPage() {
  usePageMeta(
    'Contact — The Journal',
    'Send a note to the creator of The Journal.',
  )
  const [name, setName] = useState('')
  const [email, setEmail] = useState('')
  const [subject, setSubject] = useState('')
  const [message, setMessage] = useState('')
  const [website, setWebsite] = useState('')
  const [turnstileToken, setTurnstileToken] = useState('')
  const [errors, setErrors] = useState<Record<string, string>>({})
  const [submitError, setSubmitError] = useState('')
  const [sent, setSent] = useState(false)
  const [sending, setSending] = useState(false)
  const siteSettings = useSiteSettings()
  const turnstileSiteKey = siteSettings.turnstileSiteKey ?? ''

  function validate() {
    const next: Record<string, string> = {}
    if (!name.trim()) next.name = 'Enter your name.'
    if (!email.trim()) next.email = 'Enter your email address.'
    else if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email.trim())) {
      next.email = 'Enter a valid email address.'
    }
    if (!message.trim()) next.message = 'Enter your message.'
    setErrors(next)
    return Object.keys(next).length === 0
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setSubmitError('')
    if (!validate()) return
    setSending(true)
    try {
      await postJson<{ detail: string }>('/contact/', {
        name: name.trim(),
        email: email.trim(),
        subject: subject.trim(),
        message: message.trim(),
        website,
        turnstile_token: turnstileToken,
      })
      setSent(true)
      setName('')
      setEmail('')
      setSubject('')
      setMessage('')
    } catch (error) {
      if (error instanceof ApiError) {
        const fieldErrors: Record<string, string> = { ...error.fieldErrors }
        const data = error.data as Record<string, unknown> | null
        if (data && typeof data === 'object') {
          for (const [field, value] of Object.entries(data)) {
            if (Array.isArray(value) && typeof value[0] === 'string') {
              fieldErrors[field] = value[0]
            } else if (typeof value === 'string') {
              fieldErrors[field] = value
            }
          }
        }
        if (Object.keys(fieldErrors).length > 0) {
          setErrors(fieldErrors)
          return
        }
        setSubmitError(
          error.status === 429
            ? 'Too many messages in a short time. Please wait a little and try again.'
            : error.message || 'Your message could not be sent. Please try again.',
        )
      } else {
        setSubmitError('Your message could not be sent. Please try again.')
      }
    } finally {
      setSending(false)
    }
  }

  return (
    <section className="contact-page">
      <div className="section-wrap contact-page-inner">
        <header className="contact-header">
          <span className="eyebrow">Contact</span>
          <h1>Send a note</h1>
          <p>
            Questions, corrections or ideas for The Journal are welcome. Your
            message goes straight to the creator.
          </p>
        </header>
        {sent ? (
          <div className="contact-success" role="status">
            <h2>Thank you — your message has been sent.</h2>
            <p>You will get a reply by email if one is needed.</p>
            <button
              className="button button-secondary"
              onClick={() => setSent(false)}
              type="button"
            >
              Send another message
            </button>
          </div>
        ) : (
          <form className="contact-form" noValidate onSubmit={handleSubmit}>
            {submitError && (
              <p className="contact-form-error" role="alert">
                {submitError}
              </p>
            )}
            <label className="contact-field">
              <span>Name</span>
              <input
                aria-invalid={Boolean(errors.name)}
                autoComplete="name"
                onChange={(event) => setName(event.target.value)}
                required
                type="text"
                value={name}
              />
              {errors.name && <small className="contact-field-error">{errors.name}</small>}
            </label>
            <label className="contact-field">
              <span>Email</span>
              <input
                aria-invalid={Boolean(errors.email)}
                autoComplete="email"
                onChange={(event) => setEmail(event.target.value)}
                required
                type="email"
                value={email}
              />
              {errors.email && <small className="contact-field-error">{errors.email}</small>}
            </label>
            <label className="contact-field">
              <span>Subject (optional)</span>
              <input
                aria-invalid={Boolean(errors.subject)}
                onChange={(event) => setSubject(event.target.value)}
                type="text"
                value={subject}
              />
              {errors.subject && <small className="contact-field-error">{errors.subject}</small>}
            </label>
            <label className="contact-field">
              <span>Message</span>
              <textarea
                aria-invalid={Boolean(errors.message)}
                onChange={(event) => setMessage(event.target.value)}
                required
                rows={7}
                value={message}
              />
              {errors.message && <small className="contact-field-error">{errors.message}</small>}
            </label>
            <label className="contact-honeypot" aria-hidden="true">
              Website
              <input
                autoComplete="off"
                onChange={(event) => setWebsite(event.target.value)}
                tabIndex={-1}
                type="text"
                value={website}
              />
            </label>
            <TurnstileField onToken={setTurnstileToken} siteKey={turnstileSiteKey} />
            {errors.turnstile_token && (
              <p className="contact-form-error">{errors.turnstile_token}</p>
            )}
            <div className="contact-actions">
              <button className="button button-primary" disabled={sending} type="submit">
                {sending && <LoaderCircle aria-hidden="true" size={15} />}
                {sending ? 'Sending…' : 'Send message'}
              </button>
            </div>
          </form>
        )}
      </div>
    </section>
  )
}

export default ContactPage
