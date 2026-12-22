import { RefreshCw } from 'lucide-react'
import { useEffect, useState } from 'react'
import { ApiError } from '../features/auth/apiClient'
import { Button, FormField, Input, Select } from '../components/ui/StudioForm'
import { financeApi } from '../features/studio/financeApi'
import type { FinanceDashboard, FinanceTransactionPage } from '../features/studio/financeApi'

const RANGE_OPTIONS = [
  { value: 'today', label: 'Today' },
  { value: '7d', label: 'Last 7 days' },
  { value: '30d', label: 'Last 30 days' },
  { value: 'this_month', label: 'This month' },
  { value: 'last_month', label: 'Last month' },
  { value: 'this_year', label: 'This year' },
  { value: 'custom', label: 'Custom' },
]

export function formatWholeKes(value: string | number | null | undefined) {
  const numeric = Number(value)
  if (!Number.isFinite(numeric)) return 'KES 0'
  return `KES ${Math.round(numeric).toLocaleString('en-KE')}`
}

export function FinanceCards({ cards }: { cards: FinanceDashboard['cards'] | undefined }) {
  const safe = cards ?? { today: '0.00', this_week: '0.00', this_month: '0.00', all_time: '0.00', pending: '0.00' }
  return (
    <div className="finance-cards">
      <article className="finance-card is-hero">
        <span className="eyebrow">Total revenue all time</span>
        <strong>{formatWholeKes(safe.all_time)}</strong>
      </article>
      <article className="finance-card">
        <span className="eyebrow">This month</span>
        <strong>{formatWholeKes(safe.this_month)}</strong>
      </article>
      <article className="finance-card">
        <span className="eyebrow">This week</span>
        <strong>{formatWholeKes(safe.this_week)}</strong>
      </article>
      <article className="finance-card">
        <span className="eyebrow">Today</span>
        <strong>{formatWholeKes(safe.today)}</strong>
      </article>
      <article className="finance-card is-pending">
        <span className="eyebrow">Pending (smaller)</span>
        <strong>{formatWholeKes(safe.pending)}</strong>
      </article>
    </div>
  )
}

function RangeFilter({
  range,
  setRange,
  start,
  setStart,
  end,
  setEnd,
}: {
  range: string
  setRange: (value: string) => void
  start: string
  setStart: (value: string) => void
  end: string
  setEnd: (value: string) => void
}) {
  return (
    <div className="finance-range">
      <FormField label="Date range">
        <Select aria-label="Date range" onChange={(event) => setRange(event.target.value)} value={range}>
          {RANGE_OPTIONS.map((option) => (
            <option key={option.value} value={option.value}>
              {option.label}
            </option>
          ))}
        </Select>
      </FormField>
      {range === 'custom' && (
        <>
          <FormField label="From">
            <Input aria-label="From" onChange={(event) => setStart(event.target.value)} type="date" value={start} />
          </FormField>
          <FormField label="To">
            <Input aria-label="To" onChange={(event) => setEnd(event.target.value)} type="date" value={end} />
          </FormField>
        </>
      )}
    </div>
  )
}

