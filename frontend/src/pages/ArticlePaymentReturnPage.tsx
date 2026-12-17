import { ArrowRight, CheckCircle2, Clock3, XCircle } from 'lucide-react'
import { useEffect, useRef } from 'react'
import { Link, useLocation } from 'react-router-dom'
import { ApiError } from '../features/auth/apiClient'
import { getAuthPath } from '../features/auth/returnPath'
import { useAuth } from '../features/auth/useAuth'
import { useVerifyArticlePurchase } from '../features/articles/articleQueries'
import { getPaymentReference } from '../features/memberships/paymentReturn'
import './MembershipExperience.css'

function ArticlePaymentReturnPage() {
  const { user } = useAuth()
  const location = useLocation()
  const reference = getPaymentReference(location.search)
  const readerId = user?.role === 'READER' ? user.id : undefined
  const verification = useVerifyArticlePurchase(readerId)
  const { mutate: verifyPayment } = verification
  const startedVerification = useRef<string | null>(null)

  useEffect(() => {
    if (readerId === undefined || !reference) return
    const requestKey = `${readerId}:${reference}`
    if (startedVerification.current === requestKey) return
    startedVerification.current = requestKey
    verifyPayment(reference)
  }, [readerId, reference, verifyPayment])

  let returnPath = `${location.pathname}${location.search}${location.hash}`
  if (!returnPath.startsWith('/')) returnPath = '/article-payment/return'

  if (!user) {
    return (
      <main className="membership-return-page">
        <section className="membership-return-panel">
          <h1>Sign in to check your payment</h1>
          <p>
            Article purchase status and reading access can only be checked
            from the reader account that started checkout.
          </p>
          <Link
            className="button button-primary"
            to={getAuthPath('/login', returnPath)}
          >
            Log in <ArrowRight size={15} aria-hidden="true" />
          </Link>
        </section>
      </main>
    )
  }

  if (user.role !== 'READER') {
    return (
      <main className="membership-return-page">
        <section className="membership-return-panel">
          <h1>Reader account required</h1>
          <p>
            This payment can only be verified by the reader account that
            initiated it.
          </p>
          <Link className="text-link" to="/articles">
            Return to the writing
          </Link>
        </section>
      </main>
    )
  }

  if (!reference) {
    return (
      <main className="membership-return-page">
        <section className="membership-return-panel" role="alert">
          <XCircle size={25} aria-hidden="true" />
          <h1>Payment reference missing</h1>
          <p>
            We could not verify a payment without a valid reference. Article
            access has not been activated by this page.
          </p>
          <Link className="button button-outline" to="/account#purchases">
            View your account
          </Link>
        </section>
      </main>
    )
  }

  if (verification.isIdle || verification.isPending) {
    return (
      <main className="membership-return-page">
        <section className="membership-return-panel" role="status">
          <Clock3 size={25} aria-hidden="true" />
          <h1>Checking your payment</h1>
          <p>
            The publication is verifying the transaction securely. This page
            does not rely on a browser success message.
          </p>
        </section>
      </main>
    )
  }

  if (verification.isError) {
    const errorStatus =
      verification.error instanceof ApiError
        ? verification.error.status
        : undefined
    const terminalPayment = [400, 402, 404, 409].includes(errorStatus ?? -1)
    const paymentUncertain = errorStatus === 503 || errorStatus === undefined

    return (
      <main className="membership-return-page">
        <section className="membership-return-panel" role="alert">
          {terminalPayment ? (
            <XCircle size={25} aria-hidden="true" />
          ) : (
            <Clock3 size={25} aria-hidden="true" />
          )}
          <h1>
            {terminalPayment
              ? 'Payment was not confirmed'
              : paymentUncertain
                ? 'We could not verify the payment yet'
                : 'Payment verification needs attention'}
          </h1>
          <p>
            {terminalPayment
              ? 'The server did not confirm a successful payment. Article access has not been activated.'
              : paymentUncertain
                ? 'The verification service may be temporarily unavailable. Your payment has not been marked successful here; you can safely retry verification.'
                : 'The payment details could not be verified against the transaction. Article access has not been activated.'}
          </p>
          {!terminalPayment && (
            <button
              className="button button-primary"
              disabled={verification.isPending}
              onClick={() => verifyPayment(reference)}
              type="button"
            >
              {verification.isPending ? 'Checking…' : 'Retry verification'}
            </button>
          )}
          <Link className="text-link" to="/account#purchases">
            View your account
          </Link>
        </section>
      </main>
    )
  }

  if (verification.data.status === 'pending') {
    return (
      <main className="membership-return-page">
        <section className="membership-return-panel" role="status">
          <Clock3 size={25} aria-hidden="true" />
          <h1>Payment is still processing</h1>
          <p>
            Article access has not been activated yet. You can check again in
            a moment; repeating verification will not create another payment.
          </p>
          <button
            className="button button-primary"
            disabled={verification.isPending}
            onClick={() => verifyPayment(reference)}
            type="button"
          >
            {verification.isPending ? 'Checking…' : 'Check again'}
          </button>
        </section>
      </main>
    )
  }

  const purchase = verification.data.purchase

  return (
    <main className="membership-return-page">
      <section className="membership-return-panel membership-return-success">
        <CheckCircle2 size={26} aria-hidden="true" />
        <span className="eyebrow">Payment confirmed</span>
        <h1>Your article is ready to read.</h1>
        <p>
          The server confirmed this payment and refreshed your article access.
        </p>
        {purchase && (
          <dl className="membership-confirmation-details">
            <div>
              <dt>Article</dt>
              <dd>{purchase.articleTitle}</dd>
            </div>
            <div>
              <dt>Payment reference</dt>
              <dd>{verification.data.reference}</dd>
            </div>
          </dl>
        )}
        <div className="membership-return-actions">
          {purchase ? (
            <Link
              className="button button-primary"
              to={`/articles/${encodeURIComponent(purchase.articleSlug)}`}
            >
              Read article <ArrowRight size={15} aria-hidden="true" />
            </Link>
          ) : (
            <Link className="button button-primary" to="/articles">
              Browse articles <ArrowRight size={15} aria-hidden="true" />
            </Link>
          )}
          <Link className="text-link" to="/account#purchases">
            View your account
          </Link>
        </div>
      </section>
    </main>
  )
}

export default ArticlePaymentReturnPage
