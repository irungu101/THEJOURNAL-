import { useState } from 'react'
import { ChevronLeft, ChevronRight, RefreshCw, RotateCw, ShieldCheck } from 'lucide-react'
import { ApiError } from '../features/auth/apiClient'
import {
  useResolveStudioPayment,
  useReverifyStudioPayment,
  useStudioPayments,
} from '../features/memberships/membershipQueries'
import type {
  CreatorPaymentTransaction,
  PaymentTransactionStatus,
  PaymentTransactionType,
  StudioReverifyOutcome,
} from '../features/memberships/membershipTypes'
import {
  formatMembershipAmount,
  formatMembershipDate,
  membershipReaderLabel,
} from '../features/memberships/membershipUtils'
import './StudioMemberships.css'

const pageSize = 20

const transactionStatuses: Array<{ value: PaymentTransactionStatus | ''; label: string }> = [
  { value: '', label: 'All statuses' },
  { value: 'PENDING', label: 'Confirming' },
  { value: 'SUCCESSFUL', label: 'Paid' },
  { value: 'MISMATCH', label: 'Held for review' },
  { value: 'FAILED', label: 'Failed' },
  { value: 'ABANDONED', label: 'Abandoned' },
  { value: 'REFUNDED', label: 'Reversed' },
]

const transactionTypes: Array<{ value: PaymentTransactionType | ''; label: string }> = [
  { value: '', label: 'All types' },
  { value: 'MEMBERSHIP_PURCHASE', label: 'Membership pass' },
  { value: 'ARTICLE_PURCHASE', label: 'Article' },
  { value: 'PRODUCT_PURCHASE', label: 'Shop order' },
  { value: 'EVENT_TICKET', label: 'Event ticket' },
  { value: 'REFUND', label: 'Reversal' },
  { value: 'OTHER', label: 'Other' },
]

const statusLabels: Record<PaymentTransactionStatus, string> = {
  PENDING: 'Confirming',
  SUCCESSFUL: 'Paid',
  MISMATCH: 'Held for review',
  FAILED: 'Failed',
  ABANDONED: 'Abandoned',
  REFUNDED: 'Reversed',
}

const statusTooltips: Record<PaymentTransactionStatus, string> = {
  PENDING: 'Waiting for Paystack to confirm this payment.',
  SUCCESSFUL: 'Payment confirmed and access granted.',
  MISMATCH: 'Paystack returned different details. Review before granting access.',
  FAILED: 'Paystack reports this payment did not go through.',
  ABANDONED: 'The buyer left checkout before paying.',
  REFUNDED: 'This payment was reversed.',
}

const outcomeMessages: Record<StudioReverifyOutcome, string> = {
  successful: 'Payment confirmed and access granted.',
  pending: 'Paystack still shows this payment as confirming.',
  failed: 'Paystack reports this payment was not completed.',
  mismatch: 'This payment is still held for your review.',
  ignored: 'This payment could not be re-checked.',
  unavailable: 'Paystack could not be reached. Try again in a moment.',
}

function errorText(error: unknown) {
  return error instanceof ApiError
    ? error.message
    : error instanceof Error
      ? error.message
      : 'The request could not be completed.'
}

function mismatchText(transaction: CreatorPaymentTransaction) {
  const mismatch = transaction.mismatchReason
  if (!mismatch) return ''
  if (mismatch.reason === 'amount_mismatch') {
    const expected = mismatch.expectedAmount
      ? formatMembershipAmount(mismatch.expectedAmount, mismatch.expectedCurrency || transaction.currency)
      : `${transaction.currency} ${transaction.amount}`
    const received = mismatch.receivedAmount
      ? formatMembershipAmount(mismatch.receivedAmount, mismatch.receivedCurrency || transaction.currency)
      : 'a different amount'
    return `Paystack received ${received}, but the order was ${expected}.`
  }
  if (mismatch.reason === 'currency_mismatch') {
    return `Paystack received ${mismatch.receivedCurrency || 'another currency'}, but the order was ${mismatch.expectedCurrency || transaction.currency}.`
  }
  if (mismatch.reason === 'reference_mismatch') {
    return 'The payment reference from Paystack did not match this order.'
  }
  return 'Paystack returned details that did not match this order.'
}

