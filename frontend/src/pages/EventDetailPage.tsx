import { ArrowLeft, CalendarDays, LoaderCircle, MapPin, Ticket } from 'lucide-react'
import { useState } from 'react'
import type { FormEvent } from 'react'
import { Link, useLocation, useParams } from 'react-router-dom'
import { ApiError } from '../features/auth/apiClient'
import { getAuthPath } from '../features/auth/returnPath'
import { useAuth } from '../features/auth/useAuth'
import {
  useInitializeEventTicketCheckout,
  usePublicEvent,
} from '../features/events/eventQueries'
import * as checkoutNavigation from '../features/memberships/paystackCheckout'
import { usePageMeta } from '../hooks/usePageMeta'
import './StudioEvents.css'

function formatEventDate(value: string | null, timezone: string) {
  if (!value) return 'Not set'
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return 'Not set'
  try {
    return new Intl.DateTimeFormat(undefined, {
      dateStyle: 'medium',
      timeStyle: 'short',
      timeZone: timezone || 'UTC',
    }).format(date)
  } catch {
    return date.toLocaleString(undefined, {
      dateStyle: 'medium',
      timeStyle: 'short',
    })
  }
}

function formatPrice(price: string, currency: string) {
  const amount = Number(price)
  if (!Number.isFinite(amount)) return `${currency} ${price}`
  try {
    return new Intl.NumberFormat(undefined, {
      style: 'currency',
      currency,
    }).format(amount)
  } catch {
    return `${currency} ${amount.toFixed(2)}`
  }
}

