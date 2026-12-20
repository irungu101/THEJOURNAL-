import { ArrowRight, CheckCircle2, Clock3, XCircle } from 'lucide-react'
import { useEffect, useRef } from 'react'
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
import { formatMembershipDate } from '../features/memberships/membershipUtils'
import './MembershipExperience.css'

function MembershipPaymentReturnPage() {
  const { user } = useAuth()
  const location = useLocation()
  const navigate = useNavigate()
  const reference = getPaymentReference(location.search)
  const readerId = user?.role === 'READER' ? user.id : undefined
  const verification = useVerifyMembershipPayment(readerId)
  const { mutate: verifyPayment } = verification
  const paymentType = verification.data?.transactionType
  const isOtherPayment = Boolean(paymentType && paymentType !== 'MEMBERSHIP_PURCHASE')
  const paymentConfirmed =
    verification.isSuccess && verification.data.status === 'successful' && !isOtherPayment
  const membershipsQuery = useReaderMemberships(readerId, 1, paymentConfirmed)
  const entitlementsQuery = useReaderEntitlements(readerId, 1, paymentConfirmed)
  const startedVerification = useRef<string | null>(null)

  useEffect(() => {
    if (readerId === undefined || !reference) return
    const requestKey = `${readerId}:${reference}`
    if (startedVerification.current === requestKey) return
    startedVerification.current = requestKey
    verifyPayment(reference)
  }, [readerId, reference, verifyPayment])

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
      <main className="membership-return-page">
        <section className="membership-return-panel">
          <h1>Sign in to check your payment</h1>
          <p>
            Payment status and membership access can only be checked from your
            reader account.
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
          <Link className="text-link" to="/membership">
            Return to membership options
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
            We could not verify a payment without a valid reference. No
            membership has been activated by this page.
          </p>
          <Link className="button button-outline" to="/account#memberships">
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

  if (verification.isSuccess && isOtherPayment) {
    return (
      <main className="membership-return-page">
        <section className="membership-return-panel">
          <Clock3 size={25} aria-hidden="true" />
          <h1>Payment received</h1>
          <p>Taking you to your receipt…</p>
        </section>
      </main>
    )
  }

  if (verification.isError) {
    const errorStatus =
      verification.error instanceof ApiError
        ? verification.error.status
        : undefined
    const terminalPayment = errorStatus === 402 || errorStatus === 409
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
              ? 'The server did not confirm a successful payment. Membership access has not been activated.'
              : paymentUncertain
                ? 'The verification service may be temporarily unavailable. Your payment has not been marked successful here; you can safely retry verification.'
                : 'The payment details could not be verified against the transaction. Membership access has not been activated.'}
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
          <Link className="text-link" to="/account">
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
            No membership has been activated yet. You can check again in a
            moment; repeating verification will not create another payment.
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

  return (
    <main className="membership-return-page">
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
          <Link className="text-link" to="/articles">
            Return to the writing
          </Link>
        </div>
      </section>
    </main>
  )
}

export default MembershipPaymentReturnPage
