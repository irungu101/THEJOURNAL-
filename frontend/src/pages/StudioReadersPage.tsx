import { ArrowLeft, ArrowRight, Search } from 'lucide-react'
import { useState } from 'react'
import type { FormEvent } from 'react'
import { Link, useParams } from 'react-router-dom'
import { ApiError } from '../features/auth/apiClient'
import {
  formatMembershipAmount,
  formatMembershipDate,
  membershipStatusLabel,
} from '../features/memberships/membershipUtils'
import {
  useStudioReaders,
  useStudioReader,
  useStudioReaderMemberships,
  useStudioReaderPurchases,
  useStudioReaderTransactions,
  useStudioReaderEntitlements,
} from '../features/studio/studioQueries'
import type { StudioReader, StudioReaderStatus } from '../features/studio/studioTypes'
import './StudioReaders.css'

const pageSize = 20

function errorText(error: unknown) {
  return error instanceof ApiError
    ? error.message
    : 'Reader information is temporarily unavailable.'
}

function Pagination({
  count,
  page,
  onChange,
}: {
  count: number
  page: number
  onChange: (page: number) => void
}) {
  const pages = Math.max(1, Math.ceil(count / pageSize))
  if (pages <= 1) return null

  return (
    <nav aria-label="Reader pages" className="studio-reader-pagination">
      <button
        disabled={page <= 1}
        onClick={() => onChange(page - 1)}
        type="button"
      >
        <ArrowLeft aria-hidden="true" size={14} /> Previous
      </button>
      <span>Page {page} of {pages}</span>
      <button
        disabled={page >= pages}
        onClick={() => onChange(page + 1)}
        type="button"
      >
        Next <ArrowRight aria-hidden="true" size={14} />
      </button>
    </nav>
  )
}

function ReaderIdentity({ reader }: { reader: StudioReader }) {
  return (
    <span className="studio-reader-identity">
      <strong>{reader.displayName || 'Reader'}</strong>
      <small>{reader.email}</small>
    </span>
  )
}