function EventDetailPage() {
  usePageMeta('Event — The Journal', 'Event details and tickets from The Journal.')
  const { slug } = useParams()
  const location = useLocation()
  const { user } = useAuth()
  const eventQuery = usePublicEvent(slug)
  const checkout = useInitializeEventTicketCheckout()
  const [ticketTypeId, setTicketTypeId] = useState('')
  const [quantity, setQuantity] = useState('1')
  const [holderNameDraft, setHolderNameDraft] = useState<string | null>(null)
  const [holderEmailDraft, setHolderEmailDraft] = useState<string | null>(null)
  const [checkoutError, setCheckoutError] = useState('')
  const [termsAccepted, setTermsAccepted] = useState(false)
  const [freeOrderId, setFreeOrderId] = useState<number | null>(null)
  const readerDefaults = user?.role === 'READER' ? user : null
  const holderName = holderNameDraft ?? readerDefaults?.displayName ?? ''
  const holderEmail = holderEmailDraft ?? readerDefaults?.email ?? ''

  if (eventQuery.isLoading) {
    return (
      <main className="public-event-detail">
        <p className="public-events-state" role="status">
          Loading event…
        </p>
      </main>
    )
  }

  if (eventQuery.isError || !eventQuery.data) {
    const notFound =
      eventQuery.error instanceof ApiError && eventQuery.error.status === 404
    return (
      <main className="public-event-detail">
        <div className="public-events-state" role="alert">
          <h1>{notFound ? 'Event not found' : 'Event unavailable'}</h1>
          <p>
            {notFound
              ? 'This event is not published or does not exist.'
              : 'The event could not be loaded right now. Please try again later.'}
          </p>
          <Link className="text-link" to="/events">
            <ArrowLeft aria-hidden="true" size={14} /> Back to events
          </Link>
        </div>
      </main>
    )
  }

  const event = eventQuery.data
  const selectedTicket =
    event.ticketTypes.find((ticket) => String(ticket.id) === ticketTypeId) ??
    event.ticketTypes[0]
  const loginPath = getAuthPath(
    '/login',
    `${location.pathname}${location.search}`,
  )
  const remaining = (ticket: { remainingQuantity?: number; quantityAvailable: number }) =>
    ticket.remainingQuantity ?? ticket.quantityAvailable

  async function handleCheckout(submitEvent: FormEvent<HTMLFormElement>) {
    submitEvent.preventDefault()
    setCheckoutError('')
    if (!selectedTicket) return
    if (!termsAccepted) {
      setCheckoutError('Please accept the no-refunds policy to continue.')
      return
    }
    const parsedQuantity = Number(quantity)
    if (!Number.isSafeInteger(parsedQuantity) || parsedQuantity < 1) {
      setCheckoutError('Choose a valid ticket quantity.')
      return
    }
    if (parsedQuantity > (selectedTicket.perOrderLimit ?? 10)) {
      setCheckoutError(`You can get up to ${selectedTicket.perOrderLimit ?? 10} tickets per person for this ticket type.`)
      return
    }
    if (!holderName.trim() || !holderEmail.trim()) {
      setCheckoutError('Enter the ticket holder name and email.')
      return
    }
    try {
      const result = await checkout.mutateAsync({
        ticket_type_id: selectedTicket.id,
        quantity: parsedQuantity,
        holder_name: holderName.trim(),
        holder_email: holderEmail.trim(),
      })
      if (result.status === 'successful' && result.free) {
        setFreeOrderId(result.order?.id ?? 0)
        return
      }
      if (result.authorizationUrl) {
        const authorizationUrl = checkoutNavigation.getSafePaystackAuthorizationUrl(
          result.authorizationUrl,
        )
        if (!authorizationUrl) {
          setCheckoutError(
            'Checkout could not be opened safely. Please try again later.',
          )
          return
        }
        checkoutNavigation.redirectToPaystack(authorizationUrl)
        return
      }
      setCheckoutError('Checkout could not be started. Please try again.')
    } catch (error) {
      setCheckoutError(
        error instanceof ApiError
          ? error.message
          : error instanceof Error
            ? error.message
            : 'Checkout could not be started. Please try again.',
      )
    }
  }

  return (
    <main className="public-event-detail">
      <Link className="text-link" to="/events">
        <ArrowLeft aria-hidden="true" size={14} /> All events
      </Link>
      <span className="eyebrow" style={{ display: 'block', marginTop: '1rem' }}>
        {event.deliveryMode === 'ONLINE' ? 'Online event' : 'In person'}
      </span>
      <h1>{event.title}</h1>
      <div className="public-event-meta">
        <CalendarDays aria-hidden="true" size={14} />{' '}
        {formatEventDate(event.startAt, event.timezone)} –{' '}
        {formatEventDate(event.endAt, event.timezone)} ({event.timezone})
      </div>
      <div className="public-event-meta">
        <MapPin aria-hidden="true" size={14} />{' '}
        {event.deliveryMode === 'ONLINE'
          ? 'Online event'
          : [event.venue, event.location].filter(Boolean).join(', ') ||
            'Venue to be confirmed'}
      </div>
      {event.organizerType === 'EXTERNAL' && event.organizerName && (
        <p className="public-event-meta">
          Organised by {event.organizerName}, hosted on this publication.
        </p>
      )}
      {event.coverImageUrl && (
        <img
          alt=""
          className="public-event-detail-cover"
          src={event.coverImageUrl}
        />
      )}
      {event.description && (
        <p className="public-event-detail-description">{event.description}</p>
      )}

      <section aria-labelledby="public-event-tickets-title">
        <h2 id="public-event-tickets-title" className="eyebrow">
          Tickets
        </h2>
        {event.ticketTypes.length === 0 ? (
          <p className="public-events-state">
            Ticket information will be announced soon.
          </p>
        ) : (
          <ul className="public-event-ticket-list">
            {event.ticketTypes.map((ticket) => (
              <li key={ticket.id}>
                <span>
                  <strong>{ticket.name}</strong>
                  {ticket.description && (
                    <span className="public-event-meta">
                      {' '}
                      · {ticket.description}
                    </span>
                  )}
                </span>
                <span>
                  {Number(ticket.price) === 0
                    ? 'Free'
                    : formatPrice(ticket.price, ticket.currency)}{' '}
                  · {remaining(ticket) > 0 ? `${remaining(ticket)} available` : 'Sold out'}
                </span>
              </li>
            ))}
          </ul>
        )}
        {event.ticketTypes.length > 0 && freeOrderId !== null && (
          <div className="public-events-state" role="status">
            <p>
              <Ticket aria-hidden="true" size={14} /> Your free ticket
              {freeOrderId ? ` (#${freeOrderId})` : ''} has been issued.
            </p>
            <Link className="text-link" to={`/tickets/${freeOrderId}`}>
              View your tickets
            </Link>
          </div>
        )}
        {event.ticketTypes.length > 0 && freeOrderId === null && !user && (
          <p className="public-event-meta">
            <Link className="text-link" to={loginPath}>
              Log in
            </Link>{' '}
            with a reader account to buy tickets.
          </p>
        )}
        {event.ticketTypes.length > 0 && freeOrderId === null && user && user.role !== 'READER' && (
          <p className="public-event-meta">
            Ticket checkout is available from a reader account.
          </p>
        )}
        {event.ticketTypes.length > 0 && freeOrderId === null && user?.role === 'READER' && (
          <form onSubmit={(event) => void handleCheckout(event)} noValidate>
            <label>
              Ticket type
              <select
                onChange={(changeEvent) => setTicketTypeId(changeEvent.target.value)}
                value={selectedTicket ? String(selectedTicket.id) : ''}
              >
                {event.ticketTypes.map((ticket) => (
                  <option key={ticket.id} value={ticket.id}>
                    {ticket.name} —{' '}
                    {Number(ticket.price) === 0
                      ? 'Free'
                      : formatPrice(ticket.price, ticket.currency)}{' '}
                    ({remaining(ticket)} available)
                  </option>
                ))}
              </select>
            </label>
            <label>
              Quantity
              <input
                inputMode="numeric"
                max={Math.max(1, Math.min(10, selectedTicket ? remaining(selectedTicket) : 1))}
                min={1}
                onChange={(changeEvent) => setQuantity(changeEvent.target.value)}
                type="number"
                value={quantity}
              />
            </label>
            <label>
              Ticket holder name
              <input
                onChange={(changeEvent) => setHolderNameDraft(changeEvent.target.value)}
                required
                type="text"
                value={holderName}
              />
            </label>
            <label>
              Ticket holder email
              <input
                onChange={(changeEvent) => setHolderEmailDraft(changeEvent.target.value)}
                required
                type="email"
                value={holderEmail}
              />
            </label>
            {selectedTicket && (
              <p className="public-event-meta">
                Total due now:{' '}
                <strong>
                  {Number(selectedTicket.price) === 0
                    ? 'Free'
                    : formatPrice(
                        (
                          Number(selectedTicket.price) *
                          (Number(quantity) || 1)
                        ).toFixed(2),
                        selectedTicket.currency,
                      )}
                </strong>
              </p>
            )}
            <label className="checkout-terms-check">
              <input
                checked={termsAccepted}
                onChange={(event) => setTermsAccepted(event.target.checked)}
                type="checkbox"
              />
              <span>
                All sales are final. See our{' '}
                <Link to="/refund-policy">No Refunds policy</Link>.
              </span>
            </label>
            {checkoutError && (
              <p className="public-events-state" role="alert">
                {checkoutError}
              </p>
            )}
            <button
              className="button button-primary"
              disabled={
                checkout.isPending ||
                !termsAccepted ||
                !selectedTicket ||
                remaining(selectedTicket) <= 0
              }
              type="submit"
            >
              {checkout.isPending && (
                <LoaderCircle aria-hidden="true" size={15} />
              )}
              {selectedTicket && remaining(selectedTicket) <= 0
                ? 'Sold out'
                : selectedTicket && Number(selectedTicket.price) === 0
                  ? 'Get free ticket'
                  : 'Pay for tickets'}
            </button>
          </form>
        )}
      </section>
    </main>
  )
}

export default EventDetailPage
