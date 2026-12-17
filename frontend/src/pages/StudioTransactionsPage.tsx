import { useState } from 'react'
import { ChevronLeft, ChevronRight, RefreshCw } from 'lucide-react'
import { ApiError } from '../features/auth/apiClient'
import { useCreatorTransactions } from '../features/memberships/membershipQueries'
import type {
  PaymentTransactionStatus,
  PaymentTransactionType,
} from '../features/memberships/membershipTypes'
import {
  formatMembershipAmount,
  formatMembershipDate,
  membershipReaderLabel,
  membershipStatusLabel,
} from '../features/memberships/membershipUtils'
import './StudioMemberships.css'

const pageSize = 20

const transactionStatuses: Array<{ value: PaymentTransactionStatus | ''; label: string }> = [
  { value: '', label: 'All statuses' },
  { value: 'PENDING', label: 'Pending' },
  { value: 'SUCCESSFUL', label: 'Successful' },
  { value: 'FAILED', label: 'Failed' },
  { value: 'REFUNDED', label: 'Refunded' },
]

const transactionTypes: Array<{ value: PaymentTransactionType | ''; label: string }> = [
  { value: '', label: 'All types' },
  { value: 'MEMBERSHIP_PURCHASE', label: 'Membership purchase' },
  { value: 'ARTICLE_PURCHASE', label: 'Article purchase' },
  { value: 'PRODUCT_PURCHASE', label: 'Product purchase' },
  { value: 'EVENT_TICKET', label: 'Event ticket' },
  { value: 'REFUND', label: 'Refund' },
  { value: 'OTHER', label: 'Other' },
]

function errorText(error: unknown) {
  return error instanceof ApiError
    ? error.message
    : error instanceof Error
      ? error.message
      : 'The request could not be completed.'
}

function StudioTransactionsPage() {
  const [status, setStatus] = useState<PaymentTransactionStatus | ''>('')
  const [transactionType, setTransactionType] = useState<PaymentTransactionType | ''>('')
  const [page, setPage] = useState(1)
  const transactionsQuery = useCreatorTransactions({
    status: status || undefined,
    transactionType: transactionType || undefined,
    page,
    pageSize,
  })
  const result = transactionsQuery.data
  const totalPages = Math.max(1, Math.ceil((result?.count ?? 0) / pageSize))

  return (
    <section aria-labelledby="studio-page-title" className="studio-section-page studio-memberships-page">
      <header className="studio-page-heading">
        <span className="studio-eyebrow">Publication finances</span>
        <h1 id="studio-page-title">Transactions</h1>
        <p>Read-only financial records associated with publication memberships and article purchases.</p>
      </header>

      <p className="studio-membership-note">
        Payment confirmation, refunds, and entitlement changes are not available in this workspace.
        No transaction controls are provided.
      </p>

      <section aria-labelledby="studio-transaction-records-title" className="studio-membership-panel">
        <header className="studio-membership-panel-heading">
          <div>
            <h2 id="studio-transaction-records-title">Payment transactions</h2>
            <p>References and statuses are displayed as recorded by the existing payment workflow.</p>
          </div>
        </header>

        <div className="studio-membership-filters">
          <label>
            <span>Status</span>
            <select
              onChange={(event) => {
                setStatus(event.target.value as PaymentTransactionStatus | '')
                setPage(1)
              }}
              value={status}
            >
              {transactionStatuses.map((item) => (
                <option key={item.value} value={item.value}>{item.label}</option>
              ))}
            </select>
          </label>
          <label>
            <span>Transaction type</span>
            <select
              onChange={(event) => {
                setTransactionType(event.target.value as PaymentTransactionType | '')
                setPage(1)
              }}
              value={transactionType}
            >
              {transactionTypes.map((item) => (
                <option key={item.value} value={item.value}>{item.label}</option>
              ))}
            </select>
          </label>
        </div>

        {transactionsQuery.isLoading ? (
          <div className="studio-membership-loading" role="status">Loading transactions…</div>
        ) : transactionsQuery.isError ? (
          <div className="studio-membership-empty" role="alert">
            <h3>Transactions are unavailable.</h3>
            <p>{errorText(transactionsQuery.error)}</p>
            <button
              className="studio-membership-secondary"
              disabled={transactionsQuery.isFetching}
              onClick={() => void transactionsQuery.refetch()}
              type="button"
            >
              <RefreshCw aria-hidden="true" size={15} /> Try again
            </button>
          </div>
        ) : result?.results.length ? (
          <>
            <div className="studio-data-table-wrap">
              <table className="studio-data-table">
                <caption className="sr-only">Payment transaction records</caption>
                <thead>
                  <tr>
                    <th scope="col">Reader</th>
                    <th scope="col">Type</th>
                    <th scope="col">Amount</th>
                    <th scope="col">Status</th>
                    <th scope="col">Reference</th>
                    <th scope="col">Recorded</th>
                  </tr>
                </thead>
                <tbody>
                  {result.results.map((transaction) => (
                    <tr key={transaction.id}>
                      <td>
                        <strong>{membershipReaderLabel(transaction.reader.displayName, transaction.reader.email)}</strong>
                        <small>{transaction.reader.email}</small>
                      </td>
                      <td>{transaction.transactionType.toLowerCase().replaceAll('_', ' ')}</td>
                      <td>{formatMembershipAmount(transaction.amount, transaction.currency)}</td>
                      <td>
                        <span className={`studio-membership-status is-${transaction.status.toLowerCase()}`}>
                          {membershipStatusLabel(transaction.status)}
                        </span>
                      </td>
                      <td>
                        <code>{transaction.externalReference || transaction.internalReference}</code>
                        {transaction.externalReference && (
                          <small>Internal: {transaction.internalReference}</small>
                        )}
                      </td>
                      <td>
                        {formatMembershipDate(transaction.createdAt)}
                        {transaction.confirmedAt && (
                          <small>Confirmed {formatMembershipDate(transaction.confirmedAt)}</small>
                        )}
                        {transaction.refundedAt && (
                          <small>Refunded {formatMembershipDate(transaction.refundedAt)}</small>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <Pagination
              count={result.count}
              page={page}
              totalPages={totalPages}
              disabled={transactionsQuery.isFetching}
              onPageChange={setPage}
            />
          </>
        ) : (
          <div className="studio-membership-empty">
            <h3>No transactions match these filters.</h3>
            <p>Records appear only when created by an existing payment operation.</p>
          </div>
        )}
      </section>
    </section>
  )
}

function Pagination({
  count,
  page,
  totalPages,
  disabled,
  onPageChange,
}: {
  count: number
  page: number
  totalPages: number
  disabled: boolean
  onPageChange: (page: number) => void
}) {
  if (totalPages <= 1) {
    return <p className="studio-membership-result-count">{count} {count === 1 ? 'record' : 'records'}</p>
  }

  return (
    <nav aria-label="Transaction pages" className="studio-membership-pagination">
      <button
        className="studio-membership-secondary"
        disabled={page <= 1 || disabled}
        onClick={() => onPageChange(page - 1)}
        type="button"
      >
        <ChevronLeft aria-hidden="true" size={15} /> Previous
      </button>
      <span>Page {page} of {totalPages}</span>
      <button
        className="studio-membership-secondary"
        disabled={page >= totalPages || disabled}
        onClick={() => onPageChange(page + 1)}
        type="button"
      >
        Next <ChevronRight aria-hidden="true" size={15} />
      </button>
    </nav>
  )
}

export default StudioTransactionsPage
