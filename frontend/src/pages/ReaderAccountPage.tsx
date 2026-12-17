import { ArrowRight, ChevronLeft, ChevronRight, LogOut } from 'lucide-react'
import { useState } from 'react'
import { Link, Navigate, useNavigate } from 'react-router-dom'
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
  ReaderMembership,
  ReaderArticlePurchase,
  ReaderPaymentTransaction,
} from '../features/memberships/membershipTypes'
import { useReaderProductOrders } from '../features/products/productQueries'
import { useReaderTicketOrders } from '../features/events/eventQueries'
import './MembershipExperience.css'

const placeholderSections = [
  {
    id: 'library',
    title: 'Reading library',
    description:
      'A saved reading library is not available yet. Articles remain available from the publication.',
  },
  {
    id: 'bookmarks',
    title: 'Bookmarks',
    description: 'Bookmarking is not available yet.',
  },
  {
    id: 'history',
    title: 'Reading history',
    description: 'Reading activity is not collected in this account.',
  },
  {
    id: 'settings',
    title: 'Account settings',
    description: 'Profile editing is not available yet.',
  },
]

function errorMessage(error: unknown) {
  return error instanceof ApiError
    ? error.message
    : 'This account information is temporarily unavailable.'
}

function MembershipCard({ membership }: { membership: ReaderMembership }) {
  return (
    <article className="reader-record-card">
      <div className="reader-record-heading">
        <div>
          <span className="eyebrow">Membership</span>
          <h3>{membership.plan.name}</h3>
        </div>
        <span
          className={`reader-record-status${membership.isCurrentlyActive ? ' reader-record-status-active' : ''}`}
        >
          {membership.isCurrentlyActive
            ? 'Active'
            : membershipStatusLabel(membership.status)}
        </span>
      </div>
      <p>{membership.plan.description || 'No plan description is available.'}</p>
      <dl className="reader-record-details">
        <div>
          <dt>Plan</dt>
          <dd>
            {formatMembershipAmount(membership.plan.price, membership.plan.currency)}
            {' · '}
            {membership.plan.billingInterval.toLowerCase()}
          </dd>
        </div>
        <div>
          <dt>Current period</dt>
          <dd>
            {membership.periodStart
              ? formatMembershipDate(membership.periodStart)
              : 'Not started'}
            {' – '}
            {formatMembershipDate(membership.periodEnd)}
          </dd>
        </div>
        <div>
          <dt>Access</dt>
          <dd>
            {membership.isCurrentlyActive
              ? 'The publication confirms this membership is active.'
              : 'This membership is not currently active.'}
          </dd>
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

function transactionDescription(transaction: ReaderPaymentTransaction) {
  if (transaction.relatedMembershipPlan) {
    return `Membership: ${transaction.relatedMembershipPlan.name}`
  }
  if (transaction.relatedPurchaseId) {
    return `Article purchase #${transaction.relatedPurchaseId}`
  }
  if (transaction.relatedArticleId) {
    return `Article #${transaction.relatedArticleId}`
  }
  return transaction.transactionType
    .toLowerCase()
    .replaceAll('_', ' ')
}

function TransactionCard({
  transaction,
}: {
  transaction: ReaderPaymentTransaction
}) {
  return (
    <article className="reader-record-card reader-transaction-card">
      <div className="reader-record-heading">
        <div>
          <span className="eyebrow">{transactionDescription(transaction)}</span>
          <h3>{formatMembershipAmount(transaction.amount, transaction.currency)}</h3>
        </div>
        <span className="reader-record-status">
          {membershipStatusLabel(transaction.status)}
        </span>
      </div>
      <dl className="reader-record-details">
        <div>
          <dt>Reference</dt>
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
            <dt>Refunded</dt>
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
          <span className="eyebrow">Article purchase</span>
          <h3>{purchase.articleTitle}</h3>
        </div>
        <span className="reader-record-status">
          {membershipStatusLabel(purchase.status)}
        </span>
      </div>
      <dl className="reader-record-details">
        <div>
          <dt>Amount</dt>
          <dd>{formatMembershipAmount(purchase.amount, purchase.currency)}</dd>
        </div>
        <div>
          <dt>Purchase date</dt>
          <dd>{formatMembershipDate(purchase.purchasedAt || purchase.createdAt)}</dd>
        </div>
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

function ReaderAccountPage() {
  const { logout, user } = useAuth()
  const navigate = useNavigate()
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
  const productOrdersQuery = useReaderProductOrders(readerId, productOrderPage)
  const ticketOrdersQuery = useReaderTicketOrders(readerId, ticketOrderPage)
  const activeEntitlementCount =
    entitlementsQuery.data?.results.filter(
      (entitlement) =>
        entitlement.status === 'ACTIVE' && entitlement.isActiveAt,
    ).length ?? 0

  async function handleLogout() {
    setLogoutError('')
    try {
      await logout(() => navigate('/', { replace: true, flushSync: true }))
    } catch (error) {
      if (error instanceof ApiError) setLogoutError(error.message)
      else throw error
    }
  }

  if (!user) {
    return <Navigate replace to="/login" />
  }

  if (user.role !== 'READER') {
    return (
      <section className="account-page membership-return-page">
        <div className="membership-return-panel">
          <h1>Reader account only</h1>
          <p>
            Memberships and article purchases are available from a reader
            account. This account does not have access to reader records.
          </p>
          <Link className="text-link" to="/">
            Return to the publication
          </Link>
        </div>
      </section>
    )
  }

  return (
    <section
      aria-labelledby="reader-account-title"
      className="account-page reader-account-page"
    >
      <div className="reader-account-content">
        <header className="reader-account-heading">
          <span className="eyebrow">The readers’ desk</span>
          <h1 id="reader-account-title">Welcome, {user.displayName}.</h1>
          <p>
            Review your publication memberships and payment history. Reading
            access is determined by the publication’s server.
          </p>
        </header>

        <section
          aria-label="Reader account status"
          className="reader-account-status"
        >
          <div>
            <span className="reader-account-status-label">Reader account</span>
            <h2>{user.displayName}</h2>
            <p>{user.email}</p>
            <p className="reader-account-status-note">
              Account role: {user.role}. Joined{' '}
              {new Date(user.createdAt).toLocaleDateString()}.
            </p>
          </div>
          <button
            className="button button-outline"
            onClick={() => void handleLogout()}
            type="button"
          >
            Log out <LogOut size={15} aria-hidden="true" />
          </button>
        </section>

        {logoutError && (
          <p className="account-notice" role="alert">
            {logoutError}
          </p>
        )}

        <nav aria-label="Account sections" className="reader-account-nav">
          <a href="#memberships">
            Memberships <ArrowRight size={14} aria-hidden="true" />
          </a>
          <a href="#purchases">
            Purchases <ArrowRight size={14} aria-hidden="true" />
          </a>
          <a href="#product-orders">
            Product orders <ArrowRight size={14} aria-hidden="true" />
          </a>
          <a href="#event-tickets">
            Event tickets <ArrowRight size={14} aria-hidden="true" />
          </a>
          <a href="#payments">
            Payments <ArrowRight size={14} aria-hidden="true" />
          </a>
          {placeholderSections.map((section) => (
            <a href={`#${section.id}`} key={section.id}>
              {section.title} <ArrowRight size={14} aria-hidden="true" />
            </a>
          ))}
        </nav>

        <div className="reader-account-sections">
          <section aria-labelledby="reader-memberships-title" id="memberships">
            <span className="eyebrow">Reader account</span>
            <div className="reader-section-heading">
              <h2 id="reader-memberships-title">Memberships</h2>
              <Link className="text-link" to="/membership">
                View plans <ArrowRight size={14} aria-hidden="true" />
              </Link>
            </div>
            {membershipsQuery.isPending && (
              <p role="status">Loading your memberships…</p>
            )}
            {membershipsQuery.isError && (
              <div className="reader-query-error" role="alert">
                <p>{errorMessage(membershipsQuery.error)}</p>
                <button
                  className="button button-outline"
                  onClick={() => void membershipsQuery.refetch()}
                  type="button"
                >
                  Try again
                </button>
              </div>
            )}
            {membershipsQuery.isSuccess
              && membershipsQuery.data.count === 0 && (
                <div className="reader-empty-state">
                  <p>You do not have a membership yet.</p>
                  <Link className="text-link" to="/membership">
                    Explore membership options <ArrowRight size={14} aria-hidden="true" />
                  </Link>
                </div>
              )}
            {membershipsQuery.isSuccess
              && membershipsQuery.data.results.length > 0 && (
                <>
                  <div className="reader-record-list">
                    {membershipsQuery.data.results.map((membership) => (
                      <MembershipCard key={membership.id} membership={membership} />
                    ))}
                  </div>
                  <div className="reader-pagination" aria-label="Membership pages">
                    <span>Page {membershipPage}</span>
                    <button
                      aria-label="Previous membership page"
                      disabled={!membershipsQuery.data.previous}
                      onClick={() => setMembershipPage((page) => Math.max(1, page - 1))}
                      type="button"
                    >
                      <ChevronLeft size={16} aria-hidden="true" />
                    </button>
                    <button
                      aria-label="Next membership page"
                      disabled={!membershipsQuery.data.next}
                      onClick={() => setMembershipPage((page) => page + 1)}
                      type="button"
                    >
                      <ChevronRight size={16} aria-hidden="true" />
                    </button>
                  </div>
                </>
              )}
            {entitlementsQuery.isSuccess && (
              <p className="reader-entitlement-summary">
                  The publication currently reports {activeEntitlementCount}{' '}
                active reading access record
                  {activeEntitlementCount === 1 ? '' : 's'}
                on this page.
              </p>
            )}
            {entitlementsQuery.isError && (
              <p className="reader-query-note" role="status">
                Reading access details are temporarily unavailable.
              </p>
            )}
          </section>

          <section aria-labelledby="reader-purchases-title" id="purchases">
            <span className="eyebrow">Reading</span>
            <h2 id="reader-purchases-title">Article purchases</h2>
            {purchasesQuery.isPending && (
              <p role="status">Loading your article purchases…</p>
            )}
            {purchasesQuery.isError && (
              <div className="reader-query-error" role="alert">
                <p>{errorMessage(purchasesQuery.error)}</p>
                <button
                  className="button button-outline"
                  onClick={() => void purchasesQuery.refetch()}
                  type="button"
                >
                  Try again
                </button>
              </div>
            )}
            {purchasesQuery.isSuccess
              && purchasesQuery.data.count === 0 && (
                <p className="reader-empty-state">
                  You do not have any recorded article purchases.
                </p>
              )}
            {purchasesQuery.isSuccess
              && purchasesQuery.data.results.length > 0 && (
                <>
                  <div className="reader-record-list">
                    {purchasesQuery.data.results.map((purchase) => (
                      <PurchaseCard key={purchase.id} purchase={purchase} />
                    ))}
                  </div>
                  <div className="reader-pagination" aria-label="Purchase pages">
                    <span>Page {purchasePage}</span>
                    <button
                      aria-label="Previous purchase page"
                      disabled={!purchasesQuery.data.previous}
                      onClick={() => setPurchasePage((page) => Math.max(1, page - 1))}
                      type="button"
                    >
                      <ChevronLeft size={16} aria-hidden="true" />
                    </button>
                    <button
                      aria-label="Next purchase page"
                      disabled={!purchasesQuery.data.next}
                      onClick={() => setPurchasePage((page) => page + 1)}
                      type="button"
                    >
                      <ChevronRight size={16} aria-hidden="true" />
                    </button>
                  </div>
                </>
              )}
          </section>

          <section aria-labelledby="reader-product-orders-title" id="product-orders">
            <span className="eyebrow">Shop</span>
            <h2 id="reader-product-orders-title">Product orders</h2>
            {productOrdersQuery.isPending && (
              <p role="status">Loading your product orders…</p>
            )}
            {productOrdersQuery.isError && (
              <div className="reader-query-error" role="alert">
                <p>{errorMessage(productOrdersQuery.error)}</p>
                <button
                  className="button button-outline"
                  onClick={() => void productOrdersQuery.refetch()}
                  type="button"
                >
                  Try again
                </button>
              </div>
            )}
            {productOrdersQuery.isSuccess && productOrdersQuery.data.count === 0 && (
              <p className="reader-empty-state">You have no product orders yet.</p>
            )}
            {productOrdersQuery.isSuccess && productOrdersQuery.data.results.length > 0 && (
              <>
                <div className="reader-record-list">
                  {productOrdersQuery.data.results.map((order) => (
                    <article className="reader-record-card" key={order.id}>
                      <div className="reader-record-heading">
                        <div>
                          <span className="eyebrow">
                            {order.productType === 'DIGITAL' ? 'Digital product' : 'Product order'}
                          </span>
                          <h3>{order.productName}</h3>
                        </div>
                        <span className="reader-record-status">
                          {membershipStatusLabel(order.status)}
                        </span>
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
                          <dt>Fulfilment</dt>
                          <dd>{order.fulfilmentStatus.toLowerCase()}</dd>
                        </div>
                        {order.status === 'SUCCESSFUL' && order.productType === 'DIGITAL' && order.digitalDeliveryUrl && (
                          <div>
                            <dt>Digital access</dt>
                            <dd>
                              <a className="text-link" href={order.digitalDeliveryUrl} rel="noreferrer" target="_blank">
                                Open product <ArrowRight size={13} aria-hidden="true" />
                              </a>
                            </dd>
                          </div>
                        )}
                        {order.productType === 'PHYSICAL' && order.addressLine1 && (
                          <div>
                            <dt>Delivery</dt>
                            <dd>{[order.recipientName, order.addressLine1, order.city, order.country].filter(Boolean).join(', ')}</dd>
                          </div>
                        )}
                      </dl>
                    </article>
                  ))}
                </div>
                <div className="reader-pagination" aria-label="Product order pages">
                  <span>Page {productOrderPage}</span>
                  <button aria-label="Previous product order page" disabled={!productOrdersQuery.data.previous} onClick={() => setProductOrderPage((page) => Math.max(1, page - 1))} type="button">
                    <ChevronLeft size={16} aria-hidden="true" />
                  </button>
                  <button aria-label="Next product order page" disabled={!productOrdersQuery.data.next} onClick={() => setProductOrderPage((page) => page + 1)} type="button">
                    <ChevronRight size={16} aria-hidden="true" />
                  </button>
                </div>
              </>
            )}
          </section>

          <section aria-labelledby="reader-event-tickets-title" id="event-tickets">
            <span className="eyebrow">Events</span>
            <h2 id="reader-event-tickets-title">Event tickets</h2>
            {ticketOrdersQuery.isPending && (
              <p role="status">Loading your tickets…</p>
            )}
            {ticketOrdersQuery.isError && (
              <div className="reader-query-error" role="alert">
                <p>{errorMessage(ticketOrdersQuery.error)}</p>
                <button
                  className="button button-outline"
                  onClick={() => void ticketOrdersQuery.refetch()}
                  type="button"
                >
                  Try again
                </button>
              </div>
            )}
            {ticketOrdersQuery.isSuccess && ticketOrdersQuery.data.count === 0 && (
              <p className="reader-empty-state">You have no event tickets yet.</p>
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

          <section aria-labelledby="reader-payments-title" id="payments">
            <span className="eyebrow">Payments</span>
            <h2 id="reader-payments-title">Transaction history</h2>
            {transactionsQuery.isPending && (
              <p role="status">Loading your transactions…</p>
            )}
            {transactionsQuery.isError && (
              <div className="reader-query-error" role="alert">
                <p>{errorMessage(transactionsQuery.error)}</p>
                <button
                  className="button button-outline"
                  onClick={() => void transactionsQuery.refetch()}
                  type="button"
                >
                  Try again
                </button>
              </div>
            )}
            {transactionsQuery.isSuccess
              && transactionsQuery.data.count === 0 && (
                <p className="reader-empty-state">
                  You do not have any payment transactions yet.
                </p>
              )}
            {transactionsQuery.isSuccess
              && transactionsQuery.data.results.length > 0 && (
                <>
                  <div className="reader-record-list">
                    {transactionsQuery.data.results.map((transaction) => (
                      <TransactionCard
                        key={transaction.id}
                        transaction={transaction}
                      />
                    ))}
                  </div>
                  <div className="reader-pagination" aria-label="Transaction pages">
                    <span>Page {transactionPage}</span>
                    <button
                      aria-label="Previous transaction page"
                      disabled={!transactionsQuery.data.previous}
                      onClick={() => setTransactionPage((page) => Math.max(1, page - 1))}
                      type="button"
                    >
                      <ChevronLeft size={16} aria-hidden="true" />
                    </button>
                    <button
                      aria-label="Next transaction page"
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

          {placeholderSections.map((section) => (
            <section id={section.id} key={section.id}>
              <span className="eyebrow">Reader account</span>
              <h2>{section.title}</h2>
              <p>{section.description}</p>
            </section>
          ))}
        </div>

        <Link className="text-link reader-account-return" to="/articles">
          Return to the writing <ArrowRight size={15} aria-hidden="true" />
        </Link>
      </div>
    </section>
  )
}

export default ReaderAccountPage
