import { ArrowLeft, ArrowRight } from 'lucide-react'
import { useState } from 'react'
import type { FormEvent } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import AuthLayout from '../components/auth/AuthLayout'
import { Button, FormField, Input } from '../components/ui/StudioForm'
import { ApiError } from '../features/auth/apiClient'
import { requestPasswordReset } from '../features/auth/authApi'
import { getAuthPath, getSafeReturnPath } from '../features/auth/returnPath'
import { isValidEmail } from '../features/auth/validation'
import TurnstileField from '../components/ui/TurnstileField'
import { useSiteSettings } from '../features/site/SiteSettingsContext'
import { usePageMeta } from '../hooks/usePageMeta'

function ForgotPasswordPage() {
  usePageMeta('Reset your password — The Journal', 'Request a password reset link for your Journal account.')
  const [searchParams] = useSearchParams()
  const returnTo = getSafeReturnPath(searchParams.get('next'))
  const [email, setEmail] = useState('')
  const [error, setError] = useState('')
  const [status, setStatus] = useState('')
  const [isSubmitting, setIsSubmitting] = useState(false)
  const [turnstileToken, setTurnstileToken] = useState('')
  const { turnstileSiteKey = '' } = useSiteSettings()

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
      const response = await requestPasswordReset(email.trim(), turnstileToken || undefined)
      setStatus(response.detail)
    } catch (requestError) {
      if (requestError instanceof ApiError) setError(requestError.message)
      else setError('We could not send reset instructions right now. Please try again.')
    } finally {
      setIsSubmitting(false)
    }
  }

  return (
    <AuthLayout
      eyebrow="Account access"
      footerLinks={[
        { label: 'About The Journal', to: '/about' },
        { label: 'Privacy policy', to: '/privacy-policy' },
      ]}
      intro="Enter your email and we’ll send a reset link."
      title="A way back to your account."
      titleId="account-heading"
    >
      <form className="auth-form" noValidate onSubmit={(event) => void handleSubmit(event)}>
        <FormField error={error} label="Email address">
          <Input
            aria-invalid={Boolean(error)}
            aria-label="Email address"
            autoComplete="email"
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
        </FormField>
        <TurnstileField onToken={setTurnstileToken} siteKey={turnstileSiteKey} />
        <Button loading={isSubmitting} type="submit" variant="primary">
          {isSubmitting ? 'Sending…' : 'Request password reset'}
          {!isSubmitting && <ArrowRight size={16} aria-hidden="true" />}
        </Button>
        {status && (
          <p className="auth-notice" role="status">
            {status}
          </p>
        )}
      </form>
      <div className="auth-secondary-links">
        <Link to={getAuthPath('/login', returnTo)}>
          <ArrowLeft size={14} aria-hidden="true" /> Return to login
        </Link>
      </div>
    </AuthLayout>
  )
}

export default ForgotPasswordPage