function StudioTransactionsPage() {
  const [status, setStatus] = useState<PaymentTransactionStatus | ''>('')
  const [transactionType, setTransactionType] = useState<PaymentTransactionType | ''>('')
  const [page, setPage] = useState(1)
  const [verifyingId, setVerifyingId] = useState<number | null>(null)
  const [resolvingPayment, setResolvingPayment] = useState<CreatorPaymentTransaction | null>(
    null,
  )
  const [resolveReason, setResolveReason] = useState('')
  const [notice, setNotice] = useState('')
  const transactionsQuery = useStudioPayments({
    status: status || undefined,
    transactionType: transactionType || undefined,
    page,
    pageSize,
  })
  const reverify = useReverifyStudioPayment()
  const resolve = useResolveStudioPayment()
  const result = transactionsQuery.data
  const totalPages = Math.max(1, Math.ceil((result?.count ?? 0) / pageSize))

  async function reverifyPayment(id: number) {
    setNotice('')
    setVerifyingId(id)
    try {
      const outcome = await reverify.mutateAsync(id)
      setNotice(outcomeMessages[outcome.outcome])
    } catch (error) {
      setNotice(errorText(error))
    } finally {
      setVerifyingId(null)
    }
  }

  async function confirmResolve() {
    if (!resolvingPayment) return
    if (!resolveReason.trim()) {
      setNotice('Enter a short reason before resolving this payment.')
      return
    }
    setNotice('')
    setVerifyingId(resolvingPayment.id)
    try {
      const outcome = await resolve.mutateAsync({
        id: resolvingPayment.id,
        reason: resolveReason.trim(),
      })
      setNotice(outcomeMessages[outcome.outcome])
      setResolvingPayment(null)
      setResolveReason('')
    } catch (error) {
      setNotice(errorText(error))
    } finally {
      setVerifyingId(null)
    }
  }

  return (
    <section aria-labelledby="studio-page-title" className="studio-section-page studio-memberships-page">
      <header className="studio-page-heading">
        <span className="studio-eyebrow">Publication finances</span>
        <h1 id="studio-page-title">Payments</h1>
        <p>
          Every payment in one place. Payments that are still confirming can be checked
          with Paystack. Paid payments grant access automatically.
        </p>
      </header>

      <p className="studio-membership-note">
        Check payment status asks Paystack for the final result. Payments that do not
        match what was ordered are held for your review.
      </p>

      <section aria-labelledby="studio-transaction-records-title" className="studio-membership-panel">
        <header className="studio-membership-panel-heading">
          <div>
            <h2 id="studio-transaction-records-title">Payment transactions</h2>
            <p>Amounts are shown in whole shillings for KES.</p>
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

        {notice && <p className="studio-membership-note" role="status">{notice}</p>}

        {transactionsQuery.isLoading ? (
          <div className="studio-membership-loading" role="status">Loading payments…</div>
        ) : transactionsQuery.isError ? (
          <div className="studio-membership-empty" role="alert">
            <h3>Payments are unavailable.</h3>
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
        ) : result && result.results.length > 0 ? (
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
                    <th scope="col">Action</th>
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
                        <span
                          className={`studio-membership-status is-${transaction.status.toLowerCase()}`}
                          title={statusTooltips[transaction.status]}
                        >
                          {statusLabels[transaction.status] ?? transaction.status.toLowerCase()}
                        </span>
                        {transaction.status === 'MISMATCH' && mismatchText(transaction) && (
                          <small>{mismatchText(transaction)}</small>
                        )}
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
                          <small>Reversed {formatMembershipDate(transaction.refundedAt)}</small>
                        )}
                      </td>
                      <td>
                        {transaction.status === 'PENDING' || transaction.status === 'MISMATCH' ? (
                          <div className="studio-payment-actions">
                            <button
                              className="studio-membership-secondary"
                              disabled={verifyingId === transaction.id}
                              onClick={() => void reverifyPayment(transaction.id)}
                              type="button"
                            >
                              <RotateCw aria-hidden="true" size={15} />
                              {verifyingId === transaction.id ? 'Checking…' : 'Re-check with Paystack'}
                            </button>
                            <button
                              className="studio-membership-secondary"
                              disabled={verifyingId === transaction.id}
                              onClick={() => {
                                setNotice('')
                                setResolvingPayment(transaction)
                                setResolveReason('')
                              }}
                              type="button"
                            >
                              <ShieldCheck aria-hidden="true" size={15} />
                              Resolve manually
                            </button>
                          </div>
                        ) : (
                          <span>—</span>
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
            <h3>No payments match these filters.</h3>
            <p>Payments appear here when a reader starts checkout.</p>
          </div>
        )}
      </section>

      {resolvingPayment && (
        <div
          aria-labelledby="resolve-payment-title"
          aria-modal="true"
          className="studio-resolve-dialog-backdrop"
          role="dialog"
        >
          <div className="studio-resolve-dialog">
            <h2 id="resolve-payment-title">Resolve this payment manually?</h2>
            <p>
              This will grant the access for{' '}
              {membershipReaderLabel(
                resolvingPayment.reader.displayName,
                resolvingPayment.reader.email,
              )}{' '}
              once. It is recorded in the audit log with your name.
            </p>
            <label>
              <span>Reason</span>
              <textarea
                onChange={(event) => setResolveReason(event.target.value)}
                placeholder="For example: confirmed payment in Paystack dashboard"
                rows={3}
                value={resolveReason}
              />
            </label>
            <div className="studio-resolve-dialog-actions">
              <button
                className="studio-membership-secondary"
                disabled={verifyingId === resolvingPayment.id}
                onClick={() => {
                  setResolvingPayment(null)
                  setResolveReason('')
                }}
                type="button"
              >
                Cancel
              </button>
              <button
                className="studio-membership-primary"
                disabled={verifyingId === resolvingPayment.id}
                onClick={() => void confirmResolve()}
                type="button"
              >
                {verifyingId === resolvingPayment.id ? 'Resolving…' : 'Confirm and resolve'}
              </button>
            </div>
          </div>
        </div>
      )}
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
