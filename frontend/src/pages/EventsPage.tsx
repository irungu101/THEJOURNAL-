import { ArrowRight, MapPin } from 'lucide-react'
import { useState } from 'react'
import { Link } from 'react-router-dom'
import Money from '../components/common/Money'
import Photo from '../components/common/Photo'
import { usePublicEvents } from '../features/events/eventQueries'
import type { PublicEvent } from '../features/events/eventTypes'
import { useSiteSettings } from '../features/site/SiteSettingsContext'
import { usePageMeta } from '../hooks/usePageMeta'
import {
  formatNairobiShort,
  MONTHS,
  nairobiParts,
} from '../lib/nairobiTime'
import './StudioEvents.css'

function eventStatus(event: PublicEvent, now: number) {
  const end = new Date(event.effectiveEndAt ?? event.endAt ?? event.startAt).getTime()
  if (event.salesStatus === 'CANCELLED') return 'Cancelled'
  if (end <= now || event.salesStatus === 'EVENT_ENDED') return 'Ended'
  const tickets = event.ticketTypes ?? []
  if (
    event.salesStatus === 'SOLD_OUT' ||
    (tickets.length > 0 &&
      tickets.every(
        (ticket) =>
          ticket.salesStatus === 'SOLD_OUT' ||
          (ticket.remainingQuantity ?? ticket.quantityAvailable) <= 0,
      ))
  ) {
    return 'Sold out'
  }
  return 'On sale'
}

function fromPrice(event: PublicEvent): { amount: string; currency: string } | null {
  const prices = (event.ticketTypes ?? [])
    .filter((ticket) => ticket.isActive !== false)
    .map((ticket) => ({ amount: Number(ticket.price), currency: ticket.currency || 'KES' }))
    .filter((item) => Number.isFinite(item.amount) && item.amount > 0)
  if (prices.length === 0) return null
  const cheapest = prices.reduce((lowest, item) =>
    item.amount < lowest.amount ? item : lowest,
  )
  return { amount: cheapest.amount.toFixed(2), currency: cheapest.currency }
}

function EventCard({ event, now }: { event: PublicEvent; now: number }) {
  const date = new Date(event.startAt)
  const parts = Number.isNaN(date.getTime()) ? null : nairobiParts(date)
  const endValue = event.effectiveEndAt ?? event.endAt
  const status = eventStatus(event, now)
  const price = fromPrice(event)
  return (
    <article className="event-list-card pe-event-card">
      <Link
        aria-label={event.title}
        className="pe-event-photo"
        to={`/events/${encodeURIComponent(event.slug)}`}
      >
        <Photo
          alt={event.title}
          fallbackTitle={event.title}
          ratio="card"
          sizes="(min-width: 1200px) 380px, (min-width: 800px) 33vw, 100vw"
          src={event.coverImageUrl ?? undefined}
        />
      </Link>
      <div className="event-list-card-body">
        <p className="pe-event-date">
          <span className="event-date-month">{parts ? MONTHS[parts.month - 1] : '—'}</span>{' '}
          <span className="event-date-day">{parts ? parts.day : '—'}</span>
        </p>
        <div className="event-list-card-top">
          <span className={`event-status is-${status.toLowerCase().replace(/\s+/g, '-')}`}>
            {status}
          </span>
          <span className="event-type-label">
            {event.deliveryMode === 'ONLINE' ? 'Online' : 'In person'}
          </span>
        </div>
        <h2>
          <Link to={`/events/${encodeURIComponent(event.slug)}`}>{event.title}</Link>
        </h2>
        <p className="event-list-card-meta">
          {parts ? formatNairobiShort(date) : 'Date to be confirmed'}
          {endValue && !Number.isNaN(new Date(endValue).getTime())
            ? ` – ${formatNairobiShort(new Date(endValue)).split(', ')[1]}`
            : ''}{' '}
          · Nairobi time
        </p>
        <p className="event-list-card-meta">
          <MapPin aria-hidden="true" size={14} />{' '}
          {event.deliveryMode === 'ONLINE'
            ? 'Online event'
            : [event.venue, event.location].filter(Boolean).join(', ') ||
              'Venue to be confirmed'}
        </p>
        <div className="event-list-card-foot">
          {price ? (
            <span className="event-from-price">
              from <Money amount={price.amount} currency={price.currency} />
            </span>
          ) : (
            <span className="event-from-price">Free</span>
          )}
          <Link className="text-link" to={`/events/${encodeURIComponent(event.slug)}`}>
            Event details <ArrowRight aria-hidden="true" size={14} />
          </Link>
        </div>
      </div>
    </article>
  )
}

