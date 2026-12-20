import {
  ArrowRight,
  BookOpen,
  FileText,
  Gift,
  RefreshCw,
  Users,
} from 'lucide-react'
import { Link } from 'react-router-dom'
import { ApiError } from '../features/auth/apiClient'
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

function StudioDashboardPage() {
  const dashboardQuery = useStudioDashboard()
  const dashboard = dashboardQuery.data

  return (
    <section
      aria-labelledby="studio-page-title"
      className="studio-section-page studio-dashboard-page"
    >
      <header className="studio-page-heading">
        <span className="studio-eyebrow">Publication workspace</span>
        <h1 id="studio-page-title">Studio overview</h1>
        <p>
          A current view of publication operations, based on records stored by
          the platform.
        </p>
      </header>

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
          <div className="studio-dashboard-metrics">
            <Link className="studio-dashboard-metric" to="/studio/readers">
              <span><Users aria-hidden="true" size={16} /> Registered readers</span>
              <strong>{dashboard.summary.registeredReaders.toLocaleString()}</strong>
              <small>Reader accounts on the publication</small>
            </Link>
            <Link className="studio-dashboard-metric" to="/studio/memberships">
              <span><Users aria-hidden="true" size={16} /> Active memberships</span>
              <strong>{dashboard.summary.activeMemberships.toLocaleString()}</strong>
              <small>Within their current membership period</small>
            </Link>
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
            <Link className="studio-dashboard-metric" to="/studio/promotions">
              <span><Gift aria-hidden="true" size={16} /> Promotions</span>
              <strong>{dashboard.summary.promotions.toLocaleString()}</strong>
              <small>{dashboard.summary.eligiblePromotions} currently eligible</small>
            </Link>
            {dashboard.todayRevenue && (
              <Link className="studio-dashboard-metric" to="/studio/finance">
                <span><BookOpen aria-hidden="true" size={16} /> Today’s earnings</span>
                <strong>
                  {[...dashboard.todayRevenue.memberships, ...dashboard.todayRevenue.articlePurchases]
                    .filter((line) => line.currency === 'KES')
                    .reduce((sum, line) => sum + Number(line.amount), 0) > 0
                    ? formatMembershipAmount(
                        String(
                          [...dashboard.todayRevenue.memberships, ...dashboard.todayRevenue.articlePurchases]
                            .filter((line) => line.currency === 'KES')
                            .reduce((sum, line) => sum + Number(line.amount), 0),
                        ),
                        'KES',
                      )
                    : 'KES 0'}
                </strong>
                <small>Confirmed payments today</small>
              </Link>
            )}
            {dashboard.summaryExtra && (
              <Link className="studio-dashboard-metric" to="/studio/community">
                <span><Users aria-hidden="true" size={16} /> Needs attention</span>
                <strong>
                  {dashboard.summaryExtra.pendingPayments + dashboard.summaryExtra.openCommunityReports}
                </strong>
                <small>
                  {dashboard.summaryExtra.pendingPayments} pending payments ·{' '}
                  {dashboard.summaryExtra.openCommunityReports} open reports
                </small>
              </Link>
            )}
            {dashboard.summaryExtra && (
              <Link className="studio-dashboard-metric" to="/studio/events">
                <span><FileText aria-hidden="true" size={16} /> Scheduled</span>
                <strong>{dashboard.summaryExtra.scheduledArticles}</strong>
                <small>{dashboard.summaryExtra.upcomingEvents} upcoming events</small>
              </Link>
            )}
            {dashboard.summaryExtra?.revenueToday !== undefined && (
              <Link className="studio-dashboard-metric" to="/studio/finance">
                <span><BookOpen aria-hidden="true" size={16} /> Revenue today</span>
                <strong>{formatMembershipAmount(dashboard.summaryExtra.revenueToday, 'KES')}</strong>
                <small>Nairobi day boundaries</small>
              </Link>
            )}
            {dashboard.summaryExtra?.ordersToPrepare !== undefined && (
              <Link className="studio-dashboard-metric" to="/studio/products">
                <span><Gift aria-hidden="true" size={16} /> Orders to prepare</span>
                <strong>{dashboard.summaryExtra.ordersToPrepare}</strong>
                <small>Paid or ready for collection</small>
              </Link>
            )}
          </div>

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
              Totals include successful, unrefunded transactions confirmed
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
    </section>
  )
}

export default StudioDashboardPage
