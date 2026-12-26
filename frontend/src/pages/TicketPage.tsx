import { ArrowLeft, CalendarDays, Download, FileText, MapPin, Printer, Send, Ticket } from 'lucide-react'
import { useEffect, useState } from 'react'
import { Link, useParams } from 'react-router-dom'
import { ApiError } from '../features/auth/apiClient'
import { ticketApi } from '../features/events/ticketApi'
import type { ReaderTicket } from '../features/events/ticketApi'
import { usePageMeta } from '../hooks/usePageMeta'
import './TicketPage.css'
import './VerificationPages.css'

function formatDate(value: string | null) {
  if (!value) return 'Date to be announced'
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return 'Date to be announced'
  return new Intl.DateTimeFormat('en-KE', {
    dateStyle: 'full',
    timeStyle: 'short',
    timeZone: 'Africa/Nairobi',
  }).format(date)
}

function TicketPage() {
  usePageMeta('Your ticket — The Journal', 'Your event ticket and entry code.')
  const { ticketId } = useParams()
  const id = Number(ticketId)
  const [order, setOrder] = useState<ReaderTicket | null>(null)
  const [error, setError] = useState('')
  const [loading, setLoading] = useState(true)
  const [message, setMessage] = useState('')
  const [resending, setResending] = useState(false)

  useEffect(() => {
    let active = true
    if (!Number.isFinite(id) || id < 1) {
      setError('Ticket not found.')
      setLoading(false)
      return
    }
    ticketApi
      .getTicket(id)
      .then((value) => {
        if (active) setOrder(value)
      })
      .catch((caught) => {
        if (active) setError(caught instanceof ApiError ? caught.message : 'This ticket could not be loaded.')
      })
      .finally(() => {
        if (active) setLoading(false)
      })
    return () => {
      active = false
    }
  }, [id])

  async function resend() {
    setMessage('')
    setResending(true)
    try {
      const result = await ticketApi.resend(id)
      setMessage(result.detail || 'Ticket receipt sent to your email.')
    } catch (caught) {
      setMessage(caught instanceof ApiError ? caught.message : 'We could not resend the ticket right now.')
    } finally {
      setResending(false)
    }
  }

  if (loading) {
    return (
      <main className="ticket-page">
        <p role="status">Loading your ticket…</p>
      </main>
    )
  }

  if (error || !order) {
    return (
      <main className="ticket-page">
        <div className="ticket-empty" role="alert">
          <h1>Ticket unavailable</h1>
          <p>{error || 'Ticket not found.'}</p>
          <Link className="button button-outline" to="/account?tab=tickets">Back to my tickets</Link>
        </div>
      </main>
    )
  }

  const venue = order.eventDeliveryMode === 'ONLINE'
    ? (order.eventLocation || 'Online event')
    : [order.eventVenue, order.eventLocation].filter(Boolean).join(', ') || 'Venue to be announced'

  return (
    <main className="ticket-page">
      <Link className="ticket-back" to="/account?tab=tickets">
        <ArrowLeft aria-hidden="true" size={15} /> My tickets
      </Link>
      <header className="ticket-header">
        <span className="eyebrow">Event ticket</span>
        <h1>{order.eventTitle}</h1>
        <p className={`ticket-status is-${order.status.toLowerCase()}`}>{order.status}</p>
      </header>

      <section className="ticket-card">
        <p><CalendarDays aria-hidden="true" size={15} /> {formatDate(order.eventStartAt)}</p>
        <p><MapPin aria-hidden="true" size={15} /> {venue}</p>
        <p><Ticket aria-hidden="true" size={15} /> {order.ticketTypeName} · {order.quantity} ticket{order.quantity === 1 ? '' : 's'}</p>
        <p>Attendee: <strong>{order.holderName}</strong></p>
      </section>

      {order.tickets.length > 0 ? (
        <section className="ticket-codes">
          {order.tickets.map((ticket) => (
            <article className="ticket-code-card" key={ticket.id}>
              <span className="ticket-code-label">
                Ticket {ticket.ticketIndex + 1} · {ticket.holderName}
              </span>
              <img
                alt={`QR code for ticket ${ticket.ticketIndex + 1}`}
                className="qr-image"
                height={240}
                src={ticket.qrUrl || `/api/v1/verify/${encodeURIComponent(ticket.code)}/qr/`}
                width={240}
              />
              <strong className="ticket-code">{ticket.code}</strong>
              {ticket.checkedInAt && <span className="ticket-checked">Checked in</span>}
            </article>
          ))}
        </section>
      ) : (
        <p className="ticket-note">Tickets appear here once payment is confirmed.</p>
      )}

      <div className="ticket-actions">
        <button className="button button-outline" onClick={() => window.print()} type="button">
          <Printer aria-hidden="true" size={15} /> Print ticket
        </button>
        {order.tickets.length > 0 && (
          <a
            className="button button-outline"
            download
            href={`/api/v1/tickets/${order.id}/pdf/`}
          >
            <Download aria-hidden="true" size={15} /> Download ticket (PDF)
          </a>
        )}
        {order.status === 'SUCCESSFUL' && Number(order.amount) > 0 && (
          <a
            className="button button-outline"
            download
            href={`/api/v1/receipts/${encodeURIComponent(order.transactionReference)}/pdf/`}
          >
            <FileText aria-hidden="true" size={15} /> Download receipt (PDF)
          </a>
        )}
        {order.status === 'SUCCESSFUL' && (
          <button className="button button-primary" disabled={resending} onClick={() => void resend()} type="button">
            <Send aria-hidden="true" size={15} /> {resending ? 'Sending…' : 'Resend receipt'}
          </button>
        )}
      </div>
      {message && <p className="ticket-note" role="status">{message}</p>}
      <p className="ticket-note">Reference: <code>{order.transactionReference}</code></p>
    </main>
  )
}

export default TicketPage