function EventsPage() {
  usePageMeta('Events — The Journal', 'Readings, workshops and live conversations from The Journal.')
  const { eventsEnabled } = useSiteSettings()
  const eventsQuery = usePublicEvents(1, eventsEnabled)
  const [view, setView] = useState<'upcoming' | 'past'>('upcoming')
  const now = Date.now()
  const allEvents = eventsQuery.data?.results ?? []
  const upcoming = allEvents
    .filter((event) => {
      const endValue = event.effectiveEndAt ?? event.endAt ?? event.startAt
      return new Date(endValue).getTime() > now && event.salesStatus !== 'CANCELLED'
    })
    .sort((a, b) => new Date(a.startAt).getTime() - new Date(b.startAt).getTime())
  const past = allEvents
    .filter((event) => {
      const endValue = event.effectiveEndAt ?? event.endAt ?? event.startAt
      return new Date(endValue).getTime() <= now || event.salesStatus === 'CANCELLED'
    })
    .sort((a, b) => new Date(b.startAt).getTime() - new Date(a.startAt).getTime())

  if (!eventsEnabled) {
    return (
      <div className="public-events-page">
        <header className="public-events-header">
          <span className="eyebrow">Events</span>
          <h1>Events are taking a break.</h1>
          <p>Check back soon for new dates and gatherings.</p>
          <Link className="button button-primary" to="/">
            Return home <ArrowRight aria-hidden="true" size={15} />
          </Link>
        </header>
      </div>
    )
  }

  return (
    <div className="public-events-page">
      <header className="public-events-header">
        <span className="eyebrow">Gatherings and conversations</span>
        <h1>Events</h1>
        <p>Readings, workshops and live conversations from the publication.</p>
      </header>

      <div className="event-filter-row" role="group" aria-label="Filter events">
        <button
          aria-pressed={view === 'upcoming'}
          className="event-filter-button"
          onClick={() => setView('upcoming')}
          type="button"
        >
          Upcoming
        </button>
        <button
          aria-pressed={view === 'past'}
          className="event-filter-button"
          onClick={() => setView('past')}
          type="button"
        >
          Past
        </button>
      </div>

      {eventsQuery.isLoading ? (
        <div className="event-list" aria-label="Loading events" role="status">
          {[0, 1, 2].map((item) => (
            <div className="event-list-skeleton" key={item} />
          ))}
        </div>
      ) : eventsQuery.isError ? (
        <div className="public-events-state" role="alert">
          <p>Events are temporarily unavailable. Please try again later.</p>
          <button
            className="button button-secondary"
            onClick={() => void eventsQuery.refetch()}
            type="button"
          >
            Try again
          </button>
        </div>
      ) : view === 'upcoming' ? (
        upcoming.length === 0 ? (
          <div className="public-events-state">
            <p>There are no upcoming events right now.</p>
            <Link className="button button-secondary" to="/articles">
              Read the articles
            </Link>
          </div>
        ) : (
          <>
            <div className="event-list">
              {upcoming.map((event) => (
                <EventCard event={event} key={event.id} now={now} />
              ))}
            </div>
            {past.length > 0 && (
              <details className="event-past-details">
                <summary>Past events ({past.length})</summary>
                <div className="event-list">
                  {past.map((event) => (
                    <EventCard event={event} key={event.id} now={now} />
                  ))}
                </div>
              </details>
            )}
          </>
        )
      ) : past.length === 0 ? (
        <div className="public-events-state">
          <p>No past events yet.</p>
          <Link className="button button-secondary" to="/events">
            See upcoming events
          </Link>
        </div>
      ) : (
        <div className="event-list">
          {past.map((event) => (
            <EventCard event={event} key={event.id} now={now} />
          ))}
        </div>
      )}
    </div>
  )
}

export default EventsPage