export default function FinanceDashboardSection() {
  const [range, setRange] = useState('30d')
  const [start, setStart] = useState('')
  const [end, setEnd] = useState('')
  const [dashboard, setDashboard] = useState<FinanceDashboard | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [searchInput, setSearchInput] = useState('')
  const [search, setSearch] = useState('')
  const [txType, setTxType] = useState('all')
  const [page, setPage] = useState(1)
  const [transactions, setTransactions] = useState<FinanceTransactionPage | null>(null)
  const [txLoading, setTxLoading] = useState(true)
  const [txError, setTxError] = useState('')

  async function loadDashboard() {
    if (range === 'custom' && (!start || !end)) return
    setLoading(true)
    setError('')
    try {
      setDashboard(await financeApi.getDashboard(range, start, end))
    } catch (caught) {
      setError(caught instanceof ApiError ? caught.message : 'Finance figures could not be loaded.')
    } finally {
      setLoading(false)
    }
  }

  async function loadTransactions(targetPage = page) {
    if (range === 'custom' && (!start || !end)) return
    setTxLoading(true)
    setTxError('')
    try {
      setTransactions(
        await financeApi.getTransactions({
          range,
          start,
          end,
          search,
          type: txType,
          page: targetPage,
        }),
      )
      setPage(targetPage)
    } catch (caught) {
      setTxError(caught instanceof ApiError ? caught.message : 'Transactions could not be loaded.')
    } finally {
      setTxLoading(false)
    }
  }

  useEffect(() => {
    void loadDashboard()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [range, start, end])

  useEffect(() => {
    void loadTransactions(1)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [range, start, end, search, txType])

  const csvQuery = new URLSearchParams({ range, type: txType, export: 'csv' })
  if (range === 'custom') {
    if (start) csvQuery.set('start', start)
    if (end) csvQuery.set('end', end)
  }
  if (search) csvQuery.set('search', search)
  const csvHref = `/api/v1/studio/finance/transactions/?${csvQuery.toString()}`

  const chart = Array.isArray(dashboard?.chart) ? dashboard.chart : []
  const chartMax = Math.max(1, ...chart.map((point) => Number(point?.amount) || 0))
  const sources = Array.isArray(dashboard?.sources) ? dashboard.sources : []
  const topArticles = Array.isArray(dashboard?.top_articles) ? dashboard.top_articles : []
  const topProducts = Array.isArray(dashboard?.top_products) ? dashboard.top_products : []
  const topEvents = Array.isArray(dashboard?.top_events) ? dashboard.top_events : []
  const topReaders = Array.isArray(dashboard?.top_readers) ? dashboard.top_readers : []
  const operational = dashboard?.operational ?? {
    orders_awaiting_collection: 0,
    payments_needing_attention: 0,
    low_stock_products: 0,
    upcoming_events: [],
    value_given_away: '0.00',
    has_data: false,
  }
  const upcomingEvents = Array.isArray(operational.upcoming_events)
    ? operational.upcoming_events
    : []

  return (
    <section aria-labelledby="finance-dashboard-title" className="finance-dashboard">
      <div className="finance-dashboard-head">
        <h2 id="finance-dashboard-title">Revenue dashboard</h2>
        <RangeFilter
          end={end}
          range={range}
          setEnd={setEnd}
          setRange={(value) => {
            setRange(value)
            setPage(1)
          }}
          setStart={setStart}
          start={start}
        />
        <button
          className="button button-outline"
          disabled={loading}
          onClick={() => {
            void loadDashboard()
            void loadTransactions(1)
          }}
          type="button"
        >
          <RefreshCw aria-hidden="true" size={14} /> Refresh
        </button>
      </div>

      {loading && <p role="status">Loading revenue figures…</p>}
      {error && <p role="alert" className="finance-error">{error}</p>}

      {dashboard && !loading && (
        <>
          <FinanceCards cards={dashboard.cards} />

          <p className="finance-note">
            Net equals revenue. Complimentary access, failed, and pending payments are
            excluded from revenue totals. Days follow Africa/Nairobi time.
          </p>

          {!operational.has_data && (
            <div className="finance-zero">
              <strong>No revenue yet.</strong>
              <p>When a reader buys an article, pass, shop item, or event ticket, the numbers will appear here.</p>
            </div>
          )}

          <div className="finance-grid">
            <article className="finance-panel">
              <h3>Revenue by source</h3>
              <p className="finance-panel-total">
                Selected range: <strong>{formatWholeKes(dashboard.range_total)}</strong>
              </p>
              <div className="studio-data-table-wrap">
                <table className="studio-data-table">
                  <thead>
                    <tr>
                      <th>Source</th>
                      <th>Count</th>
                      <th>Amount</th>
                      <th>Share</th>
                    </tr>
                  </thead>
                  <tbody>
                    {sources.map((source) => (
                      <tr key={source.source}>
                        <td>{source.label}</td>
                        <td>{source.count}</td>
                        <td>{formatWholeKes(source.amount)}</td>
                        <td>{Number(source.share || 0).toFixed(1)}%</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </article>

            <article className="finance-panel">
              <h3>Revenue over time</h3>
              {chart.length === 0 ? (
                <p className="finance-note">No days in this range.</p>
              ) : (
                <div aria-label="Revenue over time chart" className="finance-chart" role="img">
                  {chart.slice(-31).map((point) => {
                    const height = Math.max(2, Math.round(((Number(point.amount) || 0) / chartMax) * 100))
                    return (
                      <div className="finance-bar" key={point.date} title={`${point.date}: ${formatWholeKes(point.amount)}`}>
                        <i style={{ height: `${height}%` }} />
                      </div>
                    )
                  })}
                </div>
              )}
            </article>
          </div>

          <div className="finance-grid">
            <article className="finance-panel">
              <h3>Top articles</h3>
              {topArticles.length === 0 ? (
                <p className="finance-note">No article sales in this range.</p>
              ) : (
                <ul className="finance-rank">
                  {topArticles.map((row) => (
                    <li key={row.slug}>
                      <span className="finance-rank-title">{row.title} <small>{row.count} sold</small></span>
                      <strong className="finance-rank-amount">{formatWholeKes(row.amount)}</strong>
                    </li>
                  ))}
                </ul>
              )}
            </article>
            <article className="finance-panel">
              <h3>Top products</h3>
              {topProducts.length === 0 ? (
                <p className="finance-note">No shop sales in this range.</p>
              ) : (
                <ul className="finance-rank">
                  {topProducts.map((row) => (
                    <li key={row.name}>
                      <span className="finance-rank-title">{row.name} <small>{row.quantity} sold</small></span>
                      <strong className="finance-rank-amount">{formatWholeKes(row.amount)}</strong>
                    </li>
                  ))}
                </ul>
              )}
            </article>
            <article className="finance-panel">
              <h3>Top events</h3>
              {topEvents.length === 0 ? (
                <p className="finance-note">No ticket sales in this range.</p>
              ) : (
                <ul className="finance-rank">
                  {topEvents.map((row) => (
                    <li key={row.title}>
                      <span className="finance-rank-title">{row.title} <small>{row.orders} orders · {row.tickets} tickets</small></span>
                      <strong className="finance-rank-amount">{formatWholeKes(row.amount)}</strong>
                    </li>
                  ))}
                </ul>
              )}
            </article>
            <article className="finance-panel">
              <h3>Top paying readers</h3>
              {topReaders.length === 0 ? (
                <p className="finance-note">No paying readers in this range yet.</p>
              ) : (
                <ul className="finance-rank">
                  {topReaders.map((row) => (
                    <li key={row.reader_id}>
                      <span className="finance-rank-title">{row.name || row.email} <small>{row.count} payments</small></span>
                      <strong className="finance-rank-amount">{formatWholeKes(row.amount)}</strong>
                    </li>
                  ))}
                </ul>
              )}
            </article>
          </div>

          <article className="finance-panel">
            <h3>Operational numbers</h3>
            <div className="finance-ops">
              <div><span>Orders awaiting collection</span><strong>{operational.orders_awaiting_collection ?? 0}</strong></div>
              <div><span>Payments needing attention</span><strong>{operational.payments_needing_attention ?? 0}</strong></div>
              <div><span>Low-stock products</span><strong>{operational.low_stock_products ?? 0}</strong></div>
              <div><span>Value given away (estimate)</span><strong>{formatWholeKes(operational.value_given_away)}</strong></div>
            </div>
            {upcomingEvents.length > 0 && (
              <>
                <h4>Upcoming events with tickets sold</h4>
                <ul className="finance-rank">
                  {upcomingEvents.map((event) => (
                    <li key={event.id}>
                      <span>{event.title}</span>
                      <strong>{event.tickets_sold} ticket{event.tickets_sold === 1 ? '' : 's'} sold</strong>
                    </li>
                  ))}
                </ul>
              </>
            )}
          </article>
        </>
      )}

      <article className="finance-panel">
        <h3>Unified transactions</h3>
        <form
          className="finance-tx-filters"
          onSubmit={(event) => {
            event.preventDefault()
            setSearch(searchInput.trim())
          }}
        >
          <FormField label="Search reference, description or customer">
            <Input
              aria-label="Search reference, description or customer"
              onChange={(event) => setSearchInput(event.target.value)}
              value={searchInput}
            />
          </FormField>
          <FormField label="Type">
            <Select aria-label="Type" onChange={(event) => setTxType(event.target.value)} value={txType}>
              <option value="all">All types</option>
              <option value="articles">Articles</option>
              <option value="memberships">Memberships</option>
              <option value="shop">Shop orders</option>
              <option value="events">Event tickets</option>
            </Select>
          </FormField>
          <Button type="submit" variant="secondary">Search</Button>
          <a className="button button-outline" href={csvHref}>Export CSV</a>
        </form>
        {txLoading && <p role="status">Loading transactions…</p>}
        {txError && <p role="alert" className="finance-error">{txError}</p>}
        {transactions && (transactions.results ?? []).length === 0 && !txLoading && (
          <p className="finance-note">No transactions match these filters.</p>
        )}
        {transactions && (transactions.results ?? []).length > 0 && (
          <>
            <div className="studio-data-table-wrap">
              <table className="studio-data-table">
                <thead>
                  <tr>
                    <th>When (Nairobi)</th>
                    <th>Reference</th>
                    <th>Type</th>
                    <th>Description</th>
                    <th>Customer</th>
                    <th>Amount</th>
                  </tr>
                </thead>
                <tbody>
                  {(transactions.results ?? []).map((row) => (
                    <tr key={row.reference}>
                      <td>{new Date(row.created_at).toLocaleString('en-KE', { timeZone: 'Africa/Nairobi' })}</td>
                      <td><code>{row.reference}</code></td>
                      <td>{row.type}</td>
                      <td>{row.description}</td>
                      <td>{row.customer || '—'}</td>
                      <td>{formatWholeKes(row.amount)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <div className="finance-pagination">
              <button
                className="button button-outline"
                disabled={page <= 1 || txLoading}
                onClick={() => void loadTransactions(page - 1)}
                type="button"
              >
                Previous
              </button>
              <span>Page {transactions.page} · {transactions.count} total</span>
              <button
                className="button button-outline"
                disabled={!transactions.has_more || txLoading}
                onClick={() => void loadTransactions(page + 1)}
                type="button"
              >
                Next
              </button>
            </div>
          </>
        )}
      </article>
    </section>
  )
}
