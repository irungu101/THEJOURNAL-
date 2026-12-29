import { rememberLoginIntent } from '../features/auth/postLoginRedirect'
import { ArrowLeft, CalendarDays, LoaderCircle, MapPin, Share2, Ticket } from 'lucide-react'
import { useState } from 'react'
import type { FormEvent } from 'react'
import { Link, useLocation, useParams } from 'react-router-dom'
import { ApiError } from '../features/auth/apiClient'
import { Button, FormField, Input, Select } from '../components/ui/StudioForm'
import { getAuthPath } from '../features/auth/returnPath'
import { useAuth } from '../features/auth/useAuth'
import {
  useInitializeEventTicketCheckout,
  usePublicEvent,
} from '../features/events/eventQueries'
import * as checkoutNavigation from '../features/memberships/paystackCheckout'
import { usePageMeta } from '../hooks/usePageMeta'
import { formatMoney } from '../lib/money'
import Money from '../components/common/Money'
import './StudioEvents.css'

function formatEventDate(value: string | null) {
  if (!value) return 'Not set'
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return 'Not set'
  try {
    return new Intl.DateTimeFormat(undefined, {
      dateStyle: 'medium',
      timeStyle: 'short',
      timeZone: 'Africa/Nairobi',
    }).format(date)
  } catch {
    return date.toLocaleString(undefined, {
      dateStyle: 'medium',
      timeStyle: 'short',
    })
  }
}

function formatPrice(price: string, currency: string) {
  return formatMoney(price, currency)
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
  const [freeOrderId, setFreeOrderId] = useState<number | null>(null)
  const readerDefaults = user?.role === 'READER' ? user : null
  const holderName = holderNameDraft ?? readerDefaults?.displayName ?? ''
  const holderEmail = holderEmailDraft ?? readerDefaults?.email ?? ''

  if (eventQuery.isLoading) {
    return (
      <div className="public-event-detail">
        <p className="public-events-state" role="status">
          Loading event…
        </p>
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
          <Link className="text-link" to="/events">
            <ArrowLeft aria-hidden="true" size={14} /> Back to events
          </Link>
        </div>
      </div>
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
  const endValue = event.effectiveEndAt ?? event.endAt
  const eventEnded =
    event.salesStatus === 'EVENT_ENDED' ||
    (endValue ? new Date(endValue).getTime() <= Date.now() : false)
  const ticketSalesStatus =
    selectedTicket?.salesStatus ??
    (event.stopSalesAtStart && new Date(event.startAt).getTime() <= Date.now()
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

  async function handleCheckout(submitEvent: FormEvent<HTMLFormElement>) {
    submitEvent.preventDefault()
    setCheckoutError('')
    if (!selectedTicket) return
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
    <div className="public-event-detail">
      <Link className="text-link" to="/events">
        <ArrowLeft aria-hidden="true" size={14} /> All events
      </Link>
      <span className="eyebrow" style={{ display: 'block', marginTop: '1rem' }}>
        {event.deliveryMode === 'ONLINE' ? 'Online event' : 'In person'}
      </span>
      <h1>{event.title}</h1>
      {event.salesStatus === 'CANCELLED' && (
        <p className="public-events-state" role="alert">
          This event has been cancelled.
        </p>
      )}
      <div className="public-event-meta">
        <CalendarDays aria-hidden="true" size={14} />{' '}
        {formatEventDate(event.startAt)} –{' '}
        {event.effectiveEndAt || event.endAt
          ? formatEventDate(event.effectiveEndAt ?? event.endAt)
          : '11:59 PM on the start day'}{' '}
        (Nairobi time)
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
      <div className="public-event-actions">
        <a
          className="studio-secondary-action"
          href={`/api/v1/events/${encodeURIComponent(event.slug)}/calendar.ics/`}
        >
          <CalendarDays aria-hidden="true" size={14} /> Add to calendar
        </a>
        <button
          className="studio-secondary-action"
          onClick={async () => {
            const url = `${window.location.origin}/events/${encodeURIComponent(event.slug)}`
            if (navigator.share) {
              try {
                await navigator.share({ title: event.title, url })
                return
              } catch {
                /* fall through */
              }
            }
            try {
              await navigator.clipboard.writeText(url)
            } catch {
              /* ignore */
            }
          }}
          type="button"
        >
          <Share2 aria-hidden="true" size={14} /> Share
        </button>
      </div>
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
          {event.ticketTypes.length > 0 && (
            <span
              className={`public-event-sales-state is-${salesStateClass}`}
              role="status"
            >
              {salesStateLabel}
            </span>
          )}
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
                  {Number(ticket.price) === 0 ? (
                    'Free'
                  ) : (
                    <Money amount={ticket.price} currency={ticket.currency} />
                  )}{' '}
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
          <p className="public-event-meta">
            Ticket checkout is available from a reader account.
          </p>
        )}
        {event.ticketTypes.length > 0 && freeOrderId === null && user?.role === 'READER' && (
          <form onSubmit={(event) => void handleCheckout(event)} noValidate>
            <FormField label="Ticket type">
              <Select
                aria-label="Ticket type"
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
              </Select>
            </FormField>
            <FormField label="Quantity">
              <Input
                aria-label="Quantity"
                inputMode="numeric"
                max={Math.max(1, Math.min(10, selectedTicket ? remaining(selectedTicket) : 1))}
                min={1}
                onChange={(changeEvent) => setQuantity(changeEvent.target.value)}
                type="number"
                value={quantity}
              />
            </FormField>
            <FormField label="Ticket holder name">
              <Input
                aria-label="Ticket holder name"
                onChange={(changeEvent) => setHolderNameDraft(changeEvent.target.value)}
                required
                type="text"
                value={holderName}
              />
            </FormField>
            <FormField label="Ticket holder email">
              <Input
                aria-label="Ticket holder email"
                onChange={(changeEvent) => setHolderEmailDraft(changeEvent.target.value)}
                required
                type="email"
                value={holderEmail}
              />
            </FormField>
            {selectedTicket && (
              <p className="public-event-meta">
                Total due now:{' '}
                <strong>
                  {Number(selectedTicket.price) === 0 ? (
                    'Free'
                  ) : (
                    <Money
                      amount={(
                        Number(selectedTicket.price) *
                        (Number(quantity) || 1)
                      ).toFixed(2)}
                      currency={selectedTicket.currency}
                    />
                  )}
                </strong>
              </p>
            )}
            <p className="checkout-terms-note">
              By paying you agree to our <Link to="/terms-of-service">Terms</Link>.
            </p>
            {checkoutError && (
              <p className="public-events-state" role="alert">
                {checkoutError}
              </p>
            )}
            <Button
              disabled={
                checkout.isPending ||
                !selectedTicket ||
                salesState !== 'ON_SALE'
              }
              loading={checkout.isPending}
              type="submit"
              variant="primary"
            >
              {checkout.isPending && (
                <LoaderCircle aria-hidden="true" size={15} />
              )}
              {salesState !== 'ON_SALE'
                ? salesStateLabel
                : selectedTicket && Number(selectedTicket.price) === 0
                  ? 'Get free ticket'
                  : 'Pay for tickets'}
            </Button>
          </form>
        )}
      </section>
    </div>
  )
}

export default EventDetailPage