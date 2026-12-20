import { ArrowRight, LockKeyhole } from 'lucide-react'
import { useEffect, useState } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { Link, useLocation, useNavigate } from 'react-router-dom'
import { ApiError } from '../../auth/apiClient'
import { useAuth } from '../../auth/useAuth'
import { getAuthPath } from '../../auth/returnPath'
import type { ArticleAccessType } from '../articleTypes'
import { usePublicMembershipPlans } from '../../memberships/membershipQueries'
import { useInitializeArticlePurchase } from '../articleQueries'
import * as checkoutNavigation from '../../memberships/paystackCheckout'
import { rewardsApi } from '../../rewards/rewardsApi'

interface ArticleAccessPanelProps {
  articleId: number
  accessType: ArticleAccessType
  price?: string | null
  currency?: string
  accessDurationDays?: number | null
  requiredMembershipPlan?: string | null
}

function ArticleAccessPanel({
  articleId,
  price,
  accessDurationDays,
  requiredMembershipPlan,
}: ArticleAccessPanelProps) {
  const { user } = useAuth()
  const location = useLocation()
  const navigate = useNavigate()
  const initializePayment = useInitializeArticlePurchase()
  const plansQuery = usePublicMembershipPlans()
  const [checkoutError, setCheckoutError] = useState('')
  const [termsAccepted, setTermsAccepted] = useState(false)
  const [creditBalance, setCreditBalance] = useState(0)
  const [creditError, setCreditError] = useState('')
  const [usingCredit, setUsingCredit] = useState(false)
  const queryClient = useQueryClient()
  const returnTo = `${location.pathname}${location.search}#article-content`
  const membershipPath = requiredMembershipPlan
    ? `/membership?plan=${encodeURIComponent(requiredMembershipPlan)}#plan-${encodeURIComponent(requiredMembershipPlan)}`
    : '/membership'

  useEffect(() => {
    if (user?.role !== 'READER') return
    let active = true
    rewardsApi
      .myRewards()
      .then((value) => {
        if (active) setCreditBalance(value.credit_balance)
      })
      .catch(() => {})
    return () => {
      active = false
    }
  }, [user])

  async function handleUseCredit() {
    setCreditError('')
    setUsingCredit(true)
    try {
      await rewardsApi.useCredit(articleId)
      setCreditBalance((current) => Math.max(0, current - 1))
      await queryClient.invalidateQueries()
    } catch (error) {
      setCreditError(error instanceof ApiError ? error.message : 'The credit could not be used right now.')
    } finally {
      setUsingCredit(false)
    }
  }

  const plan = plansQuery.data?.[0]
  const planLabel = accessDurationDays
    ? `${accessDurationDays}-DAY ACCESS`
    : 'ONE-TIME PURCHASE'
  const articlePriceText = price ? `KES ${Math.round(Number(price))}` : ''
  const articleDurationText = accessDurationDays
    ? `${accessDurationDays} days`
    : 'lifetime'
  const planPriceText = plan ? `KES ${Math.round(Number(plan.price))}` : ''
  const planDurationText = plan ? `${plan.durationDays ?? 30} days` : '30 days'

  async function handlePurchase() {
    if (user?.role !== 'READER') return
    setCheckoutError('')
    if (!termsAccepted) {
      setCheckoutError('Please accept the no-refunds policy to continue.')
      return
    }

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

  const supportsArticlePurchase = Boolean(price)

  return (
    <section aria-labelledby="article-access-title" className="article-paywall">
      <div className="article-paywall-icon" aria-hidden="true">
        <LockKeyhole size={19} />
      </div>
      <span className="eyebrow">{planLabel}</span>
      <h2 id="article-access-title">This article requires individual access</h2>
      <p>Buy this article or get all-access to every paid story.</p>
      <div className="article-paywall-actions">
        {user?.role === 'READER' && creditBalance > 0 && (
          <button
            className="button button-primary"
            disabled={usingCredit}
            onClick={() => void handleUseCredit()}
            type="button"
          >
            {usingCredit ? 'Unlocking…' : `Use a credit (${creditBalance} available)`}
          </button>
        )}
        {creditError && <p className="article-access-error" role="alert">{creditError}</p>}
        {user?.role === 'READER' && supportsArticlePurchase && price && (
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
        )}
        {user?.role === 'READER' && supportsArticlePurchase && price && (
          <button
            className="button button-primary"
            disabled={initializePayment.isPending || !termsAccepted}
            onClick={() => void handlePurchase()}
            type="button"
          >
            {initializePayment.isPending
              ? 'Preparing secure checkout…'
              : `Buy this article: ${articlePriceText} for ${articleDurationText}`}
            <ArrowRight size={15} aria-hidden="true" />
          </button>
        )}
        {!user && (
          <Link
            className="button button-primary"
            to={getAuthPath('/login', returnTo)}
          >
            Log in to continue <ArrowRight size={15} aria-hidden="true" />
          </Link>
        )}
        <Link className="button button-outline" to={membershipPath}>
          {planPriceText
            ? `Or get all-access: ${planPriceText} for ${planDurationText}`
            : 'Or get all-access'}
          <ArrowRight size={15} aria-hidden="true" />
        </Link>
      </div>
      {checkoutError && (
        <p className="article-access-error" role="alert">
          {checkoutError}
        </p>
      )}
    </section>
  )
}

export default ArticleAccessPanel
