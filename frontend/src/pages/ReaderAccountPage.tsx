import {
  ArrowRight,
  Bell,
  BookOpen,
  ChevronLeft,
  ChevronRight,
  CreditCard,
  Gift,
  Home,
  LogOut,
  MoreHorizontal,
  Package,
  Settings,
  Ticket,
  UsersRound,
  X,
} from 'lucide-react'
import type { LucideIcon } from 'lucide-react'
import { useEffect, useMemo, useRef, useState } from 'react'
import type { FormEvent } from 'react'
import { Link, Navigate, useNavigate, useSearchParams } from 'react-router-dom'
import { Button, FormField, Input } from '../components/ui/StudioForm'
import { Card, CardGrid, PageContainer, PageHeader } from '../components/ui/Layout'
import { ApiError } from '../features/auth/apiClient'
import { changePassword, updateDisplayName } from '../features/auth/authApi'
import { useAuth } from '../features/auth/useAuth'
import { usePageMeta } from '../hooks/usePageMeta'
import {
  useReaderEntitlements,
  useReaderMemberships,
  useReaderPurchases,
  useReaderTransactions,
} from '../features/memberships/membershipQueries'
import {
  formatMembershipAmount,
  formatMembershipDate,
  membershipStatusLabel,
} from '../features/memberships/membershipUtils'
import type {
  ReaderArticlePurchase,
  ReaderMembership,
  ReaderPaymentTransaction,
} from '../features/memberships/membershipTypes'
import { useReaderProductOrders } from '../features/products/productQueries'
import { useReaderTicketOrders } from '../features/events/eventQueries'
import { communityApi } from '../features/community/communityApi'
import { rewardsApi } from '../features/rewards/rewardsApi'
import type { MyRewards } from '../features/rewards/rewardsApi'
import { RewardsPanel } from '../features/rewards/RewardsPanel'
import { useSiteSettings } from '../features/site/SiteSettingsContext'
import './MembershipExperience.css'
import './AccountNavigation.css'
import './VerificationPages.css'

function errorMessage(error: unknown) {
  return error instanceof ApiError
    ? error.message
    : 'This account information is temporarily unavailable.'
}

function daysLeft(periodEnd: string | null): number | null {
  if (!periodEnd) return null
  const end = new Date(periodEnd).getTime()
  if (Number.isNaN(end)) return null
  return Math.max(0, Math.ceil((end - Date.now()) / (24 * 60 * 60 * 1000)))
}

function passProgress(membership: ReaderMembership): number {
  const total = (membership.plan.durationDays ?? 30) * 24 * 60 * 60 * 1000
  const start = membership.periodStart
    ? new Date(membership.periodStart).getTime()
    : Date.now()
  const end = membership.periodEnd ? new Date(membership.periodEnd).getTime() : Date.now()
  if (!Number.isFinite(start) || !Number.isFinite(end) || end <= start) return 0
  const elapsed = Date.now() - start
  const percent = Math.min(100, Math.max(0, (elapsed / Math.max(total, end - start)) * 100))
  return Math.round(percent)
}

function initialsFor(name: string): string {
  const parts = name.trim().replace(/^@/, '').split(/[\s._-]+/).filter(Boolean)
  if (parts.length === 0) return 'R'
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase()
  return `${parts[0][0]}${parts[1][0]}`.toUpperCase()
}

function QueryError({ error, onRetry }: { error: unknown; onRetry: () => void }) {
  return (
    <div className="reader-query-error" role="alert">
      <p>{errorMessage(error)}</p>
      <button className="button button-outline" onClick={onRetry} type="button">
        Try again
      </button>
    </div>
  )
}

function Skeleton({ label = 'Loading…' }: { label?: string }) {
  return (
    <div className="account-skeleton" role="status">
      <span className="sr-only">{label}</span>
      <span className="account-skeleton-line" />
      <span className="account-skeleton-line is-short" />
      <span className="account-skeleton-line" />
    </div>
  )
}

function MembershipCard({ membership }: { membership: ReaderMembership }) {
  const remaining = daysLeft(membership.periodEnd)
  return (
    <article className="reader-record-card">
      <div className="reader-record-heading">
        <div>
          <span className="eyebrow">
            {membership.isComplimentary ? 'Complimentary pass' : 'Membership pass'}
          </span>
          <h3>{membership.plan.name}</h3>
        </div>
        <span
          className={`reader-record-status${membership.isCurrentlyActive ? ' reader-record-status-active' : ''}`}
        >
          {membership.isCurrentlyActive ? 'Active' : membershipStatusLabel(membership.status)}
        </span>
      </div>
      {membership.plan.description && <p>{membership.plan.description}</p>}
      <dl className="reader-record-details">
        <div>
          <dt>Price</dt>
          <dd>
            {formatMembershipAmount(membership.plan.price, membership.plan.currency)}
            {' · '}
            {membership.plan.billingInterval.toLowerCase()}
          </dd>
        </div>
        <div>
          <dt>{membership.isCurrentlyActive ? 'Renews or ends' : 'Period'}</dt>
          <dd>
            {membership.isCurrentlyActive
              ? formatMembershipDate(membership.periodEnd)
              : `${membership.periodStart ? formatMembershipDate(membership.periodStart) : 'Not started'} – ${formatMembershipDate(membership.periodEnd)}`}
          </dd>
        </div>
        {membership.isCurrentlyActive && remaining !== null && (
          <div>
            <dt>Days left</dt>
            <dd>{remaining === 0 ? 'Ends today' : `${remaining} day${remaining === 1 ? '' : 's'}`}</dd>
          </div>
        )}
        <div>
          <dt>Status</dt>
          <dd>{membership.isCurrentlyActive ? 'Active now' : 'Not active right now'}</dd>
        </div>
      </dl>
      {membership.plan.benefits.length > 0 && (
        <ul className="reader-record-benefits">
          {membership.plan.benefits.map((benefit, index) => (
            <li key={`${membership.id}-${index}`}>{benefit}</li>
          ))}
        </ul>
      )}
    </article>
  )
}

