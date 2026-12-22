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
  UserRound,
  X,
} from 'lucide-react'
import type { LucideIcon } from 'lucide-react'
import { useEffect, useMemo, useRef, useState } from 'react'
import { Link, Navigate, useNavigate, useSearchParams } from 'react-router-dom'
import { ApiError } from '../features/auth/apiClient'
import { useAuth } from '../features/auth/useAuth'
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
import { useSiteSettings } from '../features/site/SiteSettingsContext'
import { RewardsPanel } from '../features/rewards/RewardsPanel'
import './MembershipExperience.css'
import './AccountNavigation.css'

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
  return readerTypeLabels[transaction.transactionType] ?? transaction.transactionType.toLowerCase().replaceAll('_', ' ')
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
          <dd><code>{transaction.internalReference}</code></dd>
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
          <dd><code>{purchase.transactionReference}</code></dd>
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
  { id: 'home', label: 'Account home', shortLabel: 'Home', icon: Home },
  { id: 'library', label: 'My library', shortLabel: 'Library', icon: BookOpen },
  { id: 'pass', label: 'My pass', shortLabel: 'Pass', icon: CreditCard },
  { id: 'rewards', label: 'My rewards', shortLabel: 'Rewards', icon: Gift },
]

const moreTabIds = ['orders', 'tickets', 'payments', 'settings']

