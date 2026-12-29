import { rememberLoginIntent } from '../../auth/postLoginRedirect'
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
import Money from '../../../components/common/Money'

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
  currency,
  accessDurationDays,
  requiredMembershipPlan,
}: ArticleAccessPanelProps) {
  const { user } = useAuth()
  const location = useLocation()
  const navigate = useNavigate()
  const initializePayment = useInitializeArticlePurchase()
  const plansQuery = usePublicMembershipPlans()
  const [checkoutError, setCheckoutError] = useState('')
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
      <h2 id="article-access-title">Unlock this story</h2>
      <p>Buy this story on its own, or get all-access to every paid story.</p>
      {price && Number(price) > 0 && (
        <p className="article-paywall-price">
          Story price: <Money amount={price} currency={currency} />
        </p>
      )}
      <div className="article-paywall-actions">
        {user?.role === 'READER' && creditBalance > 0 && (
          <button
            className="button button-primary"
            disabled={usingCredit}
            onClick={() => void handleUseCredit()}
            type="button"
          >
            {usingCredit ? 'Unlocking…' : `Use a free article (${creditBalance} left)`}
          </button>
        )}
        {creditError && <p className="article-access-error" role="alert">{creditError}</p>}
        {user?.role === 'READER' && supportsArticlePurchase && price && (
          <button
            className="button button-primary"
            disabled={initializePayment.isPending}
            onClick={() => void handlePurchase()}
            type="button"
          >
            {initializePayment.isPending
              ? 'Preparing secure checkout…'
              : `Buy this article: ${articlePriceText} for ${articleDurationText}`}
            <ArrowRight size={15} aria-hidden="true" />
          </button>
        )}
        {user?.role === 'READER' && supportsArticlePurchase && price && (
          <p className="checkout-terms-note">
            By paying you agree to our <Link to="/terms-of-service">Terms</Link>.
          </p>
        )}
        {!user && (
          <Link
            className="button button-primary"
            onClick={() => rememberLoginIntent(returnTo, 'paywall')}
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