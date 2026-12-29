import { rememberLoginIntent } from '../features/auth/postLoginRedirect'
import { ArrowRight, CheckCircle2, Clock3, XCircle } from 'lucide-react'
import { useEffect } from 'react'
import { Link, useLocation, useNavigate } from 'react-router-dom'
import { ApiError } from '../features/auth/apiClient'
import { getAuthPath } from '../features/auth/returnPath'
import { useAuth } from '../features/auth/useAuth'
import {
  useReaderEntitlements,
  useReaderMemberships,
  useVerifyMembershipPayment,
} from '../features/memberships/membershipQueries'
import { getPaymentReference } from '../features/memberships/paymentReturn'
import { PaymentHoldingPanel } from '../features/memberships/PaymentHoldingPanel'
import { usePaymentAutoRetry } from '../features/memberships/usePaymentAutoRetry'
import { formatMembershipDate } from '../features/memberships/membershipUtils'
import './MembershipExperience.css'

function MembershipPaymentReturnPage() {
  const { user } = useAuth()
  const location = useLocation()
  const navigate = useNavigate()
  const reference = getPaymentReference(location.search)
  const readerId = user?.role === 'READER' ? user.id : undefined
  const verification = useVerifyMembershipPayment(readerId)
  const { mutateAsync: verifyPayment } = verification
  const paymentType = verification.data?.transactionType
  const isOtherPayment = Boolean(paymentType && paymentType !== 'MEMBERSHIP_PURCHASE')
  const paymentConfirmed =
    verification.isSuccess && verification.data.status === 'successful' && !isOtherPayment
  const membershipsQuery = useReaderMemberships(readerId, 1, paymentConfirmed)
  const entitlementsQuery = useReaderEntitlements(readerId, 1, paymentConfirmed)
  const { exhausted, checking, checkAgain } = usePaymentAutoRetry({
    reference: reference || '',
    readerId,
    verify: verifyPayment,
    terminalStatuses: [400, 402, 404, 409],
  })

  useEffect(() => {
    if (!verification.isSuccess || !isOtherPayment) return
    const order = verification.data?.order
    if (paymentType === 'PRODUCT_PURCHASE' && order?.id && order?.orderNumber) {
      navigate(`/orders/${order.id}`, { replace: true })
    } else if (paymentType === 'EVENT_TICKET') {
      navigate('/account?tab=tickets', { replace: true })
    } else if (paymentType === 'ARTICLE_PURCHASE') {
      navigate('/account?tab=library', { replace: true })
    } else {
      navigate('/account?tab=orders', { replace: true })
    }
  }, [verification.isSuccess, verification.data, isOtherPayment, paymentType, navigate])

  const verifiedMembership = verification.data?.membership
  const membership = verifiedMembership
    ? membershipsQuery.data?.results.find(
      (item) => item.id === verifiedMembership.id,
    )
    : undefined
  const membershipHasActiveEntitlement = verifiedMembership
    ? entitlementsQuery.data?.results.some(
      (item) =>
        item.sourceMembership === verifiedMembership.id
        && item.status === 'ACTIVE'
        && item.isActiveAt,
    )
    : false

  let returnPath = `${location.pathname}${location.search}${location.hash}`
  if (!returnPath.startsWith('/')) returnPath = '/membership/payment/return'

  if (!user) {
    return (
      <div className="membership-return-page">
        <section className="membership-return-panel">
          <h1>Sign in to check your payment</h1>
          <p>
            Payment status and membership access can only be checked from your
            reader account.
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
          <Link className="text-link" to="/membership">
            Return to membership options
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
            We could not verify a payment without a valid reference. No
            membership has been activated by this page.
          </p>
          <Link className="button button-outline" to="/account#memberships">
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

  if (exhausted && !paymentConfirmed && !isOtherPayment) {
    return (
      <PaymentHoldingPanel
        checking={checking}
        onCheckAgain={() => void checkAgain()}
        reference={reference}
      />
    )
  }

  if (verification.isSuccess && isOtherPayment) {
    return (
      <div className="membership-return-page">
        <section className="membership-return-panel">
          <Clock3 size={25} aria-hidden="true" />
          <h1>Payment received</h1>
          <p>Taking you to your receipt…</p>
        </section>
      </div>
    )
  }

  if (verification.isError) {
    const errorStatus =
      verification.error instanceof ApiError
        ? verification.error.status
        : undefined
    const terminalPayment = errorStatus === 402 || errorStatus === 409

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
            This payment was not confirmed, so membership access has not been activated.
            No money was kept for an unconfirmed payment. You can start again from the membership page.
          </p>
          <Link className="text-link" to="/account">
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

  return (
    <div className="membership-return-page">
      <section className="membership-return-panel membership-return-success">
        <CheckCircle2 size={26} aria-hidden="true" />
        <span className="eyebrow">Payment confirmed</span>
        <h1>Your membership is active.</h1>
        <p>
          The server confirmed this payment and refreshed your membership and
          reading access.
        </p>
        {verifiedMembership && (
          <dl className="membership-confirmation-details">
            <div>
              <dt>Membership</dt>
              <dd>{membership?.plan.name ?? `Membership #${verifiedMembership.id}`}</dd>
            </div>
            <div>
              <dt>Status</dt>
              <dd>{verifiedMembership.status.toLowerCase()}</dd>
            </div>
            <div>
              <dt>Current period</dt>
              <dd>
                {formatMembershipDate(verifiedMembership.periodStart)}
                {' – '}
                {formatMembershipDate(verifiedMembership.periodEnd)}
              </dd>
            </div>
            <div>
              <dt>Reading access</dt>
              <dd>
                {membershipHasActiveEntitlement
                  ? 'Membership entitlement active'
                  : 'Membership confirmed'}
              </dd>
            </div>
          </dl>
        )}
        {membershipsQuery.isError && (
          <p className="membership-return-note">
            Your payment is confirmed. Membership details are temporarily
            unavailable in your account.
          </p>
        )}
        <div className="membership-return-actions">
          <Link className="button button-primary" to="/account#memberships">
            View membership <ArrowRight size={15} aria-hidden="true" />
          </Link>
          <a
            className="button button-outline"
            download
            href={`/api/v1/receipts/${encodeURIComponent(reference)}/pdf/`}
          >
            Download receipt (PDF)
          </a>
          <Link className="text-link" to="/articles">
            Return to the writing
          </Link>
        </div>
      </section>
    </div>
  )
}

export default MembershipPaymentReturnPage