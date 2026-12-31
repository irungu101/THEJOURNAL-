import { rememberLoginIntent } from '../../auth/postLoginRedirect'
import { ArrowRight } from 'lucide-react'
import { useEffect, useState } from 'react'
import type { ReactNode } from 'react'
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

function humaniseDays(days: number): string {
  if (days >= 365 && days % 365 === 0) {
    const years = days / 365
    return `${years} year${years === 1 ? '' : 's'}`
  }
  if (days >= 30 && days % 30 === 0) {
    const months = days / 30
    return `${months} month${months === 1 ? '' : 's'}`
  }
  if (days >= 7 && days % 7 === 0) {
    const weeks = days / 7
    return `${weeks} week${weeks === 1 ? '' : 's'}`
  }
  return `${days} day${days === 1 ? '' : 's'}`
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
  const isReader = user?.role === 'READER'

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

  const activePlans = (plansQuery.data ?? []).filter(
    (item) => item.isActive !== false && Number(item.price) > 0,
  )
  const plan = activePlans.reduce<(typeof activePlans)[number] | undefined>(
    (cheapest, item) =>
      !cheapest || Number(item.price) < Number(cheapest.price) ? item : cheapest,
    undefined,
  )
  const supportsArticlePurchase = Boolean(price && Number(price) > 0)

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

  function loginControl(label: string, className: string, withArrow = false) {
    return (
      <Link
        className={className}
        onClick={() => rememberLoginIntent(returnTo, 'paywall')}
        to={getAuthPath('/login', returnTo)}
      >
        {label}
        {withArrow && <ArrowRight aria-hidden="true" size={15} />}
      </Link>
    )
  }

  let cardOne: ReactNode = null
  let cardTwo: ReactNode = null

  if (supportsArticlePurchase && price) {
    cardOne = (
      <article className="article-access-card">
        <h3 className="article-access-card-title">This story</h3>
        <p className="article-access-card-price">
          <Money amount={price} currency={currency} />
        </p>
        <p className="article-access-card-detail">
          {accessDurationDays ? `${accessDurationDays} days of access` : 'Lifetime access'}
        </p>
        <div className="article-access-card-action">
          {isReader ? (
            <button
              className="button button-primary"
              disabled={initializePayment.isPending}
              onClick={() => void handlePurchase()}
              type="button"
            >
              {initializePayment.isPending ? 'Preparing secure checkout…' : 'Buy this story'}
            </button>
          ) : !user ? (
            loginControl('Log in to buy', 'button button-primary')
          ) : null}
        </div>
      </article>
    )
  }

  if (plan) {
    const planDays = plan.durationDays ?? 30
    cardTwo = (
      <article className="article-access-card">
        <h3 className="article-access-card-title">All stories</h3>
        <p className="article-access-card-price">
          <Money amount={plan.price} currency={plan.currency || currency} />
        </p>
        <p className="article-access-card-detail">
          {humaniseDays(planDays)}, every paid story and the community
        </p>
        <div className="article-access-card-action">
          {!user ? (
            loginControl('Log in to buy', 'button button-secondary')
          ) : isReader ? (
            <Link className="button button-secondary" to={membershipPath}>
              Get all-access
            </Link>
          ) : null}
        </div>
      </article>
    )
  }

  const hasCards = Boolean(cardOne || cardTwo)

  return (
    <section aria-labelledby="article-access-title" className="article-access-panel">
      <h2 id="article-access-title">Finish this essay with a membership</h2>
      <p className="article-access-intro">
        This story is for readers who have unlocked it.
      </p>
      {plansQuery.isLoading ? (
        <p className="article-access-note" role="status">
          Checking all-access options…
        </p>
      ) : plansQuery.isError ? (
        <p className="article-access-note">
          All-access options could not be loaded right now.
        </p>
      ) : null}
      {hasCards && (
        <div className="article-access-grid" data-single={cardOne && cardTwo ? undefined : 'true'}>
          {cardOne}
          {cardTwo}
        </div>
      )}
      {isReader && creditBalance > 0 && (
        <div className="article-access-credit">
          <button
            className="button button-text"
            disabled={usingCredit}
            onClick={() => void handleUseCredit()}
            type="button"
          >
            {usingCredit ? 'Unlocking…' : `Use a free article (${creditBalance} left)`}
          </button>
          {creditError && (
            <p className="article-access-error" role="alert">
              {creditError}
            </p>
          )}
        </div>
      )}
      {checkoutError && (
        <p className="article-access-error" role="alert">
          {checkoutError}
        </p>
      )}
      {hasCards && (
        <p className="article-access-terms">
          By paying you agree to our <Link to="/terms-of-service">Terms</Link>.
        </p>
      )}
    </section>
  )
}

export default ArticleAccessPanel
