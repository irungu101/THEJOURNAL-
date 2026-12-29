import { rememberLoginIntent } from '../features/auth/postLoginRedirect'
import {
  ArrowLeft,
  CalendarDays,
  Clock,
  LoaderCircle,
  MapPin,
  Minus,
  Plus,
  Share2,
  Ticket,
  User,
} from 'lucide-react'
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
import {
  formatDurationMinutes,
  formatNairobiPlain,
  formatNairobiRange,
} from '../lib/nairobiTime'
import Money from '../components/common/Money'
import './StudioEvents.css'

function parseDate(value: string | null | undefined): Date | null {
  if (!value) return null
  const date = new Date(value)
  return Number.isNaN(date.getTime()) ? null : date
}

function EventDetailPage() {
  usePageMeta('Event — The Journal', 'Event details and tickets from The Journal.')
  const { slug } = useParams()
  const location = useLocation()
  const { user } = useAuth()
  const eventQuery = usePublicEvent(slug)
  const checkout = useInitializeEventTicketCheckout()
  const [selectedTypeId, setSelectedTypeId] = useState<number>(0)
  const [quantity, setQuantity] = useState(1)
  const [holderNameDraft, setHolderNameDraft] = useState<string | null>(null)
  const [holderEmailDraft, setHolderEmailDraft] = useState<string | null>(null)
  const [checkoutError, setCheckoutError] = useState('')
  const [freeOrderId, setFreeOrderId] = useState<number | null>(null)
  const [shareNote, setShareNote] = useState('')
  const readerDefaults = user?.role === 'READER' ? user : null
  const holderName = holderNameDraft ?? readerDefaults?.displayName ?? ''
  const holderEmail = holderEmailDraft ?? readerDefaults?.email ?? ''

  if (eventQuery.isLoading) {
    return (
      <div className="public-event-detail">
        <div className="public-events-state" role="status">
          Loading event…
        </div>
      </div>
    )
  }

  if (eventQuery.isError || !eventQuery.data) {
    const notFound =
      eventQuery.error instanceof ApiError && eventQuery.error.status === 404
    return (
      <div className="public-event-detail">
        <div className="public-events-state" role="alert">
          <h1>{notFound ? 'Event not found' : 'Event unavailable'}</h1>
          <p>
            {notFound
              ? 'This event is not published or does not exist.'
              : 'The event could not be loaded right now. Please try again later.'}
          </p>
          <Link className="button button-secondary" to="/events">
            <ArrowLeft aria-hidden="true" size={14} /> All events
          </Link>
        </div>
      </div>
    )
  }

  const event = eventQuery.data
  const startDate = parseDate(event.startAt)
  const endDate = parseDate(event.effectiveEndAt ?? event.endAt)
  const durationMinutes =
    startDate && endDate ? Math.max(0, (endDate.getTime() - startDate.getTime()) / 60_000) : 0
  const selectedTicket =
    event.ticketTypes.find((ticket) => ticket.id === selectedTypeId) ??
    event.ticketTypes[0]
  const loginPath = getAuthPath('/login', `${location.pathname}${location.search}`)
  const remaining = (ticket: { remainingQuantity?: number; quantityAvailable: number }) =>
    ticket.remainingQuantity ?? ticket.quantityAvailable
  const ticketEnd = parseDate(event.effectiveEndAt ?? event.endAt)
  const eventEnded =
    event.salesStatus === 'EVENT_ENDED' ||
    (ticketEnd ? ticketEnd.getTime() <= Date.now() : false)
  const ticketSalesStatus =
    selectedTicket?.salesStatus ??
    (event.stopSalesAtStart && parseDate(event.startAt)!.getTime() <= Date.now()
      ? 'SALES_CLOSED'
      : event.salesStatus)
  let salesState = 'ON_SALE'
  if (event.salesStatus === 'CANCELLED') salesState = 'CANCELLED'
  else if (eventEnded) salesState = 'EVENT_ENDED'
  else if (ticketSalesStatus === 'NOT_STARTED') salesState = 'NOT_STARTED'
  else if (ticketSalesStatus === 'SALES_CLOSED' || ticketSalesStatus === 'CANCELLED') {
    salesState = 'SALES_CLOSED'
  } else if (
    ticketSalesStatus === 'SOLD_OUT' ||
    (selectedTicket && remaining(selectedTicket) <= 0)
  ) {
    salesState = 'SOLD_OUT'
  }
  const salesLabel: Record<string, string> = {
    ON_SALE: 'Tickets on sale',
    NOT_STARTED: 'Sales have not started',
    SALES_CLOSED: 'Sales closed',
    EVENT_ENDED: 'This event has ended',
    SOLD_OUT: 'Sold out',
    CANCELLED: 'Cancelled',
  }
  const salesStateLabel = salesLabel[salesState] ?? 'Tickets on sale'
  const salesStateClass = salesState.toLowerCase().replace(/_/g, '-')
  const openDate =
    parseDate(event.salesStartAt) ??
    parseDate(selectedTicket?.salesStartAt ?? event.salesStartAt)
  const whenText =
    startDate && endDate
      ? formatNairobiRange(startDate, endDate)
      : startDate
        ? formatNairobiPlain(startDate)
        : 'Date to be confirmed'
  const venueText =
    event.deliveryMode === 'ONLINE'
      ? 'Online event'
      : [event.venue, event.location].filter(Boolean).join(', ') || 'Venue to be confirmed'
  const mapQuery = event.deliveryMode === 'ONLINE' ? '' : venueText
  const totalPrice = selectedTicket
    ? Number(selectedTicket.price) * Math.max(1, quantity)
    : 0
  const selectedIsFree = selectedTicket ? Number(selectedTicket.price) === 0 : false
  const maxQuantity = selectedTicket
    ? Math.max(
        1,
        Math.min(
          selectedTicket.perOrderLimit ?? 10,
          remaining(selectedTicket),
          10,
        ),
      )
    : 1

  function chooseQuantity(next: number) {
    if (!selectedTicket) return
    setSelectedTypeId(selectedTicket.id)
    setQuantity(Math.max(1, Math.min(maxQuantity, next)))
  }

  function selectType(ticketId: number) {
    if (selectedTypeId === ticketId) return
    setSelectedTypeId(ticketId)
    setQuantity(1)
  }

  async function handleCheckout(submitEvent: FormEvent<HTMLFormElement>) {
    submitEvent.preventDefault()
    setCheckoutError('')
    if (!selectedTicket) return
    const parsedQuantity = Math.max(1, Math.min(maxQuantity, quantity))
    if (parsedQuantity > (selectedTicket.perOrderLimit ?? 10)) {
      setCheckoutError(
        `You can get up to ${selectedTicket.perOrderLimit ?? 10} tickets per person for this ticket type.`,
      )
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
          setCheckoutError('Checkout could not be opened safely. Please try again later.')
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

  async function handleShare() {
    const url = `${window.location.origin}/events/${encodeURIComponent(event.slug)}`
    if (navigator.share) {
      try {
        await navigator.share({ title: event.title, url })
        return
      } catch {
        /* fall through to copy */
      }
    }
    try {
      await navigator.clipboard.writeText(url)
      setShareNote('Link copied.')
    } catch {
      setShareNote('Could not copy the link. Copy it from the address bar.')
    }
  }

  return (
    <article className="public-event-detail">
      <Link className="text-link event-detail-back" to="/events">
        <ArrowLeft aria-hidden="true" size={14} /> All events
      </Link>
      <header className="event-detail-header">
        <span className="event-detail-type">
          {event.deliveryMode === 'ONLINE' ? 'Online' : 'In person'}
        </span>
        <h1>{event.title}</h1>
      </header>
      {event.coverImageUrl && (
        <img alt="" className="public-event-detail-cover" src={event.coverImageUrl} />
      )}
      {event.salesStatus === 'CANCELLED' && (
        <p className="event-detail-banner" role="alert">
          This event has been cancelled.
        </p>
      )}

      <div className="event-detail-layout">
        <div className="event-detail-main">
          <dl className="event-detail-facts">
            <div className="event-detail-row">
              <dt>
                <CalendarDays aria-hidden="true" size={16} /> When
              </dt>
              <dd>
                {whenText}
                <span className="event-detail-zone">Nairobi time</span>
              </dd>
            </div>
            <div className="event-detail-row">
              <dt>
                <MapPin aria-hidden="true" size={16} /> Where
              </dt>
              <dd>
                {venueText}
                {mapQuery && (
                  <a
                    className="text-link"
                    href={`https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(mapQuery)}`}
                    rel="noreferrer"
                    target="_blank"
                  >
                    Open in maps
                  </a>
                )}
                {event.deliveryMode === 'ONLINE' && (
                  <span className="event-detail-note">
                    The joining link is sent with your ticket.
                  </span>
                )}
              </dd>
            </div>
            <div className="event-detail-row">
              <dt>
                <Clock aria-hidden="true" size={16} /> Duration
              </dt>
              <dd>{durationMinutes > 0 ? formatDurationMinutes(durationMinutes) : 'To be confirmed'}</dd>
            </div>
            <div className="event-detail-row">
              <dt>
                <User aria-hidden="true" size={16} /> Organiser
              </dt>
              <dd>
                {event.organizerType === 'EXTERNAL' && event.organizerName
                  ? `${event.organizerName}, hosted on this publication`
                  : 'The Journal'}
              </dd>
            </div>
          </dl>

          <div className="event-detail-actions">
            <a
              className="button button-secondary"
              href={`/api/v1/events/${encodeURIComponent(event.slug)}/calendar.ics/`}
            >
              <CalendarDays aria-hidden="true" size={15} /> Add to calendar
            </a>
            <button
              className="button button-secondary"
              onClick={() => void handleShare()}
              type="button"
            >
              <Share2 aria-hidden="true" size={15} /> Share
            </button>
          </div>
          {shareNote && (
            <p className="event-detail-note" role="status">
              {shareNote}
            </p>
          )}

          {event.description && (
            <section className="event-detail-section">
              <h2>About this event</h2>
              <p className="public-event-detail-description">{event.description}</p>
            </section>
          )}
        </div>

        <aside aria-labelledby="public-event-tickets-title" className="event-ticket-panel">
          <div className="event-ticket-panel-head">
            <h2 id="public-event-tickets-title">Tickets</h2>
            {event.ticketTypes.length > 0 && (
              <span className={`public-event-sales-state is-${salesStateClass}`} role="status">
                {salesStateLabel}
              </span>
            )}
          </div>

          {salesState === 'CANCELLED' && (
            <p className="event-detail-banner calm">Ticket sales are closed because this event was cancelled.</p>
          )}
          {salesState === 'NOT_STARTED' && (
            <p className="event-ticket-note">
              {openDate
                ? `Sales open ${formatNairobiPlain(openDate)} (Nairobi time).`
                : 'Ticket sales have not started yet.'}
            </p>
          )}
          {salesState === 'SALES_CLOSED' && (
            <p className="event-ticket-note">Ticket sales for this event are closed.</p>
          )}
          {salesState === 'EVENT_ENDED' && (
            <p className="event-ticket-note">This event has ended.</p>
          )}
          {salesState === 'SOLD_OUT' && (
            <p className="event-ticket-note">All tickets for this event are sold out.</p>
          )}

          {event.ticketTypes.length === 0 ? (
            <p className="public-events-state">Ticket information will be announced soon.</p>
          ) : (
            <ul className="event-ticket-rows">
              {event.ticketTypes.map((ticket) => {
                const isSelected = selectedTicket?.id === ticket.id
                const left = remaining(ticket)
                const rowQuantity = isSelected ? quantity : 0
                return (
                  <li
                    className={`event-ticket-row${isSelected ? ' is-selected' : ''}`}
                    key={ticket.id}
                  >
                    <div className="event-ticket-row-info">
                      <button
                        className="event-ticket-row-name"
                        onClick={() => selectType(ticket.id)}
                        type="button"
                      >
                        {ticket.name}
                      </button>
                      {ticket.description && (
                        <span className="event-ticket-row-note">{ticket.description}</span>
                      )}
                      {left > 0 && left <= 10 && (
                        <span className="event-ticket-row-low">Only {left} left</span>
                      )}
                    </div>
                    <div className="event-ticket-row-price">
                      {Number(ticket.price) === 0 ? (
                        <span className="money-main">Free</span>
                      ) : (
                        <Money amount={ticket.price} currency={ticket.currency} />
                      )}
                    </div>
                    <div className="event-ticket-stepper" aria-label={`Quantity for ${ticket.name}`}>
                      <button
                        aria-label={`Decrease quantity for ${ticket.name}`}
                        disabled={!isSelected || rowQuantity <= 1}
                        onClick={() => chooseQuantity(quantity - 1)}
                        type="button"
                      >
                        <Minus aria-hidden="true" size={14} />
                      </button>
                      <span aria-live="polite">{rowQuantity}</span>
                      <button
                        aria-label={`Increase quantity for ${ticket.name}`}
                        disabled={
                          salesState !== 'ON_SALE' ||
                          left <= 0 ||
                          (isSelected && rowQuantity >= maxQuantity)
                        }
                        onClick={() => {
                          if (!isSelected) {
                            selectType(ticket.id)
                            setQuantity(1)
                          } else {
                            chooseQuantity(quantity + 1)
                          }
                        }}
                        type="button"
                      >
                        <Plus aria-hidden="true" size={14} />
                      </button>
                    </div>
                  </li>
                )
              })}
            </ul>
          )}

          {freeOrderId !== null && (
            <div className="event-ticket-note" role="status">
              <p>
                <Ticket aria-hidden="true" size={14} /> Your free ticket
                {freeOrderId ? ` (#${freeOrderId})` : ''} has been issued.
              </p>
              <Link className="button button-primary" to="/account">
                My tickets
              </Link>
            </div>
          )}

          {event.ticketTypes.length > 0 && freeOrderId === null && !user && (
            <p className="event-ticket-note">
              <Link
                className="text-link"
                onClick={() =>
                  rememberLoginIntent(`${location.pathname}${location.search}`, 'tickets')
                }
                to={loginPath}
              >
                Log in
              </Link>{' '}
              with a reader account to buy tickets.
            </p>
          )}
          {event.ticketTypes.length > 0 && freeOrderId === null && user && user.role !== 'READER' && (
            <p className="event-ticket-note">Ticket checkout is available from a reader account.</p>
          )}
          {event.ticketTypes.length > 0 && freeOrderId === null && user?.role === 'READER' && (
            <form className="event-ticket-form" onSubmit={(formEvent) => void handleCheckout(formEvent)} noValidate>
              <label className="event-ticket-field">
                <span>Ticket holder name</span>
                <input
                  aria-label="Ticket holder name"
                  onChange={(changeEvent) => setHolderNameDraft(changeEvent.target.value)}
                  required
                  type="text"
                  value={holderName}
                />
              </label>
              <label className="event-ticket-field">
                <span>Ticket holder email</span>
                <input
                  aria-label="Ticket holder email"
                  onChange={(changeEvent) => setHolderEmailDraft(changeEvent.target.value)}
                  required
                  type="email"
                  value={holderEmail}
                />
              </label>
              {selectedTicket && (
                <p className="event-ticket-total">
                  <span>Total</span>
                  <strong>
                    {selectedIsFree ? (
                      'Free'
                    ) : (
                      <Money amount={totalPrice.toFixed(2)} currency={selectedTicket.currency} />
                    )}
                  </strong>
                </p>
              )}
              {checkoutError && (
                <p className="event-ticket-error" role="alert">
                  {checkoutError}
                </p>
              )}
              <button
                className="button button-primary event-ticket-submit"
                disabled={checkout.isPending || !selectedTicket || salesState !== 'ON_SALE'}
                type="submit"
              >
                {checkout.isPending && <LoaderCircle aria-hidden="true" size={15} />}
                {salesState !== 'ON_SALE'
                  ? salesStateLabel
                  : selectedIsFree
                    ? 'RSVP'
                    : 'Get tickets'}
              </button>
              <p className="checkout-terms-note">
                By paying you agree to our <Link to="/terms-of-service">Terms</Link>.
              </p>
            </form>
          )}
        </aside>
      </div>
    </article>
  )
}

export default EventDetailPage