const readerTypeLabels: Record<string, string> = {
  MEMBERSHIP_PURCHASE: 'Membership pass',
  ARTICLE_PURCHASE: 'Article purchase',
  PRODUCT_PURCHASE: 'Shop order',
  EVENT_TICKET: 'Event ticket',
  REFUND: 'Reversal',
  OTHER: 'Other payment',
}

const readerStatusHelp: Record<string, string> = {
  PENDING: 'Waiting for Paystack to confirm. Access is granted once it is paid.',
  SUCCESSFUL: 'Paid and confirmed. Your access is active.',
  MISMATCH: 'We are checking this payment before granting access.',
  FAILED: 'This payment did not go through. No money was taken.',
  ABANDONED: 'Checkout was not completed. No money was taken.',
  REFUNDED: 'This payment was reversed.',
}

function transactionDescription(transaction: ReaderPaymentTransaction) {
  if (transaction.relatedMembershipPlan) return `Membership: ${transaction.relatedMembershipPlan.name}`
  if (transaction.relatedPurchaseId) return `Article purchase #${transaction.relatedPurchaseId}`
  if (transaction.relatedArticleId) return `Article #${transaction.relatedArticleId}`
  return (
    readerTypeLabels[transaction.transactionType] ??
    transaction.transactionType.toLowerCase().replaceAll('_', ' ')
  )
}

function transactionStatusLabel(status: string) {
  if (status === 'PENDING') return 'Confirming'
  if (status === 'SUCCESSFUL') return 'Paid'
  if (status === 'MISMATCH') return 'Held for review'
  if (status === 'ABANDONED') return 'Abandoned'
  if (status === 'REFUNDED') return 'Reversed'
  return status.charAt(0) + status.slice(1).toLowerCase()
}

function TransactionCard({ transaction }: { transaction: ReaderPaymentTransaction }) {
  const statusHelp = readerStatusHelp[transaction.status]
  return (
    <article className="reader-record-card reader-transaction-card">
      <div className="reader-record-heading">
        <div>
          <span className="eyebrow">{transactionDescription(transaction)}</span>
          <h3>{formatMembershipAmount(transaction.amount, transaction.currency)}</h3>
        </div>
        <span
          className={`reader-record-status is-${transaction.status.toLowerCase()}`}
          title={statusHelp}
        >
          {transactionStatusLabel(transaction.status)}
        </span>
      </div>
      {statusHelp && <p className="reader-payment-help">{statusHelp}</p>}
      <dl className="reader-record-details">
        <div>
          <dt>Receipt reference</dt>
          <dd>
            <code>{transaction.internalReference}</code>
          </dd>
        </div>
        <div>
          <dt>Started</dt>
          <dd>{formatMembershipDate(transaction.createdAt)}</dd>
        </div>
        {transaction.confirmedAt && (
          <div>
            <dt>Confirmed</dt>
            <dd>{formatMembershipDate(transaction.confirmedAt)}</dd>
          </div>
        )}
        {transaction.refundedAt && (
          <div>
            <dt>Reversed</dt>
            <dd>{formatMembershipDate(transaction.refundedAt)}</dd>
          </div>
        )}
      </dl>
    </article>
  )
}

function PurchaseCard({ purchase }: { purchase: ReaderArticlePurchase }) {
  return (
    <article className="reader-record-card">
      <div className="reader-record-heading">
        <div>
          <span className="eyebrow">Article</span>
          <h3>
            <Link className="text-link" to={`/articles/${encodeURIComponent(purchase.articleSlug)}`}>
              {purchase.articleTitle}
            </Link>
          </h3>
        </div>
        <span className="reader-record-status">{membershipStatusLabel(purchase.status)}</span>
      </div>
      <dl className="reader-record-details">
        <div>
          <dt>Amount</dt>
          <dd>{formatMembershipAmount(purchase.amount, purchase.currency)}</dd>
        </div>
        <div>
          <dt>Bought</dt>
          <dd>{formatMembershipDate(purchase.purchasedAt || purchase.createdAt)}</dd>
        </div>
        <div>
          <dt>Access</dt>
          <dd>{purchase.expiresAt ? `Until ${formatMembershipDate(purchase.expiresAt)}` : 'Lifetime'}</dd>
        </div>
        {purchase.isComplimentary && (
          <div>
            <dt>Source</dt>
            <dd>Gift from the publication</dd>
          </div>
        )}
        <div>
          <dt>Reference</dt>
          <dd>
            <code>{purchase.transactionReference}</code>
          </dd>
        </div>
      </dl>
    </article>
  )
}

interface NavTab {
  id: string
  label: string
  shortLabel: string
  icon: LucideIcon
}

const primaryTabs: NavTab[] = [
  { id: 'home', label: 'Home', shortLabel: 'Home', icon: Home },
  { id: 'library', label: 'My library', shortLabel: 'Library', icon: BookOpen },
  { id: 'pass', label: 'My pass', shortLabel: 'Pass', icon: CreditCard },
  { id: 'rewards', label: 'My rewards', shortLabel: 'Rewards', icon: Gift },
]

const moreTabIds = ['orders', 'tickets', 'payments', 'settings']

