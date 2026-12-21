import { ArrowRight, CalendarDays, MapPin } from 'lucide-react'
import { Link } from 'react-router-dom'
import { usePublicEvents } from '../features/events/eventQueries'
import { useSiteSettings } from '../features/site/SiteSettingsContext'
import { usePageMeta } from '../hooks/usePageMeta'
import './StudioEvents.css'

function formatEventDate(value: string) {
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return 'Date to be confirmed'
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

function EventsPage() {
  usePageMeta('Events — The Journal', 'Readings, workshops and live conversations from The Journal.')
  const { eventsEnabled } = useSiteSettings()
  const eventsQuery = usePublicEvents(1, eventsEnabled)
  const now = Date.now()
  const events = (eventsQuery.data?.results ?? []).filter((event) => {
    const endValue = event.effectiveEndAt ?? event.endAt
    return !endValue || new Date(endValue).getTime() > now
  })

  if (!eventsEnabled) {
    return (
      <main className="public-events-page">
        <header className="public-events-header">
          <span className="eyebrow">Events</span>
          <h1>Events are taking a break.</h1>
          <p>Check back soon for new dates and gatherings.</p>
          <Link className="button button-primary" to="/">
            Return home <ArrowRight aria-hidden="true" size={15} />
          </Link>
        </header>
      </main>
    )
  }

  return (
    <main className="public-events-page">
      <header className="public-events-header">
        <span className="eyebrow">Gatherings and conversations</span>
        <h1>Events</h1>
        <p>
          Readings, workshops and live conversations from the publication.
          Check back for new dates.
        </p>
      </header>

      {eventsQuery.isLoading ? (
        <p className="public-events-state" role="status">
          Loading events…
        </p>
      ) : eventsQuery.isError ? (
        <div className="public-events-state" role="alert">
          <p>Events are temporarily unavailable. Please try again later.</p>
          <button
            className="button button-outline"
            onClick={() => void eventsQuery.refetch()}
            type="button"
          >
            Try again
          </button>
        </div>
      ) : events.length === 0 ? (
        <p className="public-events-state">
          There are no published events right now. Please check back soon.
        </p>
      ) : (
        <div className="public-events-grid">
          {events.map((event) => (
            <article className="public-event-card" key={event.id}>
              {event.coverImageUrl && (
                <img
                  alt=""
                  className="public-event-card-cover"
                  src={event.coverImageUrl}
                />
              )}
              <div className="public-event-card-body">
                <span className="eyebrow">
                  {event.deliveryMode === 'ONLINE' ? 'Online event' : 'In person'}
                </span>
                <h2>
                  <Link to={`/events/${encodeURIComponent(event.slug)}`}>
                    {event.title}
                  </Link>
                </h2>
                <span className="public-event-meta">
                  <CalendarDays aria-hidden="true" size={13} />{' '}
                  {formatEventDate(event.startAt)}
                </span>
                <span className="public-event-meta">
                  <MapPin aria-hidden="true" size={13} />{' '}
                  {event.deliveryMode === 'ONLINE'
                    ? 'Online'
                    : [event.venue, event.location]
                        .filter(Boolean)
                        .join(', ') || 'Venue to be confirmed'}
                </span>
                {event.description && <p>{event.description}</p>}
                <Link
                  className="text-link"
                  to={`/events/${encodeURIComponent(event.slug)}`}
                >
                  Event details <ArrowRight aria-hidden="true" size={14} />
                </Link>
              </div>
            </article>
          ))}
        </div>
      )}
    </main>
  )
}

export default EventsPage