function ReaderAccountPage() {
  const { logout, user } = useAuth()
  const { eventsEnabled, shopEnabled } = useSiteSettings()
  const navigate = useNavigate()
  const [searchParams, setSearchParams] = useSearchParams()
  const requestedTab = searchParams.get('tab') ?? 'home'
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
  const moreActive = moreTabIds.includes(activeTab)

  useEffect(() => {
    if (previousTab.current !== activeTab) {
      scrollMemory.current[previousTab.current] = window.scrollY
      previousTab.current = activeTab
      const target = scrollMemory.current[activeTab] ?? 0
      window.requestAnimationFrame(() => window.scrollTo({ top: target, behavior: 'instant' as ScrollBehavior }))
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

  const moreItems: Array<{ id: string; label: string; icon: LucideIcon; link?: string; onClick?: () => void }> = []
  if (shopEnabled) moreItems.push({ id: 'orders', label: 'My orders', icon: Package })
  if (eventsEnabled) moreItems.push({ id: 'tickets', label: 'My tickets', icon: Ticket })
  moreItems.push({ id: 'payments', label: 'My payments', icon: CreditCard })
  moreItems.push({ id: 'notifications', label: 'Notifications', icon: Bell, link: '/notifications' })
  moreItems.push({ id: 'settings', label: 'Account settings', icon: Settings })
  moreItems.push({ id: 'logout', label: 'Log out', icon: LogOut, onClick: () => void handleLogout() })

  return (
    <section aria-labelledby="reader-account-title" className="account-page reader-account-page">
      <div className="reader-account-content">
        <header className="reader-account-heading">
          <span className="eyebrow">Your reader account</span>
          <h1 id="reader-account-title">Welcome, {displayHandle}.</h1>
          <p>Your reading, pass, orders and rewards in one place.</p>
        </header>

        <div className="reader-account-menu-row">
          <nav aria-label="Account menu" className="account-top-tabs">
            {primaryTabs.map((tab) => (
              <button
                aria-current={activeTab === tab.id ? 'page' : undefined}
                className={`account-top-tab${activeTab === tab.id ? ' is-active' : ''}`}
                key={tab.id}
                onClick={() => selectTab(tab.id)}
                type="button"
              >
                {tab.label}
              </button>
            ))}
            <button
              aria-expanded={moreOpen}
              className={`account-top-tab${moreActive ? ' is-active' : ''}`}
              onClick={() => setMoreOpen(true)}
              type="button"
            >
              More
            </button>
          </nav>
        </div>

        {logoutError && <p className="account-notice" role="alert">{logoutError}</p>}

        <div className="reader-account-sections">
          {/* Home */}
          <section
            aria-labelledby="account-home-title"
            className="account-panel account-home-panel"
            hidden={activeTab !== 'home'}
            id="account-home"
          >
            <h2 id="account-home-title" className="sr-only">Overview</h2>
            <div className="account-home-cards">
              <article className="account-home-card">
                <span className="account-home-icon" aria-hidden="true"><BookOpen size={22} /></span>
                <h2>My library</h2>
                <p className="account-home-stat">
                  {purchasesQuery.data
                    ? purchasesQuery.data.count > 0
                      ? `${purchasesQuery.data.count} article${purchasesQuery.data.count === 1 ? '' : 's'} unlocked.`
                      : 'Stories you buy will appear here.'
                    : 'Loading your library…'}
                </p>
                <button className="button button-outline" onClick={() => selectTab('library')} type="button">
                  Open library <ArrowRight size={14} aria-hidden="true" />
                </button>
              </article>

              <article className="account-home-card is-pass">
                <span className="account-home-icon" aria-hidden="true"><CreditCard size={22} /></span>
                <h2>My pass</h2>
                {activeMembership ? (
                  <>
                    <p className="account-home-card-strong">{activeMembership.plan.name} · Active</p>
                    <p className="account-home-stat">
                      {passDaysLeft === null
                        ? 'Your pass is active.'
                        : passDaysLeft === 0
                          ? 'Your pass ends today.'
                          : `${passDaysLeft} day${passDaysLeft === 1 ? '' : 's'} left.`}
                    </p>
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
                      View plans <ArrowRight size={14} aria-hidden="true" />
                    </Link>
                  </>
                )}
              </article>

              {(shopEnabled || eventsEnabled) && (
                <article className="account-home-card">
                  <span className="account-home-icon" aria-hidden="true"><Package size={22} /></span>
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
                      <button className="button button-outline" onClick={() => selectTab('orders')} type="button">
                        View orders
                      </button>
                    )}
                    {eventsEnabled && (
                      <button className="button button-outline" onClick={() => selectTab('tickets')} type="button">
                        View tickets
                      </button>
                    )}
                  </div>
                </article>
              )}

              <article className="account-home-card">
                <span className="account-home-icon" aria-hidden="true"><Gift size={22} /></span>
                <h2>My rewards</h2>
                <p className="account-home-stat">Pass days, credits and gift codes.</p>
                <button className="button button-outline" onClick={() => selectTab('rewards')} type="button">
                  Open rewards <ArrowRight size={14} aria-hidden="true" />
                </button>
              </article>

              <article className="account-home-card">
                <span className="account-home-icon" aria-hidden="true"><UserRound size={22} /></span>
                <h2>Community</h2>
                <p className="account-home-stat">Talk with the creator and other readers.</p>
                <Link className="button button-outline" to="/community">
                  Open community <ArrowRight size={14} aria-hidden="true" />
                </Link>
              </article>
            </div>
          </section>

          {/* Library */}
          <section
            aria-labelledby="reader-purchases-title"
            className="account-panel"
            hidden={activeTab !== 'library'}
            id="purchases"
          >
            <span className="eyebrow">Reading</span>
            <h2 id="reader-purchases-title">My library</h2>
            {purchasesQuery.isPending && <p role="status">Loading your library…</p>}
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
            <span className="eyebrow">Membership</span>
            <div className="reader-section-heading">
              <h2 id="reader-memberships-title">My pass</h2>
              <Link className="button button-outline" to="/membership">
                {activeMembership ? 'Renew' : 'View plans'} <ArrowRight size={14} aria-hidden="true" />
              </Link>
            </div>
            {membershipsQuery.isPending && <p role="status">Loading your pass…</p>}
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
              <span className="eyebrow">Shop</span>
              <h2 id="reader-product-orders-title">My orders</h2>
              {productOrdersQuery.isPending && <p role="status">Loading your orders…</p>}
              {productOrdersQuery.isError && (
                <QueryError error={productOrdersQuery.error} onRetry={() => void productOrdersQuery.refetch()} />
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
                          <span className="reader-record-status">{membershipStatusLabel(order.status)}</span>
                        </div>
                        <dl className="reader-record-details">
                          <div>
                            <dt>Amount</dt>
                            <dd>{formatMembershipAmount(order.amount, order.currency)} · Qty {order.quantity}</dd>
                          </div>
                          <div>
                            <dt>Reference</dt>
                            <dd><code>{order.transactionReference}</code></dd>
                          </div>
                          <div>
                            <dt>Delivery</dt>
                            <dd>{order.fulfilmentStatus.toLowerCase().replaceAll('_', ' ')}</dd>
                          </div>
                          {order.productType === 'PHYSICAL' && order.addressLine1 && (
                            <div>
                              <dt>Address</dt>
                              <dd>{[order.recipientName, order.addressLine1, order.city, order.country].filter(Boolean).join(', ')}</dd>
                            </div>
                          )}
                        </dl>
                      </article>
                    ))}
                  </div>
                  <div className="reader-pagination" aria-label="Order pages">
                    <span>Page {productOrderPage}</span>
                    <button aria-label="Previous order page" disabled={!productOrdersQuery.data.previous} onClick={() => setProductOrderPage((page) => Math.max(1, page - 1))} type="button">
                      <ChevronLeft size={16} aria-hidden="true" />
                    </button>
                    <button aria-label="Next order page" disabled={!productOrdersQuery.data.next} onClick={() => setProductOrderPage((page) => page + 1)} type="button">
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
              <span className="eyebrow">Events</span>
              <h2 id="reader-event-tickets-title">My tickets</h2>
              {ticketOrdersQuery.isPending && <p role="status">Loading your tickets…</p>}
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
                          <span className="reader-record-status">{membershipStatusLabel(order.status)}</span>
                        </div>
                        <dl className="reader-record-details">
                          <div>
                            <dt>Ticket</dt>
                            <dd>{order.ticketTypeName} · Qty {order.quantity}</dd>
                          </div>
                          <div>
                            <dt>Amount</dt>
                            <dd>{formatMembershipAmount(order.amount, order.currency)}</dd>
                          </div>
                          <div>
                            <dt>Reference</dt>
                            <dd><code>{order.transactionReference}</code></dd>
                          </div>
                          {order.status === 'SUCCESSFUL' && order.tickets.length > 0 && (
                            <div>
                              <dt>Ticket codes</dt>
                              <dd>
                                {order.tickets.map((ticket) => (
                                  <div key={ticket.id}>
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
                    <button aria-label="Previous ticket page" disabled={!ticketOrdersQuery.data.previous} onClick={() => setTicketOrderPage((page) => Math.max(1, page - 1))} type="button">
                      <ChevronLeft size={16} aria-hidden="true" />
                    </button>
                    <button aria-label="Next ticket page" disabled={!ticketOrdersQuery.data.next} onClick={() => setTicketOrderPage((page) => page + 1)} type="button">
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
            <span className="eyebrow">Rewards</span>
            <h2 id="reader-rewards-title">My rewards</h2>
            <RewardsPanel />
          </section>

          {/* Payments */}
          <section
            aria-labelledby="reader-payments-title"
            className="account-panel"
            hidden={activeTab !== 'payments'}
            id="payments"
          >
            <span className="eyebrow">Receipts</span>
            <h2 id="reader-payments-title">My payments</h2>
            <p className="reader-payment-help">
              Every payment you start or complete appears here, newest first. Use the
              reference when you contact support about a payment.
            </p>
            {transactionsQuery.isPending && <p role="status">Loading your payments…</p>}
            {transactionsQuery.isError && (
              <QueryError error={transactionsQuery.error} onRetry={() => void transactionsQuery.refetch()} />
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
                  <button aria-label="Previous payment page" disabled={!transactionsQuery.data.previous} onClick={() => setTransactionPage((page) => Math.max(1, page - 1))} type="button">
                    <ChevronLeft size={16} aria-hidden="true" />
                  </button>
                  <button aria-label="Next payment page" disabled={!transactionsQuery.data.next} onClick={() => setTransactionPage((page) => page + 1)} type="button">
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
            <span className="eyebrow">Profile</span>
            <h2 id="reader-settings-title">Account settings</h2>
            <div className="reader-record-card">
              <dl className="reader-record-details">
                <div>
                  <dt>Username</dt>
                  <dd>{user.username ? `@${user.username}` : 'Not chosen yet'}</dd>
                </div>
                <div>
                  <dt>Email</dt>
                  <dd>{user.email}</dd>
                </div>
                <div>
                  <dt>Joined</dt>
                  <dd>{formatMembershipDate(user.createdAt)}</dd>
                </div>
              </dl>
              <button className="button button-outline" onClick={() => void handleLogout()} type="button">
                Log out <LogOut size={15} aria-hidden="true" />
              </button>
            </div>
          </section>
        </div>

        <Link className="text-link reader-account-return" to="/articles">
          Read the stories <ArrowRight size={15} aria-hidden="true" />
        </Link>
      </div>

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
