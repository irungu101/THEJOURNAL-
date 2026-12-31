import { CalendarDays, MapPin, X } from 'lucide-react'
import { useEffect, useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import CopyCodeButton from '../components/common/CopyCodeButton'
import DownloadMenu from '../components/common/DownloadMenu'
import { formatShortCode } from '../lib/codes'
import type { ShopOrder } from '../features/cart/shopApi'
import type { EventTicketOrder } from '../features/events/eventTypes'
import type { ReaderPaymentTransaction } from '../features/memberships/membershipTypes'
import {
  formatMembershipAmount,
  formatMembershipDate,
  membershipStatusLabel,
} from '../features/memberships/membershipUtils'
import type { ProductOrder } from '../features/products/productTypes'
import './AccountOrdersTickets.css'

type OrdersTab = 'orders' | 'tickets' | 'receipts'

interface QueryState<T> {
  data: T[]
  loading: boolean
  isError: boolean
  onRetry: () => void
}

interface AccountOrdersTicketsProps {
  shopEnabled: boolean
  eventsEnabled: boolean
  initialTab: OrdersTab
  onTabChange?: (tab: OrdersTab) => void
  shopOrders: QueryState<ShopOrder>
  legacyOrders: QueryState<ProductOrder>
  ticketOrders: QueryState<EventTicketOrder>
  transactions: QueryState<ReaderPaymentTransaction>
}

interface PassView {
  kind: 'order' | 'ticket'
  title: string
  subtitle: string
  codes: Array<{ code: string; display?: string; label?: string }>
}

interface ReceiptRow {
  key: string
  kind: string
  title: string
  reference: string
  amount: string
  currency: string
  createdAt: string
  status: string
}

const PAST_ORDER_STATUSES = new Set(['COLLECTED', 'DELIVERED', 'CANCELLED', 'REFUNDED'])
const UNPAID_ORDER_STATUSES = new Set(['PENDING', 'CANCELLED', 'NEEDS_ATTENTION'])

function formatEventWhen(value?: string | null) {
  if (!value) return 'Date to be announced'
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return 'Date to be announced'
  return new Intl.DateTimeFormat('en-KE', {
    dateStyle: 'medium',
    timeStyle: 'short',
    timeZone: 'Africa/Nairobi',
  }).format(date)
}

function orderDetail(order: ShopOrder) {
  if (order.fulfilment_method === 'DELIVERY') {
    const area = order.delivery_area_name || order.delivery_city || 'your delivery area'
    const estimate = order.delivery_area_estimated_time
      ? ` · ${order.delivery_area_estimated_time}`
      : ''
    return `Deliver to ${area}${estimate}`
  }
  const point = order.pickup_point_name || 'the pickup point'
  const hours = order.pickup_point_hours ? ` · ${order.pickup_point_hours}` : ''
  return `Pick up at ${point}${hours}`
}

function orderItemsLabel(order: ShopOrder) {
  const count = order.items.reduce((total, item) => total + item.quantity, 0)
  if (order.items.length === 0) return `${count} item${count === 1 ? '' : 's'}`
  const names = order.items.map((item) => item.product_name).filter(Boolean)
  const shown = names.slice(0, 2).join(', ')
  const more = names.length > 2 ? ` +${names.length - 2} more` : ''
  return `${count} item${count === 1 ? '' : 's'} · ${shown}${more}`
}

function receiptHref(reference: string) {
  return `/api/v1/receipts/${encodeURIComponent(reference)}/pdf/`
}

function ticketIsPast(order: EventTicketOrder) {
  if (order.status !== 'SUCCESSFUL') return true
  if (order.tickets.length > 0 && order.tickets.every((ticket) => ticket.checkedInAt)) return true
  if (order.eventStartAt) {
    const start = new Date(order.eventStartAt).getTime()
    if (Number.isFinite(start) && start < Date.now()) return true
  }
  return false
}

function CardCode({ label, code }: { label: string; code: string }) {
  return (
    <div className="account-card-code">
      <span className="account-card-code-label">{label}</span>
      <code className="account-card-code-value">{code}</code>
      <CopyCodeButton code={code} />
    </div>
  )
}

function EmptyState({
  message,
  actionLabel,
  actionTo,
}: {
  message: string
  actionLabel?: string
  actionTo?: string
}) {
  return (
    <div className="reader-empty-state">
      <p>{message}</p>
      {actionLabel && actionTo && (
        <Link className="button button-outline" to={actionTo}>
          {actionLabel}
        </Link>
      )}
    </div>
  )
}

function OrdersTicketsPanel({
  shopEnabled,
  eventsEnabled,
  initialTab,
  onTabChange,
  shopOrders,
  legacyOrders,
  ticketOrders,
  transactions,
}: AccountOrdersTicketsProps) {
  const tabs = useMemo(() => {
    const next: Array<{ id: OrdersTab; label: string }> = []
    if (shopEnabled) next.push({ id: 'orders', label: 'Orders' })
    if (eventsEnabled) next.push({ id: 'tickets', label: 'Tickets' })
    next.push({ id: 'receipts', label: 'Receipts' })
    return next
  }, [eventsEnabled, shopEnabled])
  const fallbackTab = tabs[0]?.id ?? 'receipts'
  const initialAvailable = tabs.some((tab) => tab.id === initialTab) ? initialTab : fallbackTab
  const [tab, setTab] = useState<OrdersTab>(initialAvailable)
  const [pass, setPass] = useState<PassView | null>(null)
  const [passIndex, setPassIndex] = useState(0)

  useEffect(() => {
    if (tabs.some((item) => item.id === initialTab)) setTab(initialTab)
  }, [initialTab, tabs])

  useEffect(() => {
    if (!pass) return
    function onKey(event: KeyboardEvent) {
      if (event.key === 'Escape') setPass(null)
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [pass])

  function chooseTab(next: OrdersTab) {
    setTab(next)
    onTabChange?.(next)
  }

  function openPass(next: PassView) {
    setPassIndex(0)
    setPass(next)
  }

  const receipts = useMemo<ReceiptRow[]>(() => {
    const rows = new Map<string, ReceiptRow>()
    for (const transaction of transactions.data) {
      if (transaction.status !== 'SUCCESSFUL') continue
      const reference = transaction.internalReference
      if (!reference) continue
      const title =
        transaction.relatedMembershipPlan?.name ||
        (transaction.transactionType === 'ARTICLE_PURCHASE'
          ? 'Article purchase'
          : 'Membership payment')
      rows.set(reference, {
        key: `transaction-${transaction.id}`,
        kind: transaction.transactionType === 'ARTICLE_PURCHASE' ? 'Article' : 'Membership',
        title,
        reference,
        amount: transaction.amount,
        currency: transaction.currency,
        createdAt: transaction.confirmedAt || transaction.createdAt,
        status: membershipStatusLabel(transaction.status),
      })
    }
    for (const order of shopOrders.data) {
      const reference = order.payment_reference
      if (!reference || UNPAID_ORDER_STATUSES.has(order.status)) continue
      rows.set(reference, {
        key: `shop-${order.id}`,
        kind: 'Shop order',
        title: `Order ${order.order_number}`,
        reference,
        amount: order.total,
        currency: order.currency,
        createdAt: order.paid_at || order.created_at,
        status: order.status_display,
      })
    }
    for (const order of ticketOrders.data) {
      if (order.status !== 'SUCCESSFUL' || !order.transactionReference) continue
      rows.set(order.transactionReference, {
        key: `ticket-${order.id}`,
        kind: 'Event ticket',
        title: order.eventTitle,
        reference: order.transactionReference,
        amount: order.amount,
        currency: order.currency,
        createdAt: order.purchasedAt || order.createdAt,
        status: membershipStatusLabel(order.status),
      })
    }
    return [...rows.values()].sort(
      (a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime(),
    )
  }, [shopOrders.data, ticketOrders.data, transactions.data])

  const currentOrders = shopOrders.data.filter((order) => !PAST_ORDER_STATUSES.has(order.status))
  const pastOrders = shopOrders.data.filter((order) => PAST_ORDER_STATUSES.has(order.status))
  const currentLegacy = legacyOrders.data.filter(
    (order) => !PAST_ORDER_STATUSES.has(order.status) && order.status !== 'REFUNDED',
  )
  const pastLegacy = legacyOrders.data.filter(
    (order) => PAST_ORDER_STATUSES.has(order.status) || order.status === 'REFUNDED',
  )
  const currentTickets = ticketOrders.data.filter((order) => !ticketIsPast(order))
  const pastTickets = ticketOrders.data.filter((order) => ticketIsPast(order))
  const activePassTicket = pass?.codes[passIndex]

  return (
    <div className="account-orders-tickets">
      <div className="account-orders-tabs" role="tablist" aria-label="Orders, tickets and receipts">
        {tabs.map((item) => (
          <button
            aria-controls={`account-orders-panel-${item.id}`}
            aria-selected={tab === item.id}
            className={`account-orders-tab${tab === item.id ? ' is-active' : ''}`}
            id={`account-orders-tab-${item.id}`}
            key={item.id}
            onClick={() => chooseTab(item.id)}
            role="tab"
            type="button"
          >
            {item.label}
          </button>
        ))}
      </div>

      {tab === 'orders' && (
        <div
          aria-labelledby="account-orders-tab-orders"
          className="account-orders-panel"
          id="account-orders-panel-orders"
          role="tabpanel"
        >
          {(shopOrders.loading || legacyOrders.loading) &&
            !shopOrders.data.length &&
            !legacyOrders.data.length && <p role="status">Loading your orders…</p>}
          {(shopOrders.isError || legacyOrders.isError) &&
            !shopOrders.data.length &&
            !legacyOrders.data.length && (
              <div className="reader-query-error" role="alert">
                <p>Your shop orders could not be loaded right now.</p>
                <button
                  className="button button-outline"
                  onClick={() => {
                    shopOrders.onRetry()
                    legacyOrders.onRetry()
                  }}
                  type="button"
                >
                  Try again
                </button>
              </div>
            )}
          {!shopOrders.loading &&
            !legacyOrders.loading &&
            !shopOrders.isError &&
            !legacyOrders.isError &&
            shopOrders.data.length === 0 &&
            legacyOrders.data.length === 0 && (
              <EmptyState
                actionLabel="Visit the shop"
                actionTo="/products"
                message="You have no shop orders yet."
              />
            )}

          {(currentOrders.length > 0 || currentLegacy.length > 0) && (
            <>
              <h3 className="account-orders-group-title">Current</h3>
              <div className="reader-record-list">
                {currentOrders.map((order) => (
                  <article className="reader-record-card" key={`shop-${order.id}`}>
                    <div className="reader-record-heading">
                      <div>
                        <span className="eyebrow">Shop order</span>
                        <h3>{order.order_number}</h3>
                      </div>
                      <span className="reader-record-status">{order.status_display}</span>
                    </div>
                    <p className="account-order-detail">{orderDetail(order)}</p>
                    <p className="account-order-items">
                      {orderItemsLabel(order)} · {formatMembershipAmount(order.total, order.currency)}
                    </p>
                    {order.collection_code && (
                      <CardCode
                        code={
                          order.short_code_display ||
                          formatShortCode(order.short_code || order.collection_code)
                        }
                        label="Collection code"
                      />
                    )}
                    <div className="account-card-actions">
                      {order.collection_code && (
                        <button
                          className="button button-primary"
                          onClick={() =>
                            openPass({
                              kind: 'order',
                              title:
                                order.fulfilment_method === 'COLLECTION'
                                  ? 'Pickup pass'
                                  : 'Delivery pass',
                              subtitle: `Order ${order.order_number}`,
                              codes: [{
                                code: order.collection_code,
                                display:
                                  order.short_code_display ||
                                  formatShortCode(order.short_code || order.collection_code),
                              }],
                            })
                          }
                          type="button"
                        >
                          Show pass
                        </button>
                      )}
                      <DownloadMenu
                        items={[
                          { label: 'Pass (PDF)', href: `/api/v1/orders/${order.id}/pass-pdf/` },
                          ...(order.payment_reference || order.order_number
                            ? [
                                {
                                  label: 'Receipt (PDF)',
                                  href: receiptHref(order.payment_reference || order.order_number),
                                },
                              ]
                            : []),
                        ]}
                      />
                    </div>
                  </article>
                ))}
                {currentLegacy.map((order) => (
                  <article className="reader-record-card" key={`legacy-${order.id}`}>
                    <div className="reader-record-heading">
                      <div>
                        <span className="eyebrow">Shop order</span>
                        <h3>{order.productName}</h3>
                      </div>
                      <span className="reader-record-status">
                        {membershipStatusLabel(order.status)}
                      </span>
                    </div>
                    <p className="account-order-items">
                      {order.quantity} item{order.quantity === 1 ? '' : 's'} ·{' '}
                      {formatMembershipAmount(order.amount, order.currency)}
                    </p>
                    {order.transactionReference && (
                      <div className="account-card-actions">
                        <DownloadMenu
                          items={[
                            {
                              label: 'Receipt (PDF)',
                              href: receiptHref(order.transactionReference),
                            },
                          ]}
                        />
                      </div>
                    )}
                  </article>
                ))}
              </div>
            </>
          )}

          {(pastOrders.length > 0 || pastLegacy.length > 0) && (
            <>
              <h3 className="account-orders-group-title">Past</h3>
              <div className="reader-record-list">
                {pastOrders.map((order) => (
                  <article className="reader-record-card" key={`past-shop-${order.id}`}>
                    <div className="reader-record-heading">
                      <div>
                        <span className="eyebrow">Shop order</span>
                        <h3>{order.order_number}</h3>
                      </div>
                      <span className="reader-record-status">{order.status_display}</span>
                    </div>
                    <p className="account-order-detail">{orderDetail(order)}</p>
                    <p className="account-order-items">
                      {orderItemsLabel(order)} · {formatMembershipAmount(order.total, order.currency)}
                    </p>
                    {order.collection_code && (
                      <CardCode
                        code={
                          order.short_code_display ||
                          formatShortCode(order.short_code || order.collection_code)
                        }
                        label="Collection code"
                      />
                    )}
                    <div className="account-card-actions">
                      {order.collection_code && (
                        <button
                          className="button button-primary"
                          onClick={() =>
                            openPass({
                              kind: 'order',
                              title:
                                order.fulfilment_method === 'COLLECTION'
                                  ? 'Pickup pass'
                                  : 'Delivery pass',
                              subtitle: `Order ${order.order_number}`,
                              codes: [{
                                code: order.collection_code,
                                display:
                                  order.short_code_display ||
                                  formatShortCode(order.short_code || order.collection_code),
                              }],
                            })
                          }
                          type="button"
                        >
                          Show pass
                        </button>
                      )}
                      <DownloadMenu
                        items={[
                          { label: 'Pass (PDF)', href: `/api/v1/orders/${order.id}/pass-pdf/` },
                          ...(order.payment_reference || order.order_number
                            ? [
                                {
                                  label: 'Receipt (PDF)',
                                  href: receiptHref(order.payment_reference || order.order_number),
                                },
                              ]
                            : []),
                        ]}
                      />
                    </div>
                  </article>
                ))}
                {pastLegacy.map((order) => (
                  <article className="reader-record-card" key={`past-legacy-${order.id}`}>
                    <div className="reader-record-heading">
                      <div>
                        <span className="eyebrow">Shop order</span>
                        <h3>{order.productName}</h3>
                      </div>
                      <span className="reader-record-status">
                        {membershipStatusLabel(order.status)}
                      </span>
                    </div>
                    <p className="account-order-items">
                      {order.quantity} item{order.quantity === 1 ? '' : 's'} ·{' '}
                      {formatMembershipAmount(order.amount, order.currency)}
                    </p>
                    {order.transactionReference && (
                      <div className="account-card-actions">
                        <DownloadMenu
                          items={[
                            {
                              label: 'Receipt (PDF)',
                              href: receiptHref(order.transactionReference),
                            },
                          ]}
                        />
                      </div>
                    )}
                  </article>
                ))}
              </div>
            </>
          )}
        </div>
      )}

      {tab === 'tickets' && (
        <div
          aria-labelledby="account-orders-tab-tickets"
          className="account-orders-panel"
          id="account-orders-panel-tickets"
          role="tabpanel"
        >
          {ticketOrders.loading && !ticketOrders.data.length && (
            <p role="status">Loading your tickets…</p>
          )}
          {ticketOrders.isError && !ticketOrders.data.length && (
            <div className="reader-query-error" role="alert">
              <p>Your event tickets could not be loaded right now.</p>
              <button
                className="button button-outline"
                onClick={ticketOrders.onRetry}
                type="button"
              >
                Try again
              </button>
            </div>
          )}
          {!ticketOrders.loading && !ticketOrders.isError && ticketOrders.data.length === 0 && (
            <EmptyState
              actionLabel="See events"
              actionTo="/events"
              message="You have no event tickets yet."
            />
          )}
          {currentTickets.length > 0 && (
            <>
              <h3 className="account-orders-group-title">Current</h3>
              <div className="reader-record-list">
                {currentTickets.map((order) => (
                  <article className="reader-record-card" key={`ticket-${order.id}`}>
                    <div className="reader-record-heading">
                      <div>
                        <span className="eyebrow">Event ticket</span>
                        <h3>{order.eventTitle}</h3>
                      </div>
                      <span className="reader-record-status">
                        {membershipStatusLabel(order.status)}
                      </span>
                    </div>
                    <p className="account-order-detail">
                      <CalendarDays aria-hidden="true" size={14} />{' '}
                      {formatEventWhen(order.eventStartAt)}
                    </p>
                    <p className="account-order-detail">
                      <MapPin aria-hidden="true" size={14} />{' '}
                      {order.eventVenue || order.eventLocation || 'Venue to be announced'}
                    </p>
                    <p className="account-order-items">
                      {order.ticketTypeName} · Qty {order.quantity} ·{' '}
                      {formatMembershipAmount(order.amount, order.currency)}
                    </p>
                    {order.status === 'SUCCESSFUL' && order.tickets.length > 0 && (
                      <div className="account-card-codes">
                        {order.tickets.map((ticket) => (
                          <CardCode
                            code={
                              ticket.shortCodeDisplay ||
                              formatShortCode(ticket.shortCode || ticket.code)
                            }
                            key={ticket.id}
                            label={`Ticket ${ticket.ticketIndex + 1}`}
                          />
                        ))}
                      </div>
                    )}
                    <div className="account-card-actions">
                      {order.status === 'SUCCESSFUL' && order.tickets.length > 0 && (
                        <button
                          className="button button-primary"
                          onClick={() =>
                            openPass({
                              kind: 'ticket',
                              title: order.eventTitle,
                              subtitle: `${order.ticketTypeName} · ${formatEventWhen(order.eventStartAt)}`,
                              codes: order.tickets.map((ticket) => ({
                                code: ticket.code,
                                display:
                                  ticket.shortCodeDisplay ||
                                  formatShortCode(ticket.shortCode || ticket.code),
                                label: `Ticket ${ticket.ticketIndex + 1}`,
                              })),
                            })
                          }
                          type="button"
                        >
                          Show ticket
                        </button>
                      )}
                      <DownloadMenu
                        items={[
                          ...(order.status === 'SUCCESSFUL'
                            ? [{ label: 'Ticket (PDF)', href: `/api/v1/tickets/${order.id}/pdf/` }]
                            : []),
                          ...(order.transactionReference
                            ? [
                                {
                                  label: 'Receipt (PDF)',
                                  href: receiptHref(order.transactionReference),
                                },
                              ]
                            : []),
                        ]}
                      />
                    </div>
                  </article>
                ))}
              </div>
            </>
          )}
          {pastTickets.length > 0 && (
            <>
              <h3 className="account-orders-group-title">Past</h3>
              <div className="reader-record-list">
                {pastTickets.map((order) => (
                  <article className="reader-record-card" key={`past-ticket-${order.id}`}>
                    <div className="reader-record-heading">
                      <div>
                        <span className="eyebrow">Event ticket</span>
                        <h3>{order.eventTitle}</h3>
                      </div>
                      <span className="reader-record-status">
                        {membershipStatusLabel(order.status)}
                      </span>
                    </div>
                    <p className="account-order-detail">
                      <CalendarDays aria-hidden="true" size={14} />{' '}
                      {formatEventWhen(order.eventStartAt)}
                    </p>
                    <p className="account-order-detail">
                      <MapPin aria-hidden="true" size={14} />{' '}
                      {order.eventVenue || order.eventLocation || 'Venue to be announced'}
                    </p>
                    <p className="account-order-items">
                      {order.ticketTypeName} · Qty {order.quantity} ·{' '}
                      {formatMembershipAmount(order.amount, order.currency)}
                    </p>
                    {order.status === 'SUCCESSFUL' && order.tickets.length > 0 && (
                      <div className="account-card-codes">
                        {order.tickets.map((ticket) => (
                          <CardCode
                            code={
                              ticket.shortCodeDisplay ||
                              formatShortCode(ticket.shortCode || ticket.code)
                            }
                            key={ticket.id}
                            label={`Ticket ${ticket.ticketIndex + 1}`}
                          />
                        ))}
                      </div>
                    )}
                    <div className="account-card-actions">
                      {order.status === 'SUCCESSFUL' && order.tickets.length > 0 && (
                        <button
                          className="button button-primary"
                          onClick={() =>
                            openPass({
                              kind: 'ticket',
                              title: order.eventTitle,
                              subtitle: `${order.ticketTypeName} · ${formatEventWhen(order.eventStartAt)}`,
                              codes: order.tickets.map((ticket) => ({
                                code: ticket.code,
                                display:
                                  ticket.shortCodeDisplay ||
                                  formatShortCode(ticket.shortCode || ticket.code),
                                label: `Ticket ${ticket.ticketIndex + 1}`,
                              })),
                            })
                          }
                          type="button"
                        >
                          Show ticket
                        </button>
                      )}
                      <DownloadMenu
                        items={[
                          ...(order.status === 'SUCCESSFUL'
                            ? [{ label: 'Ticket (PDF)', href: `/api/v1/tickets/${order.id}/pdf/` }]
                            : []),
                          ...(order.transactionReference
                            ? [
                                {
                                  label: 'Receipt (PDF)',
                                  href: receiptHref(order.transactionReference),
                                },
                              ]
                            : []),
                        ]}
                      />
                    </div>
                  </article>
                ))}
              </div>
            </>
          )}
        </div>
      )}

      {tab === 'receipts' && (
        <div
          aria-labelledby="account-orders-tab-receipts"
          className="account-orders-panel"
          id="account-orders-panel-receipts"
          role="tabpanel"
        >
          {(transactions.loading || shopOrders.loading || ticketOrders.loading) &&
            receipts.length === 0 && <p role="status">Loading your receipts…</p>}
          {receipts.length === 0 &&
            !transactions.loading &&
            !shopOrders.loading &&
            !ticketOrders.loading && (
              <EmptyState
                actionLabel={shopEnabled ? 'Visit the shop' : eventsEnabled ? 'See events' : undefined}
                actionTo={shopEnabled ? '/products' : eventsEnabled ? '/events' : undefined}
                message="You have no receipts yet."
              />
            )}
          {receipts.length > 0 && (
            <div className="reader-record-list">
              {receipts.map((receipt) => (
                <article className="reader-record-card" key={receipt.key}>
                  <div className="reader-record-heading">
                    <div>
                      <span className="eyebrow">{receipt.kind}</span>
                      <h3>{receipt.title}</h3>
                    </div>
                    <span className="reader-record-status">{receipt.status}</span>
                  </div>
                  <p className="account-order-items">
                    {formatMembershipAmount(receipt.amount, receipt.currency)} ·{' '}
                    {formatMembershipDate(receipt.createdAt)}
                  </p>
                  <p className="account-order-detail">
                    Reference <code>{receipt.reference}</code>
                  </p>
                  <div className="account-card-actions">
                    <DownloadMenu
                      items={[{ label: 'Receipt (PDF)', href: receiptHref(receipt.reference) }]}
                    />
                  </div>
                </article>
              ))}
            </div>
          )}
        </div>
      )}

      {pass && activePassTicket && (
        <div
          aria-label={pass.kind === 'ticket' ? 'Show ticket' : 'Show pass'}
          aria-modal="true"
          className="account-show-pass"
          role="dialog"
        >
          <button
            aria-label="Close"
            className="account-show-pass-close"
            onClick={() => setPass(null)}
            type="button"
          >
            <X aria-hidden="true" size={24} />
          </button>
          <div className="account-show-pass-card">
            <img alt="The Journal" height={36} src="/favicon.svg" width={36} />
            <p className="account-show-pass-title">{pass.title}</p>
            <p className="account-show-pass-subtitle">{pass.subtitle}</p>
            {activePassTicket.label && (
              <p className="account-show-pass-label">{activePassTicket.label}</p>
            )}
            <img
              alt={`QR code for code ${activePassTicket.code}`}
              className="account-show-pass-qr"
              src={`/api/v1/verify/${encodeURIComponent(activePassTicket.code)}/qr/`}
            />
            <p className="account-show-pass-code">
              {activePassTicket.display || formatShortCode(activePassTicket.code)}
            </p>
            <CopyCodeButton
              code={activePassTicket.display || formatShortCode(activePassTicket.code)}
            />
            <p className="account-show-pass-tip">
              Raise your screen brightness for easier scanning.
            </p>
            {pass.codes.length > 1 && (
              <button
                className="button button-outline"
                onClick={() => setPassIndex((index) => (index + 1) % pass.codes.length)}
                type="button"
              >
                Next ticket ({passIndex + 1} of {pass.codes.length})
              </button>
            )}
          </div>
        </div>
      )}
    </div>
  )
}

export default OrdersTicketsPanel
