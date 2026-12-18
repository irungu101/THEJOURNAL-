import { ArrowRight, LockKeyhole } from 'lucide-react'
import { useState } from 'react'
import { Link, useLocation, useNavigate } from 'react-router-dom'
import { ApiError } from '../../auth/apiClient'
import { useAuth } from '../../auth/useAuth'
import { getAuthPath } from '../../auth/returnPath'
import type { ArticleAccessType } from '../articleTypes'
import { formatMembershipAmount } from '../../memberships/membershipUtils'
import { useInitializeArticlePurchase } from '../articleQueries'
import * as checkoutNavigation from '../../memberships/paystackCheckout'

interface ArticleAccessPanelProps {
  articleId: number
  accessType: ArticleAccessType
  price?: string | null
  currency?: string
  requiredMembershipPlan?: string | null
}

function ArticleAccessPanel({
  articleId,
  accessType,
  price,
  currency = 'USD',
  requiredMembershipPlan,
}: ArticleAccessPanelProps) {
  const { user } = useAuth()
  const location = useLocation()
  const navigate = useNavigate()
  const initializePayment = useInitializeArticlePurchase()
  const [checkoutError, setCheckoutError] = useState('')
  const returnTo = `${location.pathname}${location.search}#article-content`
  const membershipPath = requiredMembershipPlan
    ? `/membership?plan=${encodeURIComponent(requiredMembershipPlan)}#plan-${encodeURIComponent(requiredMembershipPlan)}`
    : '/membership'

  let title = 'Continue reading'
  let description = 'The publication has made only a preview available.'

  switch (accessType) {
    case 'REGISTERED':
      title = 'Continue with a reader account'
      description =
        'Log in or create a reader account to continue reading. No payment is required.'
      break
    case 'METERED_PREVIEW':
      title = 'The story continues'
      description =
        'You have reached the published preview. A qualifying membership or individual article purchase can provide full access, as confirmed by the publication.'
      break
    case 'ONE_TIME_PURCHASE':
      title = 'This article requires individual access'
      description =
        'Buy one-time access through the publication’s secure checkout. You get the full article in your reader account. No subscription is needed.'
      break
    case 'MEMBERS_ONLY':
      title = 'For members'
      description =
        'A qualifying publication membership is required to read the full article.'
      break
    case 'MEMBER_OR_PURCHASE':
      title = 'Choose how to continue'
      description =
        'Become a qualifying member for ongoing access, or buy one-time access to this article. The server confirms your access after payment.'
      break
  }

  async function handlePurchase() {
    if (user?.role !== 'READER') return
    setCheckoutError('')

    try {
      const initialization = await initializePayment.mutateAsync(articleId)
      if (initialization.status === 'pending') {
        navigate(
          `/article-payment/return?reference=${encodeURIComponent(initialization.reference)}`,
        )
        return
      }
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
      setCheckoutError(
        error instanceof ApiError
          ? error.message
          : 'Checkout is temporarily unavailable. Please try again.',
      )
    }
  }

  const supportsArticlePurchase = (
    accessType === 'METERED_PREVIEW'
    || accessType === 'ONE_TIME_PURCHASE'
    || accessType === 'MEMBER_OR_PURCHASE'
  )

  return (
    <section aria-labelledby="article-access-title" className="article-paywall">
      <div className="article-paywall-icon" aria-hidden="true">
        <LockKeyhole size={19} />
      </div>
      <span className="eyebrow">{accessType.split('_').join(' ')}</span>
      <h2 id="article-access-title">{title}</h2>
      <p>{description}</p>
      {price && (
        <p className="article-access-price">
          Individual article price: <strong>{formatMembershipAmount(price, currency)}</strong>
        </p>
      )}
      <div className="article-paywall-actions">
        {user?.role === 'READER'
          && supportsArticlePurchase
          && price
          && (
            <button
              className="button button-primary"
              disabled={initializePayment.isPending}
              onClick={() => void handlePurchase()}
              type="button"
            >
              {initializePayment.isPending
                ? 'Preparing secure checkout…'
                : 'Purchase article'}
              <ArrowRight size={15} aria-hidden="true" />
            </button>
          )}
        {!user && accessType === 'REGISTERED' && (
          <Link
            className="button button-primary"
            to={getAuthPath('/login', returnTo)}
          >
            Log in or create an account <ArrowRight size={15} aria-hidden="true" />
          </Link>
        )}
        {!user && accessType !== 'REGISTERED' && (
          <Link
            className={
              supportsArticlePurchase ? 'button button-primary' : 'button button-outline'
            }
            to={getAuthPath('/login', returnTo)}
          >
            Log in to check your access
          </Link>
        )}
        {accessType !== 'REGISTERED'
          && accessType !== 'ONE_TIME_PURCHASE'
          && (
            <Link className="button button-primary" to={membershipPath}>
              Explore membership <ArrowRight size={15} aria-hidden="true" />
            </Link>
          )}
      </div>
      {checkoutError && (
        <p className="article-access-error" role="alert">
          {checkoutError}
        </p>
      )}
      <p className="article-access-note">
        The publication’s article service determines access. This page never
        unlocks content based on a browser-side payment or membership claim.
      </p>
    </section>
  )
}

export default ArticleAccessPanel
