import { rememberLoginIntent } from '../features/auth/postLoginRedirect'
import { ArrowRight, Check } from 'lucide-react'
import { useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import Photo from '../components/common/Photo'
import { ApiError } from '../features/auth/apiClient'
import { getAuthPath } from '../features/auth/returnPath'
import { useAuth } from '../features/auth/useAuth'
import { useArticles } from '../features/articles/articleQueries'
import {
  useInitializeMembershipPayment,
  usePublicMembershipPlans,
  useReaderMemberships,
} from '../features/memberships/membershipQueries'
import type { MembershipPlan } from '../features/memberships/membershipTypes'
import Money from '../components/common/Money'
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
  const articlesQuery = useArticles({ pageSize: 6, ordering: '-published_at' })
  const [checkoutError, setCheckoutError] = useState('')
  const requestedPlan = searchParams.get('plan')

  const coverArticle = (articlesQuery.data?.results ?? []).find((item) =>
    Boolean(item.featured_image_url?.trim()),
  )
  const activePlans = plansQuery.data ?? []
  const sharedBenefits: string[] = []
  for (const plan of activePlans) {
    for (const benefit of plan.benefits ?? []) {
      const text = benefit.trim()
      if (text && !sharedBenefits.includes(text) && sharedBenefits.length < 3) {
        sharedBenefits.push(text)
      }
    }
  }

  async function handleJoin(plan: MembershipPlan) {
    setCheckoutError('')

    if (!user) return

    try {
      const initialization = await initializePayment.mutateAsync(plan.id)
      const authorizationUrl = checkoutNavigation.getSafePaystackAuthorizationUrl(
        initialization.authorizationUrl,
      )
      if (!authorizationUrl) {
        setCheckoutError('Checkout could not be opened safely. Please try again later.')
        return
      }
      checkoutNavigation.redirectToPaystack(authorizationUrl)
    } catch (error) {
      if (error instanceof ApiError) setCheckoutError(error.message)
      else setCheckoutError('Checkout is temporarily unavailable. Please try again.')
    }
  }

  return (
    <div className="membership-page pe-membership-page">
      <section className="pe-membership-hero ed-container" aria-labelledby="membership-hero-heading">
        <div className="pe-membership-hero-copy">
          <span className="pe-kicker">Membership</span>
          <h1 id="membership-hero-heading">
            If you&rsquo;d miss us,
            <br />
            help keep us here.
          </h1>
          <p className="pe-membership-subline">
            Readers pay for the writing, so the writing can answer to readers.
          </p>
          <a className="button button-primary" href="#membership-options-title">
            Choose a pass
          </a>
        </div>
        <div className="pe-membership-hero-photo">
          {coverArticle?.featured_image_url ? (
            <Photo
              alt={`${coverArticle.title} — a photograph from The Journal`}
              fetchPriority="high"
              loading="eager"
              ratio="portrait"
              sizes="(min-width: 1000px) 460px, 100vw"
              src={coverArticle.featured_image_url}
              srcSet={`${coverArticle.featured_image_url} 640w, ${coverArticle.featured_image_url} 1280w`}
            />
          ) : (
            <Photo
              alt="The creator of The Journal at work"
              fetchPriority="high"
              fallbackTitle="The Journal"
              loading="eager"
              ratio="portrait"
              sizes="(min-width: 1000px) 460px, 100vw"
              src="/images/owner-home-cutout.webp"
            />
          )}
        </div>
      </section>

      {user &&
        (() => {
          const active = membershipsQuery.data?.results?.find((m) => m.isCurrentlyActive)
          if (!active) return null
          const end = active.periodEnd ? new Date(active.periodEnd) : null
          const validEnd = end && !Number.isNaN(end.getTime()) ? end : null
          const daysLeft = validEnd
            ? Math.max(0, Math.ceil((validEnd.getTime() - Date.now()) / 86400000))
            : null
          return (
            <section className="membership-status-banner pe-membership-status ed-container" role="status">
              <p>
                {active.isComplimentary ? 'Complimentary pass · ' : ''}
                {validEnd
                  ? `Your pass expires on ${validEnd.toLocaleDateString('en-KE', { day: 'numeric', month: 'short', year: 'numeric' })}${daysLeft !== null ? ` (${daysLeft} day${daysLeft === 1 ? '' : 's'} left)` : ''}.`
                  : 'Your pass is active.'}{' '}
                Renew to keep access.
              </p>
              <Link className="button button-outline" to="/membership#membership-options-title">
                Renew
              </Link>
            </section>
          )
        })()}

      {sharedBenefits.length > 0 && (
        <section className="pe-what-you-get ed-container" aria-labelledby="what-you-get-heading">
          <h2 id="what-you-get-heading">What you get</h2>
          <ul>
            {sharedBenefits.map((benefit) => (
              <li key={benefit}>
                <Check size={16} aria-hidden="true" />
                <span>{benefit}</span>
              </li>
            ))}
          </ul>
        </section>
      )}

      <section
        aria-labelledby="membership-options-title"
        className="membership-options section-wrap pe-plans ed-container"
        id="membership-options-title"
      >
        <div className="membership-options-heading pe-section-head">
          <div>
            <span className="pe-kicker">Membership options</span>
            <h2>Choose what works for you.</h2>
          </div>
          <p>All plan prices and benefits come directly from the publication.</p>
        </div>

        {plansQuery.isPending && (
          <p className="membership-state pe-state" role="status">
            Loading current membership options…
          </p>
        )}

        {plansQuery.isError && (
          <div className="membership-state membership-state-error pe-state" role="alert">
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
          <p className="membership-state pe-state">
            There are no active membership plans available right now. Please check back later.
          </p>
        )}

        {plansQuery.isSuccess && plansQuery.data.length > 0 && (
          <div className="membership-plan-grid pe-plan-grid">
            {plansQuery.data.map((plan) => {
              const isSelected = requestedPlan === String(plan.id) || requestedPlan === plan.slug
              const isInitializing =
                initializePayment.isPending && initializePayment.variables === plan.id

              return (
                <article
                  aria-labelledby={`membership-plan-${plan.id}`}
                  className={`membership-plan-card pe-plan-panel${isSelected ? ' membership-plan-card-selected' : ''}`}
                  id={`plan-${plan.slug}`}
                  key={plan.id}
                >
                  <span className="pe-kicker">
                    {billingIntervalLabel(plan.billingInterval)} pass
                  </span>
                  <h3 id={`membership-plan-${plan.id}`}>{plan.name}</h3>
                  <p className="membership-plan-price pe-plan-price">
                    <Money amount={plan.price} currency={plan.currency} />
                    <span>Pay once. No auto-renewal.</span>
                  </p>
                  {plan.description && (
                    <p className="membership-plan-description">{plan.description}</p>
                  )}
                  <div className="membership-benefits pe-plan-benefits">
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
                      onClick={() =>
                        rememberLoginIntent(
                          `/membership?plan=${encodeURIComponent(plan.slug)}#plan-${encodeURIComponent(plan.slug)}`,
                          'membership',
                        )
                      }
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
                      <button
                        className="button button-primary"
                        disabled={initializePayment.isPending}
                        onClick={() => void handleJoin(plan)}
                        type="button"
                      >
                        {isInitializing ? 'Preparing secure checkout…' : 'Continue to payment'}
                        {!isInitializing && <ArrowRight size={15} aria-hidden="true" />}
                      </button>
                      <p className="checkout-terms-note">
                        By paying you agree to our <Link to="/terms-of-service">Terms</Link>.
                      </p>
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
          Billing labels describe the plan configuration; automatic recurring renewals are not
          enabled. Membership access is granted only after the server verifies payment. Individual
          article purchases are separate. By paying you agree to our{' '}
          <Link to="/terms-of-service">Terms</Link>.
        </p>

        <div className="pe-gift-box">
          <RedeemCodeBox />
        </div>

        {!user && (
          <aside className="membership-community-teaser pe-community-teaser">
            <span className="pe-kicker">Included with every pass</span>
            <h2>The members&rsquo; community</h2>
            <p>
              Join announcements, the general room, and a private line to the creator. Open to
              members with an active pass.
            </p>
            <Link className="button button-outline" to="/community">
              See the community <ArrowRight size={14} aria-hidden="true" />
            </Link>
          </aside>
        )}
      </section>
    </div>
  )
}

export default MembershipPage
