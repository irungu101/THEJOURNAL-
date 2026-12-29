import {
  Archive,
  CalendarDays,
  ChevronLeft,
  ChevronRight,
  ExternalLink,
  FilePlus2,
  LoaderCircle,
  MapPin,
  Pencil,
  RefreshCw,
  RotateCcw,
  Search,
  Send,
  Ticket,
  Undo2,
} from 'lucide-react'
import { useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { ApiError } from '../features/auth/apiClient'
import { useCreatorEvents, useUpdateEvent } from '../features/events/eventQueries'
import type { CreatorEvent, EventStatus } from '../features/events/eventTypes'
import './StudioEvents.css'

const pageSize = 12

const statusLabels: Record<EventStatus, string> = {
  DRAFT: 'Draft',
  PUBLISHED: 'Published',
  ARCHIVED: 'Archived',
}

function formatEventDate(value: string, timezone: string) {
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

function eventVenueLabel(event: CreatorEvent) {
  if (event.deliveryMode === 'ONLINE') return 'Online event'
  return [event.venue, event.location].filter(Boolean).join(', ') || 'Venue not set'
}

function StudioEventsPage() {
  const [search, setSearch] = useState('')
  const [status, setStatus] = useState<EventStatus | ''>('')
  const [page, setPage] = useState(1)
  const [actionError, setActionError] = useState('')
  const [pendingEventId, setPendingEventId] = useState<number | null>(null)
  const updateEvent = useUpdateEvent()

  const filters = useMemo(
    () => ({
      search: search.trim() || undefined,
      status,
      page,
      pageSize,
    }),
    [page, search, status],
  )
  const eventsQuery = useCreatorEvents(filters)
  const response = eventsQuery.data
  const events = response?.results ?? []
  const totalPages = Math.max(1, Math.ceil((response?.count ?? 0) / pageSize))

  async function changeStatus(event: CreatorEvent, nextStatus: EventStatus) {
    if (nextStatus === 'ARCHIVED') {
      const confirmed = window.confirm(
        `Archive “${event.title}”? It will leave the public events page.`,
      )
      if (!confirmed) return
    }
    if (nextStatus === 'DRAFT' && event.status === 'PUBLISHED') {
      const confirmed = window.confirm(
        `Unpublish “${event.title}”? Readers will no longer see it.`,
      )
      if (!confirmed) return
    }
    setActionError('')
    setPendingEventId(event.id)
    try {
      await updateEvent.mutateAsync({
        id: event.id,
        payload: { status: nextStatus },
      })
    } catch (error) {
      setActionError(
        error instanceof Error
          ? error.message
          : 'The event status could not be updated.',
      )
    } finally {
      setPendingEventId(null)
    }
  }

  return (
    <section
      aria-labelledby="studio-page-title"
      className="studio-section-page studio-events-page"
    >
      <header className="studio-page-heading studio-events-heading">
        <div>
          <span className="studio-eyebrow">Events</span>
          <h1 id="studio-page-title">Events</h1>
          <p>
            Plan readings, workshops and gatherings, publish them when they are
            ready, and set up ticket types for your readers.
          </p>
        </div>
        <Link className="studio-primary-action" to="/studio/events/new">
          <FilePlus2 aria-hidden="true" size={17} />
          Create event
        </Link>
      </header>

      <div
        aria-label="Event filters"
        className="studio-events-filters"
        role="group"
      >
        <label className="studio-events-search">
          <Search aria-hidden="true" size={17} />
          <span className="sr-only">Search events</span>
          <input
            onChange={(event) => {
              setSearch(event.target.value)
              setPage(1)
            }}
            placeholder="Search events"
            type="search"
            value={search}
          />
        </label>
        <label>
          <span>Status</span>
          <select
            onChange={(event) => {
              setStatus(event.target.value as EventStatus | '')
              setPage(1)
            }}
            value={status}
          >
            <option value="">All statuses</option>
            {Object.entries(statusLabels).map(([value, label]) => (
              <option key={value} value={value}>
                {label}
              </option>
            ))}
          </select>
        </label>
      </div>

      {actionError && (
        <p className="studio-events-error" role="alert">
          {actionError}
        </p>
      )}

      {eventsQuery.isLoading ? (
        <div
          aria-live="polite"
          className="studio-events-loading"
          role="status"
        >
          <LoaderCircle aria-hidden="true" className="studio-spin" size={22} />
          Loading publication events…
        </div>
      ) : eventsQuery.isError ? (
        <div className="studio-events-error-panel" role="alert">
          <h2>Events are unavailable.</h2>
          <p>
            {eventsQuery.error instanceof ApiError
              ? eventsQuery.error.message
              : 'The events service could not be reached.'}
          </p>
          <button
            className="studio-secondary-action"
            disabled={eventsQuery.isFetching}
            onClick={() => void eventsQuery.refetch()}
            type="button"
          >
            <RefreshCw aria-hidden="true" size={15} /> Try again
          </button>
        </div>
      ) : events.length === 0 ? (
        <div className="studio-events-empty">
          <CalendarDays aria-hidden="true" size={26} />
          <h2>
            {response?.count
              ? 'No events match these filters.'
              : 'No events yet.'}
          </h2>
          <p>
            {response?.count
              ? 'Try a different search word or status.'
              : 'Create an event to start planning your next gathering.'}
          </p>
          {!response?.count && (
            <Link className="studio-secondary-action" to="/studio/events/new">
              <FilePlus2 aria-hidden="true" size={16} /> Create an event
            </Link>
          )}
        </div>
      ) : (
        <>
          <div className="studio-events-results">
            <span>
              {response?.count ?? 0}{' '}
              {response?.count === 1 ? 'event' : 'events'}
            </span>
            <span>Sorted by most recently updated</span>
          </div>
          <section aria-label="Publication events" className="studio-events-list">
            {events.map((event) => {
              const isPending = pendingEventId === event.id
              return (
                <article className="studio-event-card" key={event.id}>
                  <div className="studio-event-cover">
                    {event.coverImageUrl ? (
                      <img alt="" src={event.coverImageUrl} />
                    ) : (
                      <CalendarDays aria-hidden="true" size={24} />
                    )}
                  </div>
                  <div className="studio-event-main">
                    <div className="studio-event-title-line">
                      <h2>
                        <Link to={`/studio/events/${event.id}/edit`}>
                          {event.title}
                        </Link>
                      </h2>
                      <span
                        className={`studio-event-status is-${event.status.toLowerCase()}`}
                      >
                        {statusLabels[event.status]}
                      </span>
                    </div>
                    <p className="studio-event-meta">
                      <span>
                        <CalendarDays aria-hidden="true" size={14} />
                        {formatEventDate(event.startAt, event.timezone)}
                      </span>
                      <span>
                        <MapPin aria-hidden="true" size={14} />
                        {eventVenueLabel(event)}
                      </span>
                      <span>
                        <Ticket aria-hidden="true" size={14} />
                        {event.ticketTypes.length}{' '}
                        {event.ticketTypes.length === 1
                          ? 'ticket type'
                          : 'ticket types'}
                      </span>
                      <span>
                        {event.deliveryMode === 'ONLINE' ? 'Online' : 'In person'}
                      </span>
                    </p>
                    <p className="studio-event-description">
                      {event.description || 'No description has been added yet.'}
                    </p>
                    <div
                      aria-label={`${event.title} actions`}
                      className="studio-event-actions"
                    >
                      <Link
                        className="studio-secondary-action"
                        to={`/studio/events/${event.id}/edit`}
                      >
                        <Pencil aria-hidden="true" size={15} /> Edit
                      </Link>
                      <Link
                        className="studio-secondary-action"
                        to={`/studio/events/${event.id}/checkin`}
                      >
                        <Ticket aria-hidden="true" size={15} /> Attendees
                      </Link>
                      <Link
                        className="studio-secondary-action"
                        to={`/studio/scan?event=${event.id}`}
                      >
                        <Ticket aria-hidden="true" size={15} /> Open scanner
                      </Link>
                      <button
                        className="studio-secondary-action"
                        onClick={() => {
                          const url = `${window.location.origin}/events/${encodeURIComponent(event.slug)}`
                          void navigator.clipboard?.writeText(url)
                        }}
                        type="button"
                      >
                        <ExternalLink aria-hidden="true" size={15} /> Share link
                      </button>
                      {event.status === 'PUBLISHED' && (
                        <a
                          className="studio-secondary-action"
                          href={`/events/${encodeURIComponent(event.slug)}`}
                          rel="noreferrer"
                          target="_blank"
                        >
                          <ExternalLink aria-hidden="true" size={15} /> Public page
                        </a>
                      )}
                      {event.status === 'DRAFT' && (
                        <button
                          className="studio-primary-action"
                          disabled={isPending}
                          onClick={() => void changeStatus(event, 'PUBLISHED')}
                          type="button"
                        >
                          {isPending ? (
                            <LoaderCircle aria-hidden="true" size={15} />
                          ) : (
                            <Send aria-hidden="true" size={15} />
                          )}
                          Publish
                        </button>
                      )}
                      {event.status === 'PUBLISHED' && (
                        <>
                          <button
                            className="studio-secondary-action"
                            disabled={isPending}
                            onClick={() => void changeStatus(event, 'DRAFT')}
                            type="button"
                          >
                            <Undo2 aria-hidden="true" size={15} />
                            Unpublish
                          </button>
                          <button
                            className="studio-secondary-action"
                            disabled={isPending}
                            onClick={() => void changeStatus(event, 'ARCHIVED')}
                            type="button"
                          >
                            <Archive aria-hidden="true" size={15} />
                            Archive
                          </button>
                        </>
                      )}
                      {event.status === 'ARCHIVED' && (
                        <button
                          className="studio-secondary-action"
                          disabled={isPending}
                          onClick={() => void changeStatus(event, 'DRAFT')}
                          type="button"
                        >
                          <RotateCcw aria-hidden="true" size={15} />
                          Restore draft
                        </button>
                      )}
                    </div>
                  </div>
                </article>
              )
            })}
          </section>
          {totalPages > 1 && (
            <nav aria-label="Event list pages" className="studio-events-pagination">
              <button
                className="studio-secondary-action"
                disabled={page <= 1 || eventsQuery.isFetching}
                onClick={() => setPage((current) => Math.max(1, current - 1))}
                type="button"
              >
                <ChevronLeft aria-hidden="true" size={16} /> Previous
              </button>
              <span>
                Page {page} of {totalPages}
              </span>
              <button
                className="studio-secondary-action"
                disabled={page >= totalPages || eventsQuery.isFetching}
                onClick={() =>
                  setPage((current) => Math.min(totalPages, current + 1))
                }
                type="button"
              >
                Next <ChevronRight aria-hidden="true" size={16} />
              </button>
            </nav>
          )}
        </>
      )}
    </section>
  )
}

export default StudioEventsPage
