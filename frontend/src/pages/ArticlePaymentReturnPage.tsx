import { rememberLoginIntent } from '../features/auth/postLoginRedirect'
import { ArrowRight, CheckCircle2, Clock3, XCircle } from 'lucide-react'
import { Link, useLocation } from 'react-router-dom'
import { ApiError } from '../features/auth/apiClient'
import { getAuthPath } from '../features/auth/returnPath'
import { useAuth } from '../features/auth/useAuth'
import { useVerifyArticlePurchase } from '../features/articles/articleQueries'
import { getPaymentReference } from '../features/memberships/paymentReturn'
import { PaymentHoldingPanel } from '../features/memberships/PaymentHoldingPanel'
import { usePaymentAutoRetry } from '../features/memberships/usePaymentAutoRetry'
import './MembershipExperience.css'

function ArticlePaymentReturnPage() {
  const { user } = useAuth()
  const location = useLocation()
  const reference = getPaymentReference(location.search)
  const readerId = user?.role === 'READER' ? user.id : undefined
  const verification = useVerifyArticlePurchase(readerId)
  const { mutateAsync: verifyPayment } = verification
  const { exhausted, checking, checkAgain } = usePaymentAutoRetry({
    reference: reference || '',
    readerId,
    verify: verifyPayment,
    terminalStatuses: [400, 402, 404, 409],
  })

  let returnPath = `${location.pathname}${location.search}${location.hash}`
  if (!returnPath.startsWith('/')) returnPath = '/article-payment/return'

  if (!user) {
    return (
      <div className="membership-return-page">
        <section className="membership-return-panel">
          <h1>Sign in to check your payment</h1>
          <p>
            Article purchase status and reading access can only be checked
            from the reader account that started checkout.
          </p>
          <Link
            className="button button-primary"
            onClick={() => rememberLoginIntent(returnPath, 'payment-return')}
            to={getAuthPath('/login', returnPath)}
          >
            Log in <ArrowRight size={15} aria-hidden="true" />
          </Link>
        </section>
      </div>
    )
  }

  if (user.role !== 'READER') {
    return (
      <div className="membership-return-page">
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
      </div>
    )
  }

  if (!reference) {
    return (
      <div className="membership-return-page">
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
      </div>
    )
  }

  if (verification.isIdle || verification.isPending) {
    return (
      <div className="membership-return-page">
        <section className="membership-return-panel" role="status">
          <Clock3 size={25} aria-hidden="true" />
          <h1>Confirming your payment…</h1>
          <p>We are checking your payment with Paystack. This can take a few seconds.</p>
        </section>
      </div>
    )
  }

  if (exhausted && verification.data?.status !== 'successful') {
    return (
      <PaymentHoldingPanel
        checking={checking}
        onCheckAgain={() => void checkAgain()}
        reference={reference}
      />
    )
  }

  if (verification.isError) {
    const errorStatus =
      verification.error instanceof ApiError
        ? verification.error.status
        : undefined
    const terminalPayment = [400, 402, 404, 409].includes(errorStatus ?? -1)

    if (!terminalPayment) {
      return (
        <div className="membership-return-page">
          <section className="membership-return-panel" role="status">
            <Clock3 size={25} aria-hidden="true" />
            <h1>Confirming your payment…</h1>
            <p>We are checking your payment with Paystack. This can take a few seconds.</p>
          </section>
        </div>
      )
    }
    return (
      <div className="membership-return-page">
        <section className="membership-return-panel" role="alert">
          <XCircle size={25} aria-hidden="true" />
          <h1>Payment was not completed</h1>
          <p>
            This payment was not confirmed, so article access has not been activated.
            No money was kept for an unconfirmed payment. You can try again from the article.
          </p>
          <Link className="text-link" to="/account#purchases">
            View your account
          </Link>
        </section>
      </div>
    )
  }

  if (verification.data.status === 'pending') {
    return (
      <div className="membership-return-page">
        <section className="membership-return-panel" role="status">
          <Clock3 size={25} aria-hidden="true" />
          <h1>Confirming your payment…</h1>
          <p>We are checking your payment with Paystack. This can take a few seconds.</p>
        </section>
      </div>
    )
  }

  const purchase = verification.data.purchase

  return (
    <div className="membership-return-page">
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
          <a
            className="button button-outline"
            download
            href={`/api/v1/receipts/${encodeURIComponent(verification.data.reference)}/pdf/`}
          >
            Download receipt (PDF)
          </a>
          <Link className="text-link" to="/account#purchases">
            View your account
          </Link>
        </div>
      </section>
    </div>
  )
}

export default ArticlePaymentReturnPage