function ReaderAccountPage() {
  usePageMeta('Your account — The Journal', 'Your library, pass, rewards, orders and account settings.')
  const { chooseUsername, logout, retrySession, user } = useAuth()
  const { eventsEnabled, shopEnabled } = useSiteSettings()
  const navigate = useNavigate()
  const [searchParams, setSearchParams] = useSearchParams()
  const requestedTab = searchParams.get('tab') ?? 'home'
  const ordersTabId = shopEnabled ? 'orders' : 'tickets'
  const hasOrdersOrTickets = shopEnabled || eventsEnabled
  const allowedTabs = useMemo(() => {
    const tabs = ['home', 'library', 'pass', 'rewards', 'payments', 'settings']
    if (shopEnabled) tabs.push('orders')
    if (eventsEnabled) tabs.push('tickets')
    return tabs
  }, [eventsEnabled, shopEnabled])
  const activeTab = allowedTabs.includes(requestedTab) ? requestedTab : 'home'
  const [moreOpen, setMoreOpen] = useState(false)
  const scrollMemory = useRef<Record<string, number>>({})
  const previousTab = useRef(activeTab)
  const [logoutError, setLogoutError] = useState('')
  const [membershipPage, setMembershipPage] = useState(1)
  const [purchasePage, setPurchasePage] = useState(1)
  const [transactionPage, setTransactionPage] = useState(1)
  const [productOrderPage, setProductOrderPage] = useState(1)
  const [ticketOrderPage, setTicketOrderPage] = useState(1)
  const [rewardsSummary, setRewardsSummary] = useState<MyRewards | null>(null)
  const [communityUnread, setCommunityUnread] = useState<number | null>(null)

  // Settings form state
  const [usernameInput, setUsernameInput] = useState(user?.username ?? '')
  const [usernameMessage, setUsernameMessage] = useState('')
  const [usernameError, setUsernameError] = useState('')
  const [nameInput, setNameInput] = useState(user?.displayName ?? '')
  const [nameMessage, setNameMessage] = useState('')
  const [nameError, setNameError] = useState('')
  const [currentPassword, setCurrentPassword] = useState('')
  const [newPassword, setNewPassword] = useState('')
  const [confirmPassword, setConfirmPassword] = useState('')
  const [passwordMessage, setPasswordMessage] = useState('')
  const [passwordError, setPasswordError] = useState('')
  const [saving, setSaving] = useState('')

  const readerId = user?.role === 'READER' ? user.id : undefined
  const membershipsQuery = useReaderMemberships(readerId, membershipPage)
  const purchasesQuery = useReaderPurchases(readerId, purchasePage)
  const transactionsQuery = useReaderTransactions(readerId, transactionPage)
  const entitlementsQuery = useReaderEntitlements(readerId)
  const productOrdersQuery = useReaderProductOrders(shopEnabled ? readerId : undefined, productOrderPage)
  const ticketOrdersQuery = useReaderTicketOrders(eventsEnabled ? readerId : undefined, ticketOrderPage)
  const activeEntitlementCount =
    entitlementsQuery.data?.results.filter(
      (entitlement) => entitlement.status === 'ACTIVE' && entitlement.isActiveAt,
    ).length ?? 0
  const activeMembership =
    membershipsQuery.data?.results.find((membership) => membership.isCurrentlyActive) ?? null
  const passDaysLeft = activeMembership ? daysLeft(activeMembership.periodEnd) : null
  const moreActive = moreTabIds.includes(activeTab) || activeTab === 'orders' || activeTab === 'tickets'

  useEffect(() => {
    if (!readerId) return
    let active = true
    rewardsApi
      .myRewards()
      .then((value) => {
        if (active) setRewardsSummary(value)
      })
      .catch(() => {
        if (active) setRewardsSummary(null)
      })
    communityApi
      .getChannels()
      .then((channels) => {
        if (active) {
          setCommunityUnread(channels.reduce((sum, channel) => sum + channel.unreadCount, 0))
        }
      })
      .catch(() => {
        if (active) setCommunityUnread(null)
      })
    return () => {
      active = false
    }
  }, [readerId])

  useEffect(() => {
    if (previousTab.current !== activeTab) {
      scrollMemory.current[previousTab.current] = window.scrollY
      previousTab.current = activeTab
      const target = scrollMemory.current[activeTab] ?? 0
      window.requestAnimationFrame(() =>
        window.scrollTo({ top: target, behavior: 'instant' as ScrollBehavior }),
      )
    }
  }, [activeTab])

  useEffect(() => {
    document.body.classList.add('has-bottom-tabbar')
    return () => document.body.classList.remove('has-bottom-tabbar')
  }, [])

  function selectTab(tabId: string) {
    setMoreOpen(false)
    if (tabId === activeTab) return
    scrollMemory.current[activeTab] = window.scrollY
    setSearchParams({ tab: tabId })
  }

  async function handleLogout() {
    setLogoutError('')
    try {
      await logout(() => navigate('/', { replace: true, flushSync: true }))
    } catch (error) {
      if (error instanceof ApiError) setLogoutError(error.message)
      else throw error
    }
  }

  async function handleUsernameSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setUsernameError('')
    setUsernameMessage('')
    if (!usernameInput.trim()) {
      setUsernameError('Choose a username.')
      return
    }
    if (!chooseUsername) return
    setSaving('username')
    try {
      await chooseUsername(usernameInput.trim())
      setUsernameMessage('Your username has been updated.')
    } catch (error) {
      if (error instanceof ApiError) {
        setUsernameError(error.fieldErrors.username ?? error.message)
      } else {
        setUsernameError('Your username could not be updated right now.')
      }
    } finally {
      setSaving('')
    }
  }

  async function handleNameSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setNameError('')
    setNameMessage('')
    if (!nameInput.trim()) {
      setNameError('Enter your name.')
      return
    }
    setSaving('name')
    try {
      await updateDisplayName(nameInput.trim())
      await retrySession()
      setNameMessage('Your name has been updated.')
    } catch (error) {
      if (error instanceof ApiError) {
        setNameError(error.fieldErrors.display_name ?? error.message)
      } else {
        setNameError('Your name could not be updated right now.')
      }
    } finally {
      setSaving('')
    }
  }

  async function handlePasswordSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setPasswordError('')
    setPasswordMessage('')
    if (!currentPassword || !newPassword || !confirmPassword) {
      setPasswordError('Fill in all three password fields.')
      return
    }
    if (newPassword !== confirmPassword) {
      setPasswordError('The two new passwords do not match.')
      return
    }
    setSaving('password')
    try {
      const result = await changePassword(currentPassword, newPassword, confirmPassword)
      setPasswordMessage(result.detail || 'Your password has been updated.')
      setCurrentPassword('')
      setNewPassword('')
      setConfirmPassword('')
    } catch (error) {
      if (error instanceof ApiError) {
        const message =
          error.fieldErrors.current_password ??
          error.fieldErrors.new_password ??
          error.fieldErrors.new_password_confirmation ??
          error.message
        setPasswordError(Array.isArray(message) ? message[0] : message)
      } else {
        setPasswordError('Your password could not be updated right now.')
      }
    } finally {
      setSaving('')
    }
  }

  if (!user) return <Navigate replace to="/login" />

  if (user.role !== 'READER') {
    return (
      <section className="account-page membership-return-page">
        <div className="membership-return-panel">
          <h1>Reader account only</h1>
          <p>Memberships and article purchases are available from a reader account.</p>
          <Link className="text-link" to="/">
            Return to the journal
          </Link>
        </div>
      </section>
    )
  }

  const displayHandle = user.username ? `@${user.username}` : user.displayName
  const displayName = user.displayName.trim() || user.username || 'Reader'

  const sidebarItems: Array<{ id: string; label: string; icon: LucideIcon }> = [
    { id: 'home', label: 'Home', icon: Home },
    { id: 'library', label: 'My library', icon: BookOpen },
    { id: 'pass', label: 'My pass', icon: CreditCard },
  ]
  if (hasOrdersOrTickets) {
    sidebarItems.push({ id: ordersTabId, label: 'Orders and tickets', icon: Package })
  }
  sidebarItems.push(
    { id: 'rewards', label: 'My rewards', icon: Gift },
    { id: 'payments', label: 'Payments', icon: CreditCard },
    { id: 'settings', label: 'Settings', icon: Settings },
  )

  const moreItems: Array<{ id: string; label: string; icon: LucideIcon; link?: string; onClick?: () => void }> = []
  if (shopEnabled) moreItems.push({ id: 'orders', label: 'My orders', icon: Package })
  if (eventsEnabled) moreItems.push({ id: 'tickets', label: 'My tickets', icon: Ticket })
  moreItems.push({ id: 'payments', label: 'My payments', icon: CreditCard })
  moreItems.push({ id: 'notifications', label: 'Notifications', icon: Bell, link: '/notifications' })
  moreItems.push({ id: 'settings', label: 'Account settings', icon: Settings })
  moreItems.push({ id: 'logout', label: 'Log out', icon: LogOut, onClick: () => void handleLogout() })

  const latestUnlocked = (purchasesQuery.data?.results ?? []).slice(0, 3)
  const passPercent = activeMembership ? passProgress(activeMembership) : null
  const nextStep =
    membershipsQuery.isSuccess && !activeMembership
      ? {
          text: 'You do not have a pass yet. A pass opens every story and the community.',
          label: 'See membership',
          to: '/membership',
        }
      : user.needsUsernameConfirmation
        ? {
            text: 'Choose your username so other readers can find you.',
            label: 'Choose username',
            to: '/choose-username',
          }
        : (communityUnread ?? 0) > 0
          ? {
              text: `You have ${communityUnread} unread ${communityUnread === 1 ? 'message' : 'messages'} in the community.`,
              label: 'Open chat',
              to: '/community',
            }
          : null

  const primaryHomeAction = activeMembership
    ? { label: 'Renew', to: '/membership' }
    : { label: 'Become a member', to: '/membership' }

  const statusChip = activeMembership
    ? `Member · ${passDaysLeft === null ? 'Active' : passDaysLeft === 0 ? 'Ends today' : `${passDaysLeft} day${passDaysLeft === 1 ? '' : 's'} left`}`
    : 'Reader'

  return (
    <section aria-labelledby="reader-account-title" className="account-page reader-account-page">
      <PageContainer className="account-shell">
        <aside className="account-sidebar">
          <span className="account-sidebar-label">My account</span>
          <nav aria-label="Account navigation" className="account-sidebar-nav">
            {sidebarItems.map((item) => {
              const Icon = item.icon
              const isActive =
                activeTab === item.id || (item.label === 'Orders and tickets' && hasOrdersOrTickets && moreActive)
              return (
                <button
                  aria-current={isActive ? 'page' : undefined}
                  className={`account-sidebar-item${isActive ? ' is-active' : ''}`}
                  key={item.id}
                  onClick={() => selectTab(item.id)}
                  type="button"
                >
                  <Icon aria-hidden="true" size={18} />
                  <span>{item.label}</span>
                </button>
              )
            })}
          </nav>
        </aside>

        <div className="account-main">
          {logoutError && (
            <p className="account-notice" role="alert">
              {logoutError}
            </p>
          )}

          <div className="reader-account-sections">
            {/* Home */}
            <section
              aria-labelledby="account-home-title"
              className="account-panel account-home-panel"
              hidden={activeTab !== 'home'}
              id="account-home"
            >
              <div className="account-home-hero">
                <span aria-hidden="true" className="account-avatar">
                  {initialsFor(displayName)}
                </span>
                <div className="account-home-hero-copy">
                  <h1
                    className="account-home-heading"
                    id="reader-account-title"
                    title={`Welcome back, ${displayHandle}`}
                  >
                    Welcome back, {displayHandle}
                  </h1>
                  <span className="account-status-chip">{statusChip}</span>
                </div>
                <Link className="button button-primary account-home-primary" to={primaryHomeAction.to}>
                  {primaryHomeAction.label} <ArrowRight size={14} aria-hidden="true" />
                </Link>
              </div>

              {nextStep && (
                <div className="account-next-step" role="status">
                  <p>{nextStep.text}</p>
                  <Link className="button button-outline" to={nextStep.to}>
                    {nextStep.label} <ArrowRight size={14} aria-hidden="true" />
                  </Link>
                </div>
              )}

              <h2 className="sr-only">Overview</h2>
              <CardGrid className="account-home-cards">
                <Card className="account-home-card">
                  <span className="account-home-icon" aria-hidden="true">
                    <BookOpen size={22} />
                  </span>
                  <h2>My library</h2>
                  <p className="account-home-stat">
                    {purchasesQuery.data
                      ? purchasesQuery.data.count > 0
                        ? `${purchasesQuery.data.count} article${purchasesQuery.data.count === 1 ? '' : 's'} unlocked.`
                        : 'Stories you buy will appear here.'
                      : 'Loading your library…'}
                  </p>
                  {latestUnlocked.length > 0 && (
                    <ul className="account-mini-thumbs" aria-label="Latest unlocked articles">
                      {latestUnlocked.map((purchase) => (
                        <li key={purchase.id} title={purchase.articleTitle}>
                          <Link to={`/articles/${encodeURIComponent(purchase.articleSlug)}`}>
                            <BookOpen aria-hidden="true" size={13} />
                            <span>{purchase.articleTitle}</span>
                          </Link>
                        </li>
                      ))}
                    </ul>
                  )}
                  <button className="button button-outline" onClick={() => selectTab('library')} type="button">
                    Open library <ArrowRight size={14} aria-hidden="true" />
                  </button>
                </Card>

                <Card className="account-home-card is-pass">
                  <span className="account-home-icon" aria-hidden="true">
                    <CreditCard size={22} />
                  </span>
                  <h2>My pass</h2>
                  {activeMembership ? (
                    <>
                      <p className="account-home-card-strong">{activeMembership.plan.name} · Active</p>
                      <p className="account-home-stat">
                        {passDaysLeft === null
                          ? 'Your pass is active.'
                          : passDaysLeft === 0
                            ? 'Your pass ends today.'
                            : `${passDaysLeft} day${passDaysLeft === 1 ? '' : 's'} remaining.`}
                      </p>
                      {passPercent !== null && (
                        <div
                          aria-label={`Pass ${passPercent}% used`}
                          aria-valuemax={100}
                          aria-valuemin={0}
                          aria-valuenow={passPercent}
                          className="account-progress"
                          role="progressbar"
                        >
                          <span style={{ width: `${passPercent}%` }} />
                        </div>
                      )}
                      <div className="account-home-actions">
                        <Link className="button button-primary" to="/membership">
                          Renew <ArrowRight size={14} aria-hidden="true" />
                        </Link>
                        <button className="button button-outline" onClick={() => selectTab('pass')} type="button">
                          View pass
                        </button>
                      </div>
                    </>
                  ) : (
                    <>
                      <p className="account-home-stat">No active pass yet.</p>
                      <Link className="button button-primary" to="/membership">
                        Become a member <ArrowRight size={14} aria-hidden="true" />
                      </Link>
                    </>
                  )}
                </Card>

                {hasOrdersOrTickets && (
                  <Card className="account-home-card">
                    <span className="account-home-icon" aria-hidden="true">
                      <Package size={22} />
                    </span>
                    <h2>My orders and tickets</h2>
                    <p className="account-home-stat">
                      {[
                        shopEnabled
                          ? productOrdersQuery.data
                            ? `${productOrdersQuery.data.count} shop order${productOrdersQuery.data.count === 1 ? '' : 's'}`
                            : 'Loading orders…'
                          : '',
                        eventsEnabled
                          ? ticketOrdersQuery.data
                            ? `${ticketOrdersQuery.data.count} event ticket${ticketOrdersQuery.data.count === 1 ? '' : 's'}`
                            : 'Loading tickets…'
                          : '',
                      ]
                        .filter(Boolean)
                        .join(' · ')}
                    </p>
                    <div className="account-home-actions">
                      {shopEnabled && (
                        <button
                          className="button button-outline"
                          onClick={() => selectTab('orders')}
                          type="button"
                        >
                          View orders
                        </button>
                      )}
                      {eventsEnabled && (
                        <button
                          className="button button-outline"
                          onClick={() => selectTab('tickets')}
                          type="button"
                        >
                          View tickets
                        </button>
                      )}
                    </div>
                  </Card>
                )}

                <Card className="account-home-card">
                  <span className="account-home-icon" aria-hidden="true">
                    <Gift size={22} />
                  </span>
                  <h2>My rewards</h2>
                  <p className="account-home-stat">
                    {rewardsSummary
                      ? `${rewardsSummary.pass_days_granted} free day${rewardsSummary.pass_days_granted === 1 ? '' : 's'} · ${rewardsSummary.credit_balance} credit${rewardsSummary.credit_balance === 1 ? '' : 's'}`
                      : 'Pass days, credits and gift codes.'}
                  </p>
                  <button className="button button-outline" onClick={() => selectTab('rewards')} type="button">
                    Open rewards <ArrowRight size={14} aria-hidden="true" />
                  </button>
                </Card>

                <Card className="account-home-card">
                  <span className="account-home-icon" aria-hidden="true">
                    <UsersRound size={22} />
                  </span>
                  <h2>Community</h2>
                  <p className="account-home-stat">
                    {communityUnread && communityUnread > 0
                      ? `${communityUnread} unread message${communityUnread === 1 ? '' : 's'}.`
                      : 'Talk with the creator and other readers.'}
                  </p>
                  <Link className="button button-outline" to="/community">
                    Open chat <ArrowRight size={14} aria-hidden="true" />
                  </Link>
                </Card>

                <Card className="account-home-card">
                  <span className="account-home-icon" aria-hidden="true">
                    <CreditCard size={22} />
                  </span>
                  <h2>Payments and receipts</h2>
                  <p className="account-home-stat">
                    {transactionsQuery.data
                      ? transactionsQuery.data.count > 0
                        ? `${transactionsQuery.data.count} payment record${transactionsQuery.data.count === 1 ? '' : 's'}.`
                        : 'Your receipts will appear here.'
                      : 'Loading payments…'}
                  </p>
                  <button className="button button-outline" onClick={() => selectTab('payments')} type="button">
                    View payments <ArrowRight size={14} aria-hidden="true" />
                  </button>
                </Card>
              </CardGrid>
            </section>

            {/* Library */}
            <section
              aria-labelledby="reader-purchases-title"
              className="account-panel"
              hidden={activeTab !== 'library'}
              id="purchases"
            >
              <PageHeader title="My library" description="Every story you have unlocked, newest first." />
              {purchasesQuery.isPending && <Skeleton label="Loading your library…" />}
              {purchasesQuery.isError && (
                <QueryError error={purchasesQuery.error} onRetry={() => void purchasesQuery.refetch()} />
              )}
              {purchasesQuery.isSuccess && purchasesQuery.data.count === 0 && (
                <div className="reader-empty-state">
                  <p>You have not unlocked any articles yet.</p>
                  <Link className="button button-outline" to="/articles">
                    Read the stories <ArrowRight size={14} aria-hidden="true" />
                  </Link>
                </div>
              )}
              {purchasesQuery.isSuccess && purchasesQuery.data.results.length > 0 && (
                <>
                  <div className="reader-record-list">
                    {purchasesQuery.data.results.map((purchase) => (
                      <PurchaseCard key={purchase.id} purchase={purchase} />
                    ))}
                  </div>
                  <div className="reader-pagination" aria-label="Library pages">
                    <span>Page {purchasePage}</span>
                    <button
                      aria-label="Previous library page"
                      disabled={!purchasesQuery.data.previous}
                      onClick={() => setPurchasePage((page) => Math.max(1, page - 1))}
                      type="button"
                    >
                      <ChevronLeft size={16} aria-hidden="true" />
                    </button>
                    <button
                      aria-label="Next library page"
                      disabled={!purchasesQuery.data.next}
                      onClick={() => setPurchasePage((page) => page + 1)}
                      type="button"
                    >
                      <ChevronRight size={16} aria-hidden="true" />
                    </button>
                  </div>
                </>
              )}
              {entitlementsQuery.isSuccess && activeEntitlementCount > 0 && (
                <p className="reader-entitlement-summary">
                  Active reading access: {activeEntitlementCount}.
                </p>
              )}
            </section>

            {/* Pass */}
            <section
              aria-labelledby="reader-memberships-title"
              className="account-panel"
              hidden={activeTab !== 'pass'}
              id="memberships"
            >
              <div className="account-page-header-row">
                <PageHeader title="My pass" description="Your membership pass, dates and benefits." />
                <Link className="button button-outline" to="/membership">
                  {activeMembership ? 'Renew' : 'View plans'} <ArrowRight size={14} aria-hidden="true" />
                </Link>
              </div>
              {membershipsQuery.isPending && <Skeleton label="Loading your pass…" />}
              {membershipsQuery.isError && (
                <QueryError error={membershipsQuery.error} onRetry={() => void membershipsQuery.refetch()} />
              )}
              {membershipsQuery.isSuccess && membershipsQuery.data.count === 0 && (
                <div className="reader-empty-state">
                  <p>You do not have a pass yet. A pass opens every story and the community.</p>
                  <Link className="button button-outline" to="/membership">
                    See membership <ArrowRight size={14} aria-hidden="true" />
                  </Link>
                </div>
              )}
              {membershipsQuery.isSuccess && membershipsQuery.data.results.length > 0 && (
                <>
                  <div className="reader-record-list">
                    {membershipsQuery.data.results.map((membership) => (
                      <MembershipCard key={membership.id} membership={membership} />
                    ))}
                  </div>
                  <div className="reader-pagination" aria-label="Pass pages">
                    <span>Page {membershipPage}</span>
                    <button
                      aria-label="Previous pass page"
                      disabled={!membershipsQuery.data.previous}
                      onClick={() => setMembershipPage((page) => Math.max(1, page - 1))}
                      type="button"
                    >
                      <ChevronLeft size={16} aria-hidden="true" />
                    </button>
                    <button
                      aria-label="Next pass page"
                      disabled={!membershipsQuery.data.next}
                      onClick={() => setMembershipPage((page) => page + 1)}
                      type="button"
                    >
                      <ChevronRight size={16} aria-hidden="true" />
                    </button>
                  </div>
                </>
              )}
            </section>

            {/* Orders */}
            {shopEnabled && (
              <section
                aria-labelledby="reader-product-orders-title"
                className="account-panel"
                hidden={activeTab !== 'orders'}
                id="product-orders"
              >
                <PageHeader title="My orders" description="Shop orders you have placed." />
                {productOrdersQuery.isPending && <Skeleton label="Loading your orders…" />}
                {productOrdersQuery.isError && (
                  <QueryError
                    error={productOrdersQuery.error}
                    onRetry={() => void productOrdersQuery.refetch()}
                  />
                )}
                {productOrdersQuery.isSuccess && productOrdersQuery.data.count === 0 && (
                  <div className="reader-empty-state">
                    <p>You have no shop orders yet.</p>
                    <Link className="button button-outline" to="/products">
                      Visit the shop <ArrowRight size={14} aria-hidden="true" />
                    </Link>
                  </div>
                )}
                {productOrdersQuery.isSuccess && productOrdersQuery.data.results.length > 0 && (
                  <>
                    <div className="reader-record-list">
                      {productOrdersQuery.data.results.map((order) => (
                        <article className="reader-record-card" key={order.id}>
                          <div className="reader-record-heading">
                            <div>
                              <span className="eyebrow">Shop order</span>
                              <h3>{order.productName}</h3>
                            </div>
                            <span className="reader-record-status">
                              {membershipStatusLabel(order.status)}
                            </span>
                          </div>
                          <dl className="reader-record-details">
                            <div>
                              <dt>Amount</dt>
                              <dd>
                                {formatMembershipAmount(order.amount, order.currency)} · Qty {order.quantity}
                              </dd>
                            </div>
                            <div>
                              <dt>Reference</dt>
                              <dd>
                                <code>{order.transactionReference}</code>
                              </dd>
                            </div>
                            <div>
                              <dt>Delivery</dt>
                              <dd>{order.fulfilmentStatus.toLowerCase().replaceAll('_', ' ')}</dd>
                            </div>
                          </dl>
                        </article>
                      ))}
                    </div>
                    <div className="reader-pagination" aria-label="Order pages">
                      <span>Page {productOrderPage}</span>
                      <button
                        aria-label="Previous order page"
                        disabled={!productOrdersQuery.data.previous}
                        onClick={() => setProductOrderPage((page) => Math.max(1, page - 1))}
                        type="button"
                      >
                        <ChevronLeft size={16} aria-hidden="true" />
                      </button>
                      <button
                        aria-label="Next order page"
                        disabled={!productOrdersQuery.data.next}
                        onClick={() => setProductOrderPage((page) => page + 1)}
                        type="button"
                      >
                        <ChevronRight size={16} aria-hidden="true" />
                      </button>
                    </div>
                  </>
                )}
              </section>
            )}

            {/* Tickets */}
            {eventsEnabled && (
              <section
                aria-labelledby="reader-event-tickets-title"
                className="account-panel"
                hidden={activeTab !== 'tickets'}
                id="event-tickets"
              >
                <PageHeader title="My tickets" description="Event tickets you have bought." />
                {ticketOrdersQuery.isPending && <Skeleton label="Loading your tickets…" />}
                {ticketOrdersQuery.isError && (
                  <QueryError error={ticketOrdersQuery.error} onRetry={() => void ticketOrdersQuery.refetch()} />
                )}
                {ticketOrdersQuery.isSuccess && ticketOrdersQuery.data.count === 0 && (
                  <div className="reader-empty-state">
                    <p>You have no event tickets yet.</p>
                    <Link className="button button-outline" to="/events">
                      See events <ArrowRight size={14} aria-hidden="true" />
                    </Link>
                  </div>
                )}
                {ticketOrdersQuery.isSuccess && ticketOrdersQuery.data.results.length > 0 && (
                  <>
                    <div className="reader-record-list">
                      {ticketOrdersQuery.data.results.map((order) => (
                        <article className="reader-record-card" key={order.id}>
                          <div className="reader-record-heading">
                            <div>
                              <span className="eyebrow">Event ticket</span>
                              <h3>{order.eventTitle}</h3>
                            </div>
                            <span className="reader-record-status">
                              {membershipStatusLabel(order.status)}
                            </span>
                          </div>
                          <dl className="reader-record-details">
                            <div>
                              <dt>Ticket</dt>
                              <dd>
                                {order.ticketTypeName} · Qty {order.quantity}
                              </dd>
                            </div>
                            <div>
                              <dt>Amount</dt>
                              <dd>{formatMembershipAmount(order.amount, order.currency)}</dd>
                            </div>
                            <div>
                              <dt>Reference</dt>
                              <dd>
                                <code>{order.transactionReference}</code>
                              </dd>
                            </div>
                            {order.status === 'SUCCESSFUL' && order.tickets.length > 0 && (
                              <div>
                                <dt>Ticket codes</dt>
                                <dd>
                                  {order.tickets.map((ticket) => (
                                    <div className="reader-ticket-qr" key={ticket.id}>
                                      <img
                                        alt={`QR code for ticket ${ticket.ticketIndex + 1}`}
                                        className="qr-image is-compact"
                                        height={150}
                                        loading="lazy"
                                        src={`/api/v1/verify/${encodeURIComponent(ticket.code)}/qr/`}
                                        width={150}
                                      />
                                      <code>{ticket.code}</code> · {ticket.holderName}
                                    </div>
                                  ))}
                                </dd>
                              </div>
                            )}
                          </dl>
                        </article>
                      ))}
                    </div>
                    <div className="reader-pagination" aria-label="Ticket pages">
                      <span>Page {ticketOrderPage}</span>
                      <button
                        aria-label="Previous ticket page"
                        disabled={!ticketOrdersQuery.data.previous}
                        onClick={() => setTicketOrderPage((page) => Math.max(1, page - 1))}
                        type="button"
                      >
                        <ChevronLeft size={16} aria-hidden="true" />
                      </button>
                      <button
                        aria-label="Next ticket page"
                        disabled={!ticketOrdersQuery.data.next}
                        onClick={() => setTicketOrderPage((page) => page + 1)}
                        type="button"
                      >
                        <ChevronRight size={16} aria-hidden="true" />
                      </button>
                    </div>
                  </>
                )}
              </section>
            )}

            {/* Rewards */}
            <section
              aria-labelledby="reader-rewards-title"
              className="account-panel"
              hidden={activeTab !== 'rewards'}
              id="rewards"
            >
              <PageHeader title="My rewards" description="Free days, article credits and gift codes." />
              <RewardsPanel />
            </section>

            {/* Payments */}
            <section
              aria-labelledby="reader-payments-title"
              className="account-panel"
              hidden={activeTab !== 'payments'}
              id="payments"
            >
              <PageHeader
                title="My payments"
                description="Every payment you start or complete, newest first."
              />
              {transactionsQuery.isPending && <Skeleton label="Loading your payments…" />}
              {transactionsQuery.isError && (
                <QueryError
                  error={transactionsQuery.error}
                  onRetry={() => void transactionsQuery.refetch()}
                />
              )}
              {transactionsQuery.isSuccess && transactionsQuery.data.count === 0 && (
                <div className="reader-empty-state">
                  <p>You have no payments yet.</p>
                  <Link className="button button-outline" to="/articles">
                    Read the stories <ArrowRight size={14} aria-hidden="true" />
                  </Link>
                </div>
              )}
              {transactionsQuery.isSuccess && transactionsQuery.data.results.length > 0 && (
                <>
                  <div className="reader-record-list">
                    {transactionsQuery.data.results.map((transaction) => (
                      <TransactionCard key={transaction.id} transaction={transaction} />
                    ))}
                  </div>
                  <div className="reader-pagination" aria-label="Payment pages">
                    <span>Page {transactionPage}</span>
                    <button
                      aria-label="Previous payment page"
                      disabled={!transactionsQuery.data.previous}
                      onClick={() => setTransactionPage((page) => Math.max(1, page - 1))}
                      type="button"
                    >
                      <ChevronLeft size={16} aria-hidden="true" />
                    </button>
                    <button
                      aria-label="Next payment page"
                      disabled={!transactionsQuery.data.next}
                      onClick={() => setTransactionPage((page) => page + 1)}
                      type="button"
                    >
                      <ChevronRight size={16} aria-hidden="true" />
                    </button>
                  </div>
                </>
              )}
            </section>

            {/* Settings */}
            <section
              aria-labelledby="reader-settings-title"
              className="account-panel"
              hidden={activeTab !== 'settings'}
              id="settings"
            >
              <PageHeader title="Settings" description="Your username, name, password and session." />
              <div className="account-settings-stack">
                <form className="reader-record-card account-form-card" onSubmit={(event) => void handleUsernameSubmit(event)}>
                  <div>
                    <h3>Username</h3>
                    <p className="reader-payment-help">
                      Other readers see this name. You can change it once every 30 days.
                    </p>
                  </div>
                  <FormField error={usernameError} hint="3 to 20 letters, numbers, or underscores." label="Username">
                    <Input
                      aria-label="Username"
                      onChange={(event) => setUsernameInput(event.target.value)}
                      value={usernameInput}
                    />
                  </FormField>
                  {usernameMessage && (
                    <p className="account-form-success" role="status">
                      {usernameMessage}
                    </p>
                  )}
                  <Button loading={saving === 'username'} type="submit" variant="secondary">
                    Save username
                  </Button>
                </form>

                <form className="reader-record-card account-form-card" onSubmit={(event) => void handleNameSubmit(event)}>
                  <div>
                    <h3>Name</h3>
                    <p className="reader-payment-help">Shown on your profile and receipts.</p>
                  </div>
                  <FormField error={nameError} label="Display name">
                    <Input
                      aria-label="Display name"
                      onChange={(event) => setNameInput(event.target.value)}
                      value={nameInput}
                    />
                  </FormField>
                  {nameMessage && (
                    <p className="account-form-success" role="status">
                      {nameMessage}
                    </p>
                  )}
                  <Button loading={saving === 'name'} type="submit" variant="secondary">
                    Save name
                  </Button>
                </form>

                <div className="reader-record-card account-form-card">
                  <div>
                    <h3>Email</h3>
                    <p className="reader-payment-help">Your sign-in email and receipts go here.</p>
                  </div>
                  <p className="account-email-value">{user.email}</p>
                </div>

                <form className="reader-record-card account-form-card" onSubmit={(event) => void handlePasswordSubmit(event)}>
                  <div>
                    <h3>Password</h3>
                    <p className="reader-payment-help">
                      Use at least 8 characters. You stay signed in after the change.
                    </p>
                  </div>
                  <FormField label="Current password">
                    <Input
                      aria-label="Current password"
                      autoComplete="current-password"
                      onChange={(event) => setCurrentPassword(event.target.value)}
                      type="password"
                      value={currentPassword}
                    />
                  </FormField>
                  <FormField label="New password">
                    <Input
                      aria-label="New password"
                      autoComplete="new-password"
                      onChange={(event) => setNewPassword(event.target.value)}
                      type="password"
                      value={newPassword}
                    />
                  </FormField>
                  <FormField label="Confirm new password">
                    <Input
                      aria-label="Confirm new password"
                      autoComplete="new-password"
                      onChange={(event) => setConfirmPassword(event.target.value)}
                      type="password"
                      value={confirmPassword}
                    />
                  </FormField>
                  {passwordError && (
                    <p className="studio-form-error" role="alert">
                      {passwordError}
                    </p>
                  )}
                  {passwordMessage && (
                    <p className="account-form-success" role="status">
                      {passwordMessage}
                    </p>
                  )}
                  <Button loading={saving === 'password'} type="submit" variant="secondary">
                    Change password
                  </Button>
                </form>

                <div className="reader-record-card account-form-card">
                  <div>
                    <h3>Log out</h3>
                    <p className="reader-payment-help">Sign out of this device.</p>
                  </div>
                  <button className="button button-outline" onClick={() => void handleLogout()} type="button">
                    Log out <LogOut size={15} aria-hidden="true" />
                  </button>
                </div>
              </div>
            </section>
          </div>

          <Link className="text-link reader-account-return" to="/articles">
            Read the stories <ArrowRight size={15} aria-hidden="true" />
          </Link>
        </div>
      </PageContainer>

      <nav aria-label="Account tabs" className="account-bottom-bar">
        {primaryTabs.map((tab) => {
          const Icon = tab.icon
          return (
            <button
              aria-current={activeTab === tab.id ? 'page' : undefined}
              className={`account-bottom-tab${activeTab === tab.id ? ' is-active' : ''}`}
              key={tab.id}
              onClick={() => selectTab(tab.id)}
              type="button"
            >
              <Icon aria-hidden="true" size={20} strokeWidth={1.8} />
              <span>{tab.shortLabel}</span>
            </button>
          )
        })}
        <button
          aria-expanded={moreOpen}
          aria-haspopup="dialog"
          className={`account-bottom-tab${moreActive ? ' is-active' : ''}`}
          onClick={() => setMoreOpen(true)}
          type="button"
        >
          <MoreHorizontal aria-hidden="true" size={20} strokeWidth={1.8} />
          <span>More</span>
        </button>
      </nav>

      {moreOpen && (
        <div className="account-more-layer">
          <button
            aria-label="Close account menu"
            className="account-more-backdrop"
            onClick={() => setMoreOpen(false)}
            type="button"
          />
          <div
            aria-label="More account tabs"
            aria-modal="true"
            className="account-more-sheet"
            role="dialog"
          >
            <div className="account-more-sheet-head">
              <strong>More</strong>
              <button
                aria-label="Close"
                className="account-more-close"
                onClick={() => setMoreOpen(false)}
                type="button"
              >
                <X aria-hidden="true" size={20} />
              </button>
            </div>
            {moreItems.map((item) => {
              const Icon = item.icon
              if (item.link) {
                return (
                  <Link
                    className="account-more-item"
                    key={item.id}
                    onClick={() => setMoreOpen(false)}
                    to={item.link}
                  >
                    <Icon aria-hidden="true" size={18} />
                    {item.label}
                  </Link>
                )
              }
              return (
                <button
                  className={`account-more-item${activeTab === item.id ? ' is-active' : ''}`}
                  key={item.id}
                  onClick={() => {
                    if (item.onClick) item.onClick()
                    else selectTab(item.id)
                  }}
                  type="button"
                >
                  <Icon aria-hidden="true" size={18} />
                  {item.label}
                </button>
              )
            })}
          </div>
        </div>
      )}
    </section>
  )
}

export default ReaderAccountPage