function StudioReadersPage() {
  const [searchInput, setSearchInput] = useState('')
  const [search, setSearch] = useState('')
  const [status, setStatus] = useState<StudioReaderStatus>('')
  const [page, setPage] = useState(1)
  const readersQuery = useStudioReaders({
    search,
    status,
    page,
    pageSize,
  })

  function submitSearch(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setSearch(searchInput.trim())
    setPage(1)
  }

  function changeStatus(value: StudioReaderStatus) {
    setStatus(value)
    setPage(1)
  }

  return (
    <section aria-labelledby="studio-page-title" className="studio-section-page studio-readers-page">
      <header className="studio-page-heading">
        <span className="studio-eyebrow">Reader relationships</span>
        <h1 id="studio-page-title">Readers</h1>
        <p>Find reader accounts and review their membership, purchase, payment, and access history.</p>
      </header>

      <div className="studio-reader-controls">
        <form className="studio-reader-search" onSubmit={submitSearch}>
          <label htmlFor="studio-reader-search">Search readers</label>
          <div>
            <input
              autoComplete="off"
              id="studio-reader-search"
              onChange={(event) => setSearchInput(event.target.value)}
              placeholder="Name or email"
              type="search"
              value={searchInput}
            />
            <button aria-label="Search readers" type="submit">
              <Search aria-hidden="true" size={16} />
            </button>
          </div>
        </form>
        <label className="studio-reader-status-filter" htmlFor="studio-reader-status">
          Account status
          <select
            id="studio-reader-status"
            onChange={(event) => changeStatus(event.target.value as StudioReaderStatus)}
            value={status}
          >
            <option value="">All readers</option>
            <option value="active">Active</option>
            <option value="inactive">Inactive</option>
          </select>
        </label>
      </div>

      {readersQuery.isPending && (
        <p className="studio-reader-state" role="status">Loading readers…</p>
      )}
      {readersQuery.isError && (
        <div className="studio-reader-state studio-reader-error" role="alert">
          {errorText(readersQuery.error)}
          <button
            className="studio-membership-secondary"
            disabled={readersQuery.isFetching}
            onClick={() => void readersQuery.refetch()}
            type="button"
          >
            Try again
          </button>
        </div>
      )}
      {readersQuery.data && (
        <>
          <div className="studio-reader-result-count" aria-live="polite">
            {readersQuery.data.count.toLocaleString()} reader
            {readersQuery.data.count === 1 ? '' : 's'}
          </div>
          {readersQuery.data.results.length > 0 ? (
            <div className="studio-data-table-wrap">
              <table className="studio-data-table">
                <thead>
                  <tr>
                    <th scope="col">Reader</th>
                    <th scope="col">Joined</th>
                    <th scope="col">Account</th>
                    <th scope="col"><span className="sr-only">Details</span></th>
                  </tr>
                </thead>
                <tbody>
                  {readersQuery.data.results.map((reader) => (
                    <tr key={reader.id}>
                      <td><ReaderIdentity reader={reader} /></td>
                      <td>{formatMembershipDate(reader.createdAt)}</td>
                      <td>
                        <span className={`studio-membership-status is-${reader.isActive ? 'active' : 'inactive'}`}>
                          {reader.isActive ? 'Active' : 'Inactive'}
                        </span>
                      </td>
                      <td>
                        <Link
                          aria-label={`View ${reader.displayName || reader.email}`}
                          className="studio-reader-view-link"
                          to={`/studio/readers/${reader.id}`}
                        >
                          View <ArrowRight aria-hidden="true" size={14} />
                        </Link>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <div className="studio-reader-state">
              No readers match these filters.
            </div>
          )}
          <Pagination
            count={readersQuery.data.count}
            onChange={setPage}
            page={page}
          />
        </>
      )}
    </section>
  )
}

export default StudioReadersPage

const historyTabs = [
  { key: 'memberships', label: 'Memberships' },
  { key: 'purchases', label: 'Article purchases' },
  { key: 'transactions', label: 'Transactions' },
  { key: 'entitlements', label: 'Entitlements' },
] as const

type ReaderHistoryTab = (typeof historyTabs)[number]['key']

function StudioReaderDetailPage({ readerId }: { readerId: number }) {
  const [tab, setTab] = useState<ReaderHistoryTab>('memberships')
  const [page, setPage] = useState(1)
  const readerQuery = useStudioReader(readerId)
  const memberships = useStudioReaderMemberships(readerId, page, tab === 'memberships')
  const purchases = useStudioReaderPurchases(readerId, page, tab === 'purchases')
  const transactions = useStudioReaderTransactions(readerId, page, tab === 'transactions')
  const entitlements = useStudioReaderEntitlements(readerId, page, tab === 'entitlements')
  const queries = { memberships, purchases, transactions, entitlements }
  const activeQuery = queries[tab]

  function selectTab(nextTab: ReaderHistoryTab) {
    setTab(nextTab)
    setPage(1)
  }

  return (
    <section aria-labelledby="studio-reader-detail-title" className="studio-section-page studio-readers-page">
      <Link className="studio-reader-back-link" to="/studio/readers">
        <ArrowLeft aria-hidden="true" size={15} /> All readers
      </Link>
      <header className="studio-page-heading">
        <span className="studio-eyebrow">Reader account</span>
        <h1 id="studio-reader-detail-title">
          {readerQuery.data?.displayName || readerQuery.data?.email || 'Reader history'}
        </h1>
        <p>Financial references and private provider metadata are not displayed here.</p>
      </header>

      {readerQuery.isPending && <p className="studio-reader-state" role="status">Loading reader account…</p>}
      {readerQuery.isError && <p className="studio-reader-state studio-reader-error" role="alert">{errorText(readerQuery.error)}</p>}
      {readerQuery.data && (
        <div className="studio-reader-profile">
          <strong>{readerQuery.data.displayName || 'Reader'}</strong>
          <span>{readerQuery.data.email}</span>
          <small>
            {readerQuery.data.isActive ? 'Active account' : 'Inactive account'}
            {' · Joined '}
            {formatMembershipDate(readerQuery.data.createdAt)}
          </small>
        </div>
      )}

      <nav aria-label="Reader history categories" className="studio-reader-tabs">
        {historyTabs.map(({ key, label }) => (
          <button
            aria-current={tab === key ? 'page' : undefined}
            className={tab === key ? 'is-selected' : ''}
            key={key}
            onClick={() => selectTab(key)}
            type="button"
          >
            {label}
          </button>
        ))}
      </nav>

      {activeQuery.isPending && <p className="studio-reader-state" role="status">Loading {tab}…</p>}
      {activeQuery.isError && (
        <div className="studio-reader-state studio-reader-error" role="alert">
          {errorText(activeQuery.error)}
          <button
            className="studio-membership-secondary"
            disabled={activeQuery.isFetching}
            onClick={() => void activeQuery.refetch()}
            type="button"
          >
            Try again
          </button>
        </div>
      )}

      {tab === 'memberships' && memberships.data && (
        <div className="studio-reader-history-list">
          {memberships.data.results.length ? memberships.data.results.map((item) => (
            <article className="studio-reader-history-card" key={item.id}>
              <div>
                <strong>{item.planName}</strong>
                <small>{item.billingInterval} · Added {formatMembershipDate(item.createdAt)}</small>
                <small>Period: {formatMembershipDate(item.periodStart)} – {formatMembershipDate(item.periodEnd)}</small>
              </div>
              <span className={`studio-membership-status is-${item.status.toLowerCase()}`}>
                {membershipStatusLabel(item.status)}
              </span>
            </article>
          )) : <p className="studio-reader-state">No membership history is recorded.</p>}
          <Pagination count={memberships.data.count} onChange={setPage} page={page} />
        </div>
      )}

      {tab === 'purchases' && purchases.data && (
        <div className="studio-reader-history-list">
          {purchases.data.results.length ? purchases.data.results.map((item) => (
            <article className="studio-reader-history-card" key={item.id}>
              <div>
                <strong>{item.articleTitle}</strong>
                <small>Purchase date: {formatMembershipDate(item.purchasedAt)}</small>
              </div>
              <span className="studio-reader-history-value">
                <strong>{formatMembershipAmount(item.amount, item.currency)}</strong>
                <span className={`studio-membership-status is-${item.status.toLowerCase()}`}>
                  {membershipStatusLabel(item.status)}
                </span>
              </span>
            </article>
          )) : <p className="studio-reader-state">No article purchases are recorded.</p>}
          <Pagination count={purchases.data.count} onChange={setPage} page={page} />
        </div>
      )}

      {tab === 'transactions' && transactions.data && (
        <div className="studio-reader-history-list">
          {transactions.data.results.length ? transactions.data.results.map((item) => (
            <article className="studio-reader-history-card" key={item.id}>
              <div>
                <strong>{item.relatedMembershipPlan || membershipStatusLabel(item.transactionType)}</strong>
                <small>Reference: {item.internalReference}</small>
                <small>Created: {formatMembershipDate(item.createdAt)}</small>
              </div>
              <span className="studio-reader-history-value">
                <strong>{formatMembershipAmount(item.amount, item.currency)}</strong>
                <span className={`studio-membership-status is-${item.status.toLowerCase()}`}>
                  {membershipStatusLabel(item.status)}
                </span>
              </span>
            </article>
          )) : <p className="studio-reader-state">No payment transactions are recorded.</p>}
          <Pagination count={transactions.data.count} onChange={setPage} page={page} />
        </div>
      )}

      {tab === 'entitlements' && entitlements.data && (
        <div className="studio-reader-history-list">
          {entitlements.data.results.length ? entitlements.data.results.map((item) => (
            <article className="studio-reader-history-card" key={item.id}>
              <div>
                <strong>{membershipStatusLabel(item.kind)} access</strong>
                <small>From {formatMembershipDate(item.startsAt)} to {formatMembershipDate(item.endsAt)}</small>
              </div>
              <span className={`studio-membership-status is-${item.isActiveAt ? 'active' : item.status.toLowerCase()}`}>
                {item.isActiveAt ? 'Currently active' : membershipStatusLabel(item.status)}
              </span>
            </article>
          )) : <p className="studio-reader-state">No entitlements are recorded.</p>}
          <Pagination count={entitlements.data.count} onChange={setPage} page={page} />
        </div>
      )}
    </section>
  )
}

export { StudioReaderDetailPage }

export function StudioReaderDetailRoute() {
  const { readerId: rawReaderId } = useParams()
  const readerId = rawReaderId && /^\d+$/.test(rawReaderId)
    ? Number(rawReaderId)
    : undefined

  if (!readerId || !Number.isSafeInteger(readerId)) {
    return (
      <section aria-labelledby="studio-reader-detail-title" className="studio-section-page">
        <header className="studio-page-heading">
          <span className="studio-eyebrow">Reader account</span>
          <h1 id="studio-reader-detail-title">Reader not found</h1>
          <p>The requested reader account could not be identified.</p>
        </header>
        <Link className="studio-reader-back-link" to="/studio/readers">
          <ArrowLeft aria-hidden="true" size={15} /> All readers
        </Link>
      </section>
    )
  }

  return <StudioReaderDetailPage readerId={readerId} />
}
