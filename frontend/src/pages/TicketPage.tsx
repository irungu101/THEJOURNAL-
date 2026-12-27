import { ArrowLeft, CalendarDays, Download, FileText, MapPin, Printer, Send, Ticket, X } from 'lucide-react'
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

type TicketItem = ReaderTicket['tickets'][number]

function TicketPassCard({
  order,
  ticket,
  venue,
  onShow,
}: {
  order: ReaderTicket
  ticket: TicketItem
  venue: string
  onShow: () => void
}) {
  const qrSrc = ticket.qrUrl || `/api/v1/verify/${encodeURIComponent(ticket.code)}/qr/`
  return (
    <article className="ticket-pass">
      <div className="ticket-pass-head">
        <span className="ticket-brand">
          <img alt="The Journal" className="ticket-brand-logo" height={30} src="/favicon.svg" width={30} />
          <span>The Journal</span>
        </span>
        <span className="ticket-admit-strip">Admit one</span>
      </div>
      <h2 className="ticket-pass-title">{order.eventTitle}</h2>
      <p className="ticket-pass-line">
        <CalendarDays aria-hidden="true" size={15} /> {formatDate(order.eventStartAt)}
      </p>
      <p className="ticket-pass-line">
        <MapPin aria-hidden="true" size={15} /> {venue}
      </p>
      <dl className="ticket-pass-meta">
        <div>
          <dt>Attendee</dt>
          <dd>{ticket.holderName}</dd>
        </div>
        <div>
          <dt>Ticket</dt>
          <dd>
            {order.ticketTypeName} · No. {ticket.ticketIndex + 1}
          </dd>
        </div>
      </dl>
      <div className="ticket-qr-tile">
        <img
          alt={`QR code for ticket ${ticket.ticketIndex + 1}`}
          className="qr-image ticket-qr"
          height={300}
          src={qrSrc}
          width={300}
        />
        <strong className="ticket-code">{ticket.code}</strong>
        {ticket.checkedInAt && <span className="ticket-checked">Checked in</span>}
      </div>
      <div className="ticket-pass-actions">
        <button className="button button-primary" onClick={onShow} type="button">
          Show ticket
        </button>
        <a
          className="button button-outline"
          download
          href={`/api/v1/tickets/${order.id}/png/?ticket=${ticket.id}`}
        >
          <Download aria-hidden="true" size={15} /> Download ticket (PNG)
        </a>
      </div>
      <div className="ticket-admit-strip ticket-admit-footer">Admit one</div>
    </article>
  )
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
  const [showTicket, setShowTicket] = useState<TicketItem | null>(null)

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

  useEffect(() => {
    if (!showTicket) return
    function onKey(event: KeyboardEvent) {
      if (event.key === 'Escape') setShowTicket(null)
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [showTicket])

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
      <div className="ticket-page">
        <p role="status">Loading your ticket…</p>
      </div>
    )
  }

  if (error || !order) {
    return (
      <div className="ticket-page">
        <div className="ticket-empty" role="alert">
          <h1>Ticket unavailable</h1>
          <p>{error || 'Ticket not found.'}</p>
          <Link className="button button-outline" to="/account?tab=tickets">Back to my tickets</Link>
        </div>
      </div>
    )
  }

  const venue = order.eventDeliveryMode === 'ONLINE'
    ? (order.eventLocation || 'Online event')
    : [order.eventVenue, order.eventLocation].filter(Boolean).join(', ') || 'Venue to be announced'

  return (
    <div className="ticket-page">
      <Link className="ticket-back" to="/account?tab=tickets">
        <ArrowLeft aria-hidden="true" size={15} /> My tickets
      </Link>
      <header className="ticket-header">
        <span className="eyebrow">Event ticket</span>
        <h1>{order.eventTitle}</h1>
        <p className={`ticket-status is-${order.status.toLowerCase()}`}>{order.status}</p>
      </header>

      {order.tickets.length > 0 ? (
        <section className="ticket-codes">
          {order.tickets.map((ticket) => (
            <TicketPassCard
              key={ticket.id}
              onShow={() => setShowTicket(ticket)}
              order={order}
              ticket={ticket}
              venue={venue}
            />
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
      <p className="ticket-note">
        <Ticket aria-hidden="true" size={14} /> Reference: <code>{order.transactionReference}</code>
      </p>

      {showTicket && (
        <div
          aria-label="Show ticket"
          aria-modal="true"
          className="show-pass-overlay"
          role="dialog"
        >
          <button
            aria-label="Close"
            className="show-pass-close"
            onClick={() => setShowTicket(null)}
            type="button"
          >
            <X aria-hidden="true" size={24} />
          </button>
          <div className="show-pass-card">
            <img
              alt={`QR code for ticket ${showTicket.ticketIndex + 1}`}
              className="show-pass-qr"
              src={showTicket.qrUrl || `/api/v1/verify/${encodeURIComponent(showTicket.code)}/qr/`}
            />
            <p className="show-pass-code">{showTicket.code}</p>
            <p className="show-pass-tip">Raise your screen brightness for easier scanning.</p>
          </div>
        </div>
      )}
    </div>
  )
}

export default TicketPage
