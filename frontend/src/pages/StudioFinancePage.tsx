import { useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { RefreshCw } from 'lucide-react'
import { ApiError } from '../features/auth/apiClient'
import { useCreatorEvents } from '../features/events/eventQueries'
import { financeApi } from '../features/studio/financeApi'
import type {
  EventSettlement,
  StudioProductOrder,
} from '../features/studio/financeApi'
import FinanceDashboardSection from './FinanceDashboardSection'
import './StudioMemberships.css'
import './FinanceDashboard.css'

const orderStatuses: Array<{ value: string; label: string }> = [
  { value: 'PROCESSING', label: 'Processing' },
  { value: 'SHIPPED', label: 'Shipped' },
  { value: 'COMPLETED', label: 'Completed' },
]

function errorText(error: unknown) {
  if (error instanceof ApiError) return error.message
  return error instanceof Error ? error.message : 'The request could not be completed.'
}

function formatMoney(amount: string, currency: string) {
  const value = Number(amount)
  if (!Number.isFinite(value)) return `${currency} ${amount}`
  try {
    return new Intl.NumberFormat(undefined, { style: 'currency', currency }).format(value)
  } catch {
    return `${currency} ${value.toFixed(2)}`
  }
}

function ProductOrderRow({ order }: { order: StudioProductOrder }) {
  const queryClient = useQueryClient()
  const [status, setStatus] = useState(order.fulfilment_status)
  const [message, setMessage] = useState('')
  const [isSaving, setIsSaving] = useState(false)

  async function saveStatus() {
    setMessage('')
    setIsSaving(true)
    try {
      await financeApi.updateProductOrder(order.id, status)
      setMessage('Order status saved.')
      await queryClient.invalidateQueries({ queryKey: ['studio', 'finance'] })
    } catch (error) {
      setMessage(errorText(error))
    } finally {
      setIsSaving(false)
    }
  }

  return (
    <tr>
      <td>
        <strong>{order.product_name}</strong>
        <small>{order.product_type} · {order.transaction_reference}</small>
      </td>
      <td>
        {formatMoney(order.amount, order.currency)} · Qty {order.quantity}
        <small>Fees: {formatMoney(order.payment_fees, order.currency)}</small>
      </td>
      <td>{order.status}</td>
      <td>
        {[order.recipient_name, order.address_line_1, order.city, order.country]
          .filter(Boolean)
          .join(', ') || '—'}
      </td>
      <td>
        {order.status === 'SUCCESSFUL' && order.product_type === 'PHYSICAL' ? (
          <>
            <select
              aria-label={`Fulfilment status for order ${order.id}`}
              onChange={(event) => setStatus(event.target.value as typeof status)}
              value={status}
            >
              {order.fulfilment_status === 'NOT_STARTED' && (
                <option value="NOT_STARTED">Not started</option>
              )}
              {orderStatuses.map((item) => (
                <option key={item.value} value={item.value}>{item.label}</option>
              ))}
            </select>
            <button
              className="studio-membership-secondary"
              disabled={isSaving}
              onClick={() => void saveStatus()}
              type="button"
            >
              Save
            </button>
            {message && <small>{message}</small>}
          </>
        ) : (
          order.fulfilment_status.toLowerCase().replaceAll('_', ' ')
        )}
      </td>
    </tr>
  )
}

function SettlementForm({
  eventId,
  settlement,
}: {
  eventId: number
  settlement: EventSettlement
}) {
  const queryClient = useQueryClient()
  const [decision, setDecision] = useState<EventSettlement['decision']>(settlement.decision)
  const [commission, setCommission] = useState(settlement.commission_percent)
  const [payoutReference, setPayoutReference] = useState(settlement.payout_reference)
  const [payoutAmount, setPayoutAmount] = useState(settlement.payout_amount ?? '')
  const [payoutNotes, setPayoutNotes] = useState(settlement.payout_notes)
  const [message, setMessage] = useState('')
  const [isSaving, setIsSaving] = useState(false)

  async function save() {
    setMessage('')
    setIsSaving(true)
    try {
      await financeApi.updateSettlement(eventId, {
        decision,
        commission_percent: commission || '0',
        payout_reference: payoutReference.trim(),
        payout_amount: payoutAmount.trim() ? payoutAmount.trim() : null,
        payout_notes: payoutNotes.trim(),
      })
      setMessage('Settlement updated.')
      await queryClient.invalidateQueries({ queryKey: ['studio', 'finance'] })
    } catch (error) {
      setMessage(errorText(error))
    } finally {
      setIsSaving(false)
    }
  }

  return (
    <div className="studio-membership-panel">
      <h3>{settlement.event_title}</h3>
      <p>
        Gross {settlement.gross_amount} · Provider fees {settlement.provider_fees} · Net{' '}
        {settlement.net_amount} · Organiser owed {settlement.organiser_amount_owed}
      </p>
      <p>
        {settlement.payout_at
          ? `Payout recorded ${new Date(settlement.payout_at).toLocaleString()}`
          : 'No organiser payout recorded yet.'}
      </p>
      <div className="studio-plan-form-grid">
        <label className="studio-membership-field">
          <span>Decision</span>
          <select
            onChange={(event) =>
              setDecision(event.target.value as EventSettlement['decision'])
            }
            value={decision}
          >
            <option value="REMIT_NET">Remit net receipts to the organiser</option>
            <option value="PLATFORM_RETAINS">Platform retains receipts</option>
          </select>
        </label>
        <label className="studio-membership-field">
          <span>Commission %</span>
          <input
            inputMode="decimal"
            onChange={(event) => setCommission(event.target.value)}
            type="text"
            value={commission}
          />
        </label>
        <label className="studio-membership-field">
          <span>Payout reference</span>
          <input
            onChange={(event) => setPayoutReference(event.target.value)}
            type="text"
            value={payoutReference}
          />
        </label>
        <label className="studio-membership-field">
          <span>Payout amount</span>
          <input
            inputMode="decimal"
            onChange={(event) => setPayoutAmount(event.target.value)}
            type="text"
            value={payoutAmount}
          />
        </label>
        <label className="studio-membership-field studio-plan-description">
          <span>Payout notes</span>
          <input
            onChange={(event) => setPayoutNotes(event.target.value)}
            type="text"
            value={payoutNotes}
          />
        </label>
      </div>
      {message && <p role="status">{message}</p>}
      <button
        className="studio-membership-primary"
        disabled={isSaving}
        onClick={() => void save()}
        type="button"
      >
        {isSaving ? 'Saving…' : 'Save settlement'}
      </button>
    </div>
  )
}

function SettlementEditor({ eventId }: { eventId: number }) {
  const query = useQuery({
    queryKey: ['studio', 'finance', 'settlement', eventId],
    queryFn: () => financeApi.getSettlement(eventId),
  })
  if (query.isLoading) return <p role="status">Loading settlement…</p>
  if (query.isError || !query.data) {
    return <p role="alert">{errorText(query.error)}</p>
  }
  return (
    <SettlementForm
      eventId={eventId}
      key={`${eventId}:${query.data.updated_at ?? ''}`}
      settlement={query.data}
    />
  )
}

function StudioFinancePage() {
  const queryClient = useQueryClient()
  const summaryQuery = useQuery({
    queryKey: ['studio', 'finance', 'summary'],
    queryFn: financeApi.getFinancialSummary,
  })
  const productOrdersQuery = useQuery({
    queryKey: ['studio', 'finance', 'product-orders'],
    queryFn: financeApi.getProductOrders,
  })
  const ticketOrdersQuery = useQuery({
    queryKey: ['studio', 'finance', 'ticket-orders'],
    queryFn: financeApi.getTicketOrders,
  })
  const eventsQuery = useCreatorEvents({ pageSize: 100 })
  const externalEvents =
    eventsQuery.data?.results.filter((event) => event.organizerType === 'EXTERNAL') ??
    []
  const [selectedEventId, setSelectedEventId] = useState('')
  const effectiveEventId =
    selectedEventId || (externalEvents[0] ? String(externalEvents[0].id) : '')

  const summary = summaryQuery.data

  return (
    <section aria-labelledby="studio-page-title" className="studio-section-page studio-memberships-page">
      <header className="studio-page-heading">
        <span className="studio-eyebrow">Publication finances</span>
        <h1 id="studio-page-title">Finances</h1>
        <p>
          Gross sales, provider fees, net receipts, pending and failed
          payments, product orders and external-organiser settlements. Amounts
          are shown separately per currency; no conversion is applied. All
          sales are final, so net equals revenue.
        </p>
      </header>

      <FinanceDashboardSection />

      <button
        className="studio-membership-secondary"
        disabled={summaryQuery.isFetching}
        onClick={() => {
          void queryClient.invalidateQueries({ queryKey: ['studio', 'finance'] })
        }}
        type="button"
      >
        <RefreshCw aria-hidden="true" size={15} /> Refresh
      </button>

      {summaryQuery.isLoading && <p role="status">Loading financial summary…</p>}
      {summaryQuery.isError && (
        <p role="alert">{errorText(summaryQuery.error)}</p>
      )}
      {summary && (
        <section className="studio-membership-panel">
          <h2>Revenue by category</h2>
          <div className="studio-data-table-wrap">
            <table className="studio-data-table">
              <thead>
                <tr>
                  <th>Category</th>
                  <th>Currency</th>
                  <th>Gross</th>
                  <th>Paystack fees</th>
                  <th>Net</th>
                  <th>Transactions</th>
                </tr>
              </thead>
              <tbody>
                {Object.entries(summary.categories ?? {}).flatMap(([category, rawLines]) => {
                  const lines = Array.isArray(rawLines) ? rawLines : []
                  return lines.length === 0 ? (
                    <tr key={category}>
                      <td>{category.replaceAll('_', ' ')}</td>
                      <td colSpan={5}>No successful payments yet.</td>
                    </tr>
                  ) : (
                    lines.map((line) => (
                      <tr key={`${category}-${line.currency}`}>
                        <td>{category.replaceAll('_', ' ')}</td>
                        <td>{line.currency ?? 'KES'}</td>
                        <td>{line.gross ?? '0.00'}</td>
                        <td>{line.fees ?? '0.00'}</td>
                        <td>{line.net ?? '0.00'}</td>
                        <td>{line.transaction_count ?? 0}</td>
                      </tr>
                    ))
                  )
                })}
              </tbody>
            </table>
          </div>
          <p>No refunds are recorded. Net equals revenue.</p>
          <p>
            Pending: {(summary.pending ?? []).length === 0
              ? 'none'
              : (summary.pending ?? []).map((row) => `${row.category} ${row.amount} ${row.currency} (${row.transaction_count})`).join(', ')}
          </p>
          <p>
            Failed: {(summary.failed ?? []).length === 0
              ? 'none'
              : (summary.failed ?? []).map((row) => `${row.category} ${row.amount} ${row.currency} (${row.transaction_count})`).join(', ')}
          </p>
          <p>{summary.notes?.fees ?? ''}</p>
          <p>{summary.notes?.customer_fee_surcharge ?? ''}</p>
        </section>
      )}

      <section className="studio-membership-panel">
        <h2>Product orders</h2>
        {productOrdersQuery.isLoading && <p role="status">Loading product orders…</p>}
        {productOrdersQuery.isError && (
          <p role="alert">{errorText(productOrdersQuery.error)}</p>
        )}
        {(productOrdersQuery.data?.results ?? []).length === 0 && !productOrdersQuery.isLoading && (
          <p>No product orders yet.</p>
        )}
        {(productOrdersQuery.data?.results ?? []).length > 0 && (
          <div className="studio-data-table-wrap">
            <table className="studio-data-table">
              <thead>
                <tr>
                  <th>Product / reference</th>
                  <th>Amount</th>
                  <th>Payment</th>
                  <th>Delivery details</th>
                  <th>Fulfilment</th>
                </tr>
              </thead>
              <tbody>
                {(productOrdersQuery.data?.results ?? []).map((order) => (
                  <ProductOrderRow key={order.id} order={order} />
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      <section className="studio-membership-panel">
        <h2>Event ticket orders</h2>
        {ticketOrdersQuery.isLoading && <p role="status">Loading ticket orders…</p>}
        {ticketOrdersQuery.isError && (
          <p role="alert">{errorText(ticketOrdersQuery.error)}</p>
        )}
        {(ticketOrdersQuery.data?.results ?? []).length === 0 && !ticketOrdersQuery.isLoading && (
          <p>No ticket orders yet.</p>
        )}
        {(ticketOrdersQuery.data?.results ?? []).length > 0 && (
          <div className="studio-data-table-wrap">
            <table className="studio-data-table">
              <thead>
                <tr>
                  <th>Event / ticket</th>
                  <th>Holder</th>
                  <th>Amount</th>
                  <th>Status</th>
                  <th>Tickets</th>
                </tr>
              </thead>
              <tbody>
                {(ticketOrdersQuery.data?.results ?? []).map((order) => (
                  <tr key={order.id}>
                    <td>
                      <strong>{order.event_title}</strong>
                      <small>
                        {order.ticket_type_name} · Qty {order.quantity} ·{' '}
                        {order.transaction_reference}
                      </small>
                    </td>
                    <td>
                      {order.holder_name}
                      <small>{order.holder_email}</small>
                    </td>
                    <td>{formatMoney(order.amount, order.currency)}</td>
                    <td>{order.status}</td>
                    <td>
                      {(order.tickets ?? []).length === 0
                        ? '—'
                        : (order.tickets ?? []).map((ticket) => ticket.code).join(', ')}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      <section className="studio-membership-panel">
        <h2>External-organiser settlements</h2>
        <p>
          Customer payments go to the main merchant account. Record manual
          organiser payouts here; no automatic split or transfer is performed.
        </p>
        {externalEvents.length === 0 ? (
          <p>No external-organiser events yet.</p>
        ) : (
          <>
            <label className="studio-membership-field">
              <span>External event</span>
              <select
                onChange={(event) => setSelectedEventId(event.target.value)}
                value={effectiveEventId}
              >
                {externalEvents.map((event) => (
                  <option key={event.id} value={event.id}>
                    {event.title} — {event.organizerName || 'Organiser'}
                  </option>
                ))}
              </select>
            </label>
            {effectiveEventId && <SettlementEditor eventId={Number(effectiveEventId)} />}
          </>
        )}
      </section>
    </section>
  )
}

export default StudioFinancePage
