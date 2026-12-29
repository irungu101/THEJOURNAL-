import { STUDIO_PAGE_DESCRIPTIONS } from '../features/studio/studioPageDescriptions'
import {
  ArrowRight,
  BookOpen,
  CalendarClock,
  CalendarDays,
  Check,
  FileText,
  Gift,
  MessageCircle,
  Package,
  Plus,
  RefreshCw,
  ScanLine,
  ShieldAlert,
  ShoppingBag,
  UserPlus,
  Users,
  Wallet,
} from 'lucide-react'
import { useContext, useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { ApiError, getJson } from '../features/auth/apiClient'
import { AuthContext } from '../features/auth/auth-context'
import { siteSettingsApi } from '../features/site/siteSettingsApi'
import { useStudioDashboard } from '../features/studio/studioQueries'
import {
  formatMembershipAmount,
  formatMembershipDate,
  membershipStatusLabel,
} from '../features/memberships/membershipUtils'
import './StudioDashboard.css'

function dashboardError(error: unknown) {
  return error instanceof ApiError
    ? error.message
    : 'The publication overview is temporarily unavailable.'
}

function RevenueRows({
  lines,
}: {
  lines: Array<{ currency: string; amount: string; successfulTransactions: number }>
}) {
  if (lines.length === 0) {
    return <p className="studio-dashboard-muted">No confirmed payments in this period.</p>
  }

  return (
    <ul className="studio-revenue-list">
      {lines.map((line) => (
        <li key={line.currency}>
          <strong>{formatMembershipAmount(line.amount, line.currency)}</strong>
          <span>
            {line.successfulTransactions}{' '}
            {line.successfulTransactions === 1 ? 'confirmed transaction' : 'confirmed transactions'}
          </span>
        </li>
      ))}
    </ul>
  )
}

const CHECKLIST_DISMISSED_KEY = 'studio.gettingStarted.dismissed'
const DEFAULT_STUDIO_BANNER = '/images/owner-studio.jpg'

function safeBannerUrl(value: string): string {
  const trimmed = value.trim()
  if (!trimmed) return DEFAULT_STUDIO_BANNER
  if (trimmed.startsWith('/') && !trimmed.startsWith('//')) return trimmed
  try {
    const parsed = new URL(trimmed)
    if (parsed.protocol === 'https:' || parsed.protocol === 'http:') {
      return parsed.href
    }
  } catch {
    // Fall back to the default photo for malformed links.
  }
  return DEFAULT_STUDIO_BANNER
}

function nairobiGreeting() {
  const hour = Number(
    new Intl.DateTimeFormat('en-GB', {
      hour: 'numeric',
      hour12: false,
      timeZone: 'Africa/Nairobi',
    }).format(new Date()),
  )
  if (hour < 12) return 'Good morning'
  if (hour < 17) return 'Good afternoon'
  return 'Good evening'
}

function plural(count: number, one: string, many: string) {
  return `${count} ${count === 1 ? one : many}`
}

interface ReadingInsights {
  views_last_7: number
  views_last_30: number
  top_articles: Array<{ id: number; title: string; slug: string; views: number }>
  daily: Array<{ date: string; views: number }>
  new_subscribers: number
  new_members: number
}

function StudioDashboardPage() {
  const dashboardQuery = useStudioDashboard()
  const dashboard = dashboardQuery.data
  const auth = useContext(AuthContext)
  const user = auth?.user ?? null
  const [bannerUrl, setBannerUrl] = useState('')
  const [checklistDismissed, setChecklistDismissed] = useState(false)
  const [insights, setInsights] = useState<ReadingInsights | null>(null)
  const [insightsError, setInsightsError] = useState(false)

  useEffect(() => {
    let active = true
    getJson<ReadingInsights>('/studio/insights/')
      .then((value) => {
        if (active) setInsights(value)
      })
      .catch(() => {
        if (active) setInsightsError(true)
      })
    return () => {
      active = false
    }
  }, [])

  useEffect(() => {
    let active = true
    siteSettingsApi
      .getStudio()
      .then((value) => {
        if (active) setBannerUrl(value.studio_banner_url || '')
      })
      .catch(() => undefined)
    try {
      if (window.localStorage.getItem(CHECKLIST_DISMISSED_KEY) === '1') {
        setChecklistDismissed(true)
      }
    } catch {
      // Storage can be unavailable in private browsing.
    }
    return () => {
      active = false
    }
  }, [])

  function dismissChecklist() {
    setChecklistDismissed(true)
    try {
      window.localStorage.setItem(CHECKLIST_DISMISSED_KEY, '1')
    } catch {
      // Storage can be unavailable in private browsing.
    }
  }

  const ownerName =
    (user?.displayName || user?.username || 'there').trim().split(/\s+/)[0] || 'there'
  const summaryExtra = dashboard?.summaryExtra
  const revenueToday = summaryExtra?.revenueToday ?? '0'
  const ordersToPrepare = summaryExtra?.ordersToPrepare ?? 0
  const reportsToReview = summaryExtra?.openCommunityReports ?? 0
  const pendingPayments = summaryExtra?.pendingPayments ?? 0
  const unreadMessages = summaryExtra?.unreadMessages ?? 0
  const lowStockCount = summaryExtra?.lowStockCount ?? 0
  const eventsThisWeek = summaryExtra?.eventsThisWeek ?? []
  const weekTicketsSold = eventsThisWeek.reduce((total, event) => total + event.ticketsSold, 0)
  const checklistItems = dashboard
    ? [
        {
          label: 'Write your first article',
          to: '/studio/articles/new',
          done: dashboard.summary.publishedArticles > 0,
        },
        {
          label: 'Set your membership prices',
          to: '/studio/memberships',
          done: Boolean(summaryExtra?.hasMembershipPlans),
        },
        {
          label: 'Add a product',
          to: '/studio/products/new',
          done: Boolean(summaryExtra?.hasProducts),
        },
        {
          label: 'Create an event',
          to: '/studio/events/new',
          done: Boolean(summaryExtra?.hasEvents),
        },
        {
          label: 'Invite readers',
          to: '/studio/readers',
          done: dashboard.summary.registeredReaders > 0,
        },
      ]
    : []
  const checklistDone = checklistItems.filter((item) => item.done).length
  const showChecklist =
    checklistItems.length > 0 && !checklistDismissed && checklistDone < checklistItems.length

  return (
    <section
      aria-labelledby="studio-page-title"
      className="studio-section-page studio-dashboard-page"
    >
      <div className="studio-dashboard-container">
      <div
        className={`studio-hero has-image${bannerUrl ? '' : ' is-default'}`}
        data-default-banner={bannerUrl ? 'false' : 'true'}
      >
        <div
          aria-label="Studio banner"
          className="studio-hero-photo"
          role="img"
          style={{
            backgroundImage: `url("${safeBannerUrl(bannerUrl).replace(/["\\\n\r]/g, '')}")`,
          }}
        />
        <div aria-hidden="true" className="studio-hero-tint" />
        <div aria-hidden="true" className="studio-hero-overlay" />
        <div className="studio-hero-content">
          <p className="studio-hero-eyebrow">Studio overview</p>
          <h1 id="studio-page-title">
            {nairobiGreeting()}, {ownerName}
          </h1>
          <p className="studio-hero-description">{STUDIO_PAGE_DESCRIPTIONS.overview}</p>
          <p className="studio-hero-summary">
            Today: {formatMembershipAmount(String(revenueToday || '0'), 'KES')} earned,{' '}
            {plural(ordersToPrepare, 'order', 'orders')} to prepare,{' '}
            {plural(reportsToReview, 'report', 'reports')} to review
          </p>

        </div>
      </div>

      {dashboardQuery.isPending && (
        <div className="studio-dashboard-state" role="status">
          Loading publication data…
        </div>
      )}

      {dashboardQuery.isError && (
        <div className="studio-dashboard-state studio-dashboard-error" role="alert">
          <p>{dashboardError(dashboardQuery.error)}</p>
          <button
            className="studio-membership-secondary"
            disabled={dashboardQuery.isFetching}
            onClick={() => void dashboardQuery.refetch()}
            type="button"
          >
            <RefreshCw aria-hidden="true" size={15} /> Try again
          </button>
        </div>
      )}

      {dashboard && (
        <>
          <section aria-labelledby="studio-needs-you-title" className="studio-needs-you">
            <header className="studio-dashboard-panel-heading">
              <div>
                <span className="studio-eyebrow">Today at a glance</span>
                <h2 id="studio-needs-you-title">What needs you today</h2>
              </div>
            </header>
            <div className="studio-needs-you-grid">
              <Link className="studio-needs-you-card" to="/studio/shop/orders">
                <span><Package aria-hidden="true" size={16} /> Orders to prepare</span>
                <strong>{ordersToPrepare}</strong>
                <small>Paid or ready for collection</small>
              </Link>
              <Link className="studio-needs-you-card" to="/studio/transactions">
                <span><Wallet aria-hidden="true" size={16} /> Payments needing attention</span>
                <strong>{pendingPayments}</strong>
                <small>Payments still waiting for confirmation</small>
              </Link>
              <Link className="studio-needs-you-card" to="/studio/community">
                <span><MessageCircle aria-hidden="true" size={16} /> Unread messages</span>
                <strong>{unreadMessages}</strong>
                <small>Community channels and private messages</small>
              </Link>
              <Link className="studio-needs-you-card" to="/studio/events">
                <span><CalendarDays aria-hidden="true" size={16} /> Events this week</span>
                <strong>{eventsThisWeek.length}</strong>
                <small>{weekTicketsSold} tickets sold</small>
                {eventsThisWeek.length > 0 && (
                  <ul className="studio-needs-you-events">
                    {eventsThisWeek.map((event) => (
                      <li key={event.id}>
                        {event.title} · {event.ticketsSold} sold
                      </li>
                    ))}
                  </ul>
                )}
              </Link>
              <Link className="studio-needs-you-card" to="/studio/products">
                <span><ShoppingBag aria-hidden="true" size={16} /> Low stock</span>
                <strong>{lowStockCount}</strong>
                <small>Products at or below the low stock level</small>
              </Link>
            </div>
            <div aria-labelledby="studio-quick-actions-title" className="studio-quick-actions">
              <h3 id="studio-quick-actions-title">Quick actions</h3>
              <div>
                <Link className="studio-hero-button is-primary" to="/studio/articles/new">
                  <FileText aria-hidden="true" size={16} /> Write an article
                </Link>
                <Link className="studio-hero-button" to="/studio/products/new">
                  <Plus aria-hidden="true" size={16} /> Add a product
                </Link>
                <Link className="studio-hero-button" to="/studio/events/new">
                  <CalendarDays aria-hidden="true" size={16} /> Create an event
                </Link>
                <Link className="studio-hero-button" to="/studio/scan">
                  <ScanLine aria-hidden="true" size={16} /> Open scanner
                </Link>
              </div>
            </div>
          </section>

          <section aria-labelledby="studio-reading-title" className="studio-reading-card">
            <header className="studio-dashboard-panel-heading">
              <div>
                <span className="studio-eyebrow">Reading</span>
                <h2 id="studio-reading-title">Reading in the last 30 days</h2>
              </div>
            </header>
            {insightsError && (
              <p className="studio-dashboard-muted">Reading numbers are unavailable right now.</p>
            )}
            {!insights && !insightsError && (
              <p className="studio-dashboard-muted" role="status">Loading reading numbers…</p>
            )}
            {insights && (
              <div className="studio-reading-grid">
                <div className="studio-reading-stats">
                  <div>
                    <span>Views, last 7 days</span>
                    <strong>{insights.views_last_7.toLocaleString()}</strong>
                  </div>
                  <div>
                    <span>Views, last 30 days</span>
                    <strong>{insights.views_last_30.toLocaleString()}</strong>
                  </div>
                  <div>
                    <span>New subscribers this week</span>
                    <strong>{insights.new_subscribers.toLocaleString()}</strong>
                  </div>
                  <div>
                    <span>New members this week</span>
                    <strong>{insights.new_members.toLocaleString()}</strong>
                  </div>
                </div>
                {insights.daily.length > 0 && (
                  <svg
                    aria-label="Daily views in the last 14 days"
                    className="studio-reading-chart"
                    role="img"
                    viewBox={`0 0 ${insights.daily.length * 14} 48`}
                  >
                    {insights.daily.map((day, index) => {
                      const max = Math.max(1, ...insights.daily.map((item) => item.views))
                      const height = Math.max(2, (day.views / max) * 40)
                      return (
                        <rect
                          fill="currentColor"
                          height={height}
                          key={day.date}
                          rx={1}
                          width={10}
                          x={index * 14 + 2}
                          y={44 - height}
                        >
                          <title>{`${day.date}: ${day.views} views`}</title>
                        </rect>
                      )
                    })}
                  </svg>
                )}
                {insights.top_articles.length > 0 && (
                  <ol className="studio-reading-top">
                    {insights.top_articles.map((article) => (
                      <li key={article.id}>
                        <Link to={`/studio/articles/${article.id}/edit`}>{article.title}</Link>
                        <span>{article.views.toLocaleString()} views</span>
                      </li>
                    ))}
                  </ol>
                )}
              </div>
            )}
          </section>

          <div className="studio-dashboard-groups">
            <section aria-labelledby="studio-group-today" className="studio-dashboard-group">
              <h2 id="studio-group-today">Today</h2>
              <div className="studio-dashboard-metrics">
                <Link className="studio-dashboard-metric" to="/studio/finance">
                  <span><Wallet aria-hidden="true" size={16} /> Today’s earnings</span>
                  <strong>{formatMembershipAmount(String(revenueToday || '0'), 'KES')}</strong>
                  <small>Confirmed payments since midnight, Nairobi time</small>
                </Link>
                {dashboard.summaryExtra && (
                  <Link className="studio-dashboard-metric" to="/studio/community">
                    <span><ShieldAlert aria-hidden="true" size={16} /> Needs attention</span>
                    <strong>
                      {dashboard.summaryExtra.pendingPayments + dashboard.summaryExtra.openCommunityReports}
                    </strong>
                    <small>
                      {dashboard.summaryExtra.pendingPayments} pending payments ·{' '}
                      {dashboard.summaryExtra.openCommunityReports} open reports
                    </small>
                  </Link>
                )}
              </div>
            </section>

            <section aria-labelledby="studio-group-audience" className="studio-dashboard-group">
              <h2 id="studio-group-audience">Audience</h2>
              <div className="studio-dashboard-metrics">
                <Link className="studio-dashboard-metric" to="/studio/readers">
                  <span><Users aria-hidden="true" size={16} /> Registered readers</span>
                  <strong>{dashboard.summary.registeredReaders.toLocaleString()}</strong>
                  <small>Reader accounts on the publication</small>
                </Link>
                <Link className="studio-dashboard-metric" to="/studio/memberships">
                  <span><Gift aria-hidden="true" size={16} /> Active memberships</span>
                  <strong>{dashboard.summary.activeMemberships.toLocaleString()}</strong>
                  <small>Within their current membership period</small>
                </Link>
                {dashboard.summaryExtra?.newReadersThisMonth !== undefined && (
                  <Link className="studio-dashboard-metric" to="/studio/readers">
                    <span><UserPlus aria-hidden="true" size={16} /> New readers this month</span>
                    <strong>{dashboard.summaryExtra.newReadersThisMonth}</strong>
                    <small>Joined since the start of the month</small>
                  </Link>
                )}
              </div>
            </section>

            <section aria-labelledby="studio-group-content" className="studio-dashboard-group">
              <h2 id="studio-group-content">Content</h2>
              <div className="studio-dashboard-metrics">
                <Link className="studio-dashboard-metric" to="/studio/articles">
                  <span><BookOpen aria-hidden="true" size={16} /> Published articles</span>
                  <strong>{dashboard.summary.publishedArticles.toLocaleString()}</strong>
                  <small>Currently published</small>
                </Link>
                <Link className="studio-dashboard-metric" to="/studio/articles">
                  <span><FileText aria-hidden="true" size={16} /> Draft articles</span>
                  <strong>{dashboard.summary.draftArticles.toLocaleString()}</strong>
                  <small>Saved as drafts</small>
                </Link>
                {dashboard.summaryExtra && (
                  <Link className="studio-dashboard-metric" to="/studio/articles">
                    <span><CalendarClock aria-hidden="true" size={16} /> Scheduled articles</span>
                    <strong>{dashboard.summaryExtra.scheduledArticles}</strong>
                    <small>Set to publish later</small>
                  </Link>
                )}
                {dashboard.summaryExtra && (
                  <Link className="studio-dashboard-metric" to="/studio/events">
                    <span><CalendarDays aria-hidden="true" size={16} /> Upcoming events</span>
                    <strong>{dashboard.summaryExtra.upcomingEvents}</strong>
                    <small>Not yet started</small>
                  </Link>
                )}
                <Link className="studio-dashboard-metric" to="/studio/promotions">
                  <span><Gift aria-hidden="true" size={16} /> Promotions</span>
                  <strong>{dashboard.summary.promotions.toLocaleString()}</strong>
                  <small>{dashboard.summary.eligiblePromotions} currently eligible</small>
                </Link>
              </div>
            </section>
          </div>

          {showChecklist && (
            <section aria-labelledby="studio-getting-started-title" className="studio-getting-started">
              <header className="studio-dashboard-panel-heading">
                <div>
                  <span className="studio-eyebrow">
                    {checklistDone} of {checklistItems.length} done
                  </span>
                  <h2 id="studio-getting-started-title">Getting started</h2>
                </div>
                <button
                  className="studio-dashboard-link"
                  onClick={dismissChecklist}
                  type="button"
                >
                  Dismiss
                </button>
              </header>
              <ul className="studio-getting-started-list">
                {checklistItems.map((item) => (
                  <li className={item.done ? 'is-done' : ''} key={item.to}>
                    <Link to={item.to}>
                      <span aria-hidden="true" className="studio-getting-started-tick">
                        {item.done ? <Check size={14} /> : null}
                      </span>
                      <span>{item.label}</span>
                      <span className="studio-getting-started-state">
                        {item.done ? 'Done' : 'Open'}
                      </span>
                    </Link>
                  </li>
                ))}
              </ul>
            </section>
          )}

          {dashboard.summaryExtra?.needsAttention && dashboard.summaryExtra.needsAttention.length > 0 && (
            <section aria-labelledby="studio-needs-attention-title" className="studio-dashboard-panel">
              <h2 id="studio-needs-attention-title">Needs attention</h2>
              <ul className="studio-dashboard-record-list">
                {dashboard.summaryExtra.needsAttention.map((row, index) => (
                  <li key={`${row.kind}-${index}`}>
                    <span><strong>{row.label}</strong></span>
                    <span className="studio-dashboard-record-meta">
                      <strong>{formatMembershipAmount(row.amount, 'KES')}</strong>
                    </span>
                  </li>
                ))}
              </ul>
            </section>
          )}

          <section
            aria-labelledby="studio-revenue-title"
            className="studio-dashboard-panel"
          >
            <header className="studio-dashboard-panel-heading">
              <div>
                <span className="studio-eyebrow">Confirmed payments</span>
                <h2 id="studio-revenue-title">Revenue by category</h2>
                <p>
                  {dashboard.financialPeriod.label} ·{' '}
                  {dashboard.financialPeriod.timezone}
                </p>
              </div>
              <Link className="studio-dashboard-link" to="/studio/transactions">
                View transactions <ArrowRight aria-hidden="true" size={15} />
              </Link>
            </header>
            <div className="studio-revenue-grid">
              <div>
                <h3>Memberships</h3>
                <RevenueRows lines={dashboard.revenue.memberships} />
              </div>
              <div>
                <h3>Article purchases</h3>
                <RevenueRows lines={dashboard.revenue.articlePurchases} />
              </div>
            </div>
            <p className="studio-dashboard-footnote">
              Totals include successful transactions confirmed
              during this period. Amounts are shown separately by currency.
            </p>
          </section>

          <div className="studio-dashboard-lower-grid">
            <section
              aria-labelledby="studio-recent-transactions-title"
              className="studio-dashboard-panel"
            >
              <header className="studio-dashboard-panel-heading">
                <div>
                  <span className="studio-eyebrow">Latest records</span>
                  <h2 id="studio-recent-transactions-title">Recent transactions</h2>
                </div>
                <Link
                  aria-label="View all transactions"
                  className="studio-dashboard-icon-link"
                  to="/studio/transactions"
                >
                  <ArrowRight aria-hidden="true" size={16} />
                </Link>
              </header>
              {dashboard.recentTransactions.length > 0 ? (
                <ul className="studio-dashboard-record-list">
                  {dashboard.recentTransactions.map((transaction) => (
                    <li key={transaction.id}>
                      <span>
                        <strong>{transaction.reader.displayName || transaction.reader.email}</strong>
                        <small>
                          {transaction.transactionType.toLowerCase().replaceAll('_', ' ')}
                          {' · '}
                          {formatMembershipDate(transaction.createdAt)}
                        </small>
                      </span>
                      <span className="studio-dashboard-record-meta">
                        <strong>{formatMembershipAmount(transaction.amount, transaction.currency)}</strong>
                        <span className={`studio-membership-status is-${transaction.status.toLowerCase()}`}>
                          {membershipStatusLabel(transaction.status)}
                        </span>
                      </span>
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="studio-dashboard-muted">No payment transactions have been recorded.</p>
              )}
            </section>

            <section
              aria-labelledby="studio-recent-readers-title"
              className="studio-dashboard-panel"
            >
              <header className="studio-dashboard-panel-heading">
                <div>
                  <span className="studio-eyebrow">Recently joined</span>
                  <h2 id="studio-recent-readers-title">Reader registrations</h2>
                </div>
                <Link
                  aria-label="View all readers"
                  className="studio-dashboard-icon-link"
                  to="/studio/readers"
                >
                  <ArrowRight aria-hidden="true" size={16} />
                </Link>
              </header>
              {dashboard.recentReaders.length > 0 ? (
                <ul className="studio-dashboard-record-list">
                  {dashboard.recentReaders.map((reader) => (
                    <li key={reader.id}>
                      <Link to={`/studio/readers/${reader.id}`}>
                        <strong>{reader.displayName || reader.email}</strong>
                        <small>{reader.email}</small>
                      </Link>
                      <small>{formatMembershipDate(reader.createdAt)}</small>
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="studio-dashboard-muted">No reader accounts have registered yet.</p>
              )}
            </section>

            <section
              aria-labelledby="studio-community-activity-title"
              className="studio-dashboard-panel"
            >
              <header className="studio-dashboard-panel-heading">
                <div>
                  <span className="studio-eyebrow">Reader conversation</span>
                  <h2 id="studio-community-activity-title">Recent community activity</h2>
                </div>
                <Link
                  aria-label="Moderate community"
                  className="studio-dashboard-icon-link"
                  to="/studio/community"
                >
                  <ArrowRight aria-hidden="true" size={16} />
                </Link>
              </header>
              {dashboard.recentCommunityActivity.length > 0 ? (
                <ul className="studio-dashboard-record-list">
                  {dashboard.recentCommunityActivity.map((activity) => (
                    <li key={activity.id}>
                      <span>
                        <strong>{activity.readerName}</strong>
                        <small>{activity.articleTitle}</small>
                        <small>{activity.content}</small>
                      </span>
                      <span className={`studio-membership-status is-${activity.status.toLowerCase()}`}>
                        {membershipStatusLabel(activity.status)}
                      </span>
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="studio-dashboard-muted">
                  {dashboardQuery.data.recentCommunityActivity.length === 0
                    ? 'No recent comments are available.'
                    : 'Community activity is unavailable.'}
                </p>
              )}
            </section>
          </div>
        </>
      )}
      </div>
    </section>
  )
}

export default StudioDashboardPage