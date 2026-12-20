import { ArrowRight, Check } from 'lucide-react'
import { useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { ApiError } from '../features/auth/apiClient'
import { getAuthPath } from '../features/auth/returnPath'
import { useAuth } from '../features/auth/useAuth'
import {
  useInitializeMembershipPayment,
  usePublicMembershipPlans,
  useReaderMemberships,
} from '../features/memberships/membershipQueries'
import type { MembershipPlan } from '../features/memberships/membershipTypes'
import { formatMembershipAmount } from '../features/memberships/membershipUtils'
import * as checkoutNavigation from '../features/memberships/paystackCheckout'
import { usePageMeta } from '../hooks/usePageMeta'
import './MembershipExperience.css'
import { RedeemCodeBox } from '../features/rewards/RewardsPanel'

function billingIntervalLabel(value: MembershipPlan['billingInterval']) {
  return value === 'ANNUAL' ? 'Annual' : 'Monthly'
}

function MembershipPage() {
  usePageMeta(
    'Membership — The Journal',
    'Choose a one-time membership pass to support The Journal and read members-only writing.',
  )
  const { isLoading: isAuthLoading, user } = useAuth()
  const [searchParams] = useSearchParams()
  const plansQuery = usePublicMembershipPlans()
  const initializePayment = useInitializeMembershipPayment()
  const membershipsQuery = useReaderMemberships(user?.id, 1, Boolean(user))
  const [checkoutError, setCheckoutError] = useState('')
  const [termsAccepted, setTermsAccepted] = useState(false)
  const requestedPlan = searchParams.get('plan')

  async function handleJoin(plan: MembershipPlan) {
    setCheckoutError('')

    if (!user) return
    if (!termsAccepted) {
      setCheckoutError('Please accept the no-refunds policy to continue.')
      return
    }

    try {
      const initialization = await initializePayment.mutateAsync(plan.id)
      const authorizationUrl = checkoutNavigation.getSafePaystackAuthorizationUrl(
        initialization.authorizationUrl,
      )
      if (!authorizationUrl) {
        setCheckoutError(
          'Checkout could not be opened safely. Please try again later.',
        )
        return
      }
      checkoutNavigation.redirectToPaystack(authorizationUrl)
    } catch (error) {
      if (error instanceof ApiError) setCheckoutError(error.message)
      else setCheckoutError('Checkout is temporarily unavailable. Please try again.')
    }
  }

  return (
    <main className="membership-page">
      {user && (() => {
        const active = membershipsQuery.data?.results?.find((m) => m.isCurrentlyActive)
        if (!active) return null
        const end = active.periodEnd ? new Date(active.periodEnd) : null
        const validEnd = end && !Number.isNaN(end.getTime()) ? end : null
        const daysLeft = validEnd
          ? Math.max(0, Math.ceil((validEnd.getTime() - Date.now()) / 86400000))
          : null
        return (
          <section className="membership-status-banner" role="status">
            <p>
              {active.isComplimentary ? 'Complimentary pass · ' : ''}
              {validEnd
                ? `Your pass expires on ${validEnd.toLocaleDateString('en-KE', { day: 'numeric', month: 'short', year: 'numeric' })}${daysLeft !== null ? ` (${daysLeft} day${daysLeft === 1 ? '' : 's'} left)` : ''}.`
                : 'Your pass is active.'}{' '}
              Renew to keep access.
            </p>
            <Link className="button button-outline" to="#membership-options-title">
              Renew
            </Link>
          </section>
        )
      })()}

      <header className="membership-hero">
        <span className="eyebrow">Support independent writing</span>
        <h1>A closer read.</h1>
        <p>
          Choose a membership to support the publication and access eligible
          members-only writing. Plan details and access are confirmed by the
          publication after payment verification.
        </p>
      </header>

      <div className="section-wrap" style={{ marginTop: 16 }}>
        <RedeemCodeBox />
      </div>

      <section
        aria-labelledby="membership-options-title"
        className="membership-options section-wrap"
      >
        <div className="membership-options-heading">
          <div>
            <span className="eyebrow">Membership options</span>
            <h2 id="membership-options-title">Choose what works for you.</h2>
          </div>
          <p>All plan prices and benefits come directly from the publication.</p>
        </div>

        {plansQuery.isPending && (
          <p className="membership-state" role="status">
            Loading current membership options…
          </p>
        )}

        {plansQuery.isError && (
          <div className="membership-state membership-state-error" role="alert">
            <p>Membership options are temporarily unavailable.</p>
            <button
              className="button button-outline"
              onClick={() => void plansQuery.refetch()}
              type="button"
            >
              Try again
            </button>
          </div>
        )}

        {plansQuery.isSuccess && plansQuery.data.length === 0 && (
          <p className="membership-state">
            There are no active membership plans available right now. Please
            check back later.
          </p>
        )}

        {plansQuery.isSuccess && plansQuery.data.length > 0 && (
          <div className="membership-plan-grid">
            {plansQuery.data.map((plan) => {
              const isSelected =
                requestedPlan === String(plan.id) || requestedPlan === plan.slug
              const isInitializing =
                initializePayment.isPending
                && initializePayment.variables === plan.id

              return (
                <article
                  aria-labelledby={`membership-plan-${plan.id}`}
                  className={`membership-plan-card${isSelected ? ' membership-plan-card-selected' : ''}`}
                  id={`plan-${plan.slug}`}
                  key={plan.id}
                >
                  <span className="eyebrow">
                    {billingIntervalLabel(plan.billingInterval)} membership
                  </span>
                  <h3 id={`membership-plan-${plan.id}`}>{plan.name}</h3>
                  <p className="membership-plan-price">
                    {formatMembershipAmount(plan.price, plan.currency)}
                    <span>Pay once. No auto-renewal.</span>
                  </p>
                  {plan.description && (
                    <p className="membership-plan-description">
                      {plan.description}
                    </p>
                  )}
                  <div className="membership-benefits">
                    <h4>Plan benefits</h4>
                    {plan.benefits.length > 0 ? (
                      <ul>
                        {plan.benefits.map((benefit, index) => (
                          <li key={`${plan.id}-${index}`}>
                            <Check size={15} aria-hidden="true" />
                            <span>{benefit}</span>
                          </li>
                        ))}
                      </ul>
                    ) : (
                      <p>No benefits are listed for this plan.</p>
                    )}
                  </div>

                  {isAuthLoading ? (
                    <button className="button button-primary" disabled type="button">
                      Checking reader session…
                    </button>
                  ) : !user ? (
                    <Link
                      className="button button-primary"
                      to={getAuthPath(
                        '/login',
                        `/membership?plan=${encodeURIComponent(plan.slug)}#plan-${encodeURIComponent(plan.slug)}`,
                      )}
                    >
                      Log in to join <ArrowRight size={15} aria-hidden="true" />
                    </Link>
                  ) : user.role !== 'READER' ? (
                    <p className="membership-reader-only">
                      Membership checkout is available to reader accounts.
                    </p>
                  ) : (
                    <>
                      <label className="checkout-terms-check">
                        <input
                          checked={termsAccepted}
                          onChange={(event) => setTermsAccepted(event.target.checked)}
                          type="checkbox"
                        />
                        <span>
                          All sales are final. See our{' '}
                          <Link to="/refund-policy">No Refunds policy</Link>.
                        </span>
                      </label>
                      <button
                        className="button button-primary"
                        disabled={initializePayment.isPending || !termsAccepted}
                        onClick={() => void handleJoin(plan)}
                        type="button"
                      >
                        {isInitializing ? 'Preparing secure checkout…' : 'Continue to payment'}
                        {!isInitializing && (
                          <ArrowRight size={15} aria-hidden="true" />
                        )}
                      </button>
                    </>
                  )}
                </article>
              )
            })}
          </div>
        )}

        {(checkoutError || initializePayment.isError) && (
          <p className="membership-checkout-error" role="alert">
            {checkoutError || 'Checkout is temporarily unavailable. Please try again.'}
          </p>
        )}

        <p className="membership-payment-note">
          Billing labels describe the plan configuration; automatic recurring
          renewals are not enabled. Membership access is granted only after the
          server verifies payment. Individual article purchases are separate.
          By paying you agree to our{' '}
          <Link to="/terms-of-service">Terms of Service</Link> and{' '}
          <Link to="/refund-policy">Refund Policy</Link>.
        </p>

        {!user && (
          <aside className="membership-community-teaser">
            <span className="eyebrow">Included with every pass</span>
            <h2>The members’ community</h2>
            <p>
              Join announcements, the general room, and a private line to the
              creator. Open to members with an active pass.
            </p>
            <Link className="button button-outline" to="/community">
              See the community <ArrowRight size={14} aria-hidden="true" />
            </Link>
          </aside>
        )}
      </section>
    </main>
  )
}

export default MembershipPage
