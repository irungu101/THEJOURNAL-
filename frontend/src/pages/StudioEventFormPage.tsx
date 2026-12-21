import {
  ArrowLeft,
  Archive,
  CalendarDays,
  ExternalLink,
  LoaderCircle,
  MapPin,
  Pencil,
  Plus,
  RefreshCw,
  RotateCcw,
  Save,
  Send,
  Ticket,
  Undo2,
} from 'lucide-react'
import { useMemo, useState } from 'react'
import type { FormEvent } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import { ApiError } from '../features/auth/apiClient'
import { editorialPhotos } from '../features/articles/photos'
import {
  useCreateEvent,
  useCreateTicketType,
  useCreatorEvent,
  useEventTicketTypes,
  useUpdateEvent,
  useUpdateTicketType,
} from '../features/events/eventQueries'
import type {
  CreatorEvent,
  EventDeliveryMode,
  EventOrganizerType,
  EventPayload,
  EventStatus,
  EventTicketType,
  TicketTypePayload,
} from '../features/events/eventTypes'
import './StudioEvents.css'

interface EventFormValues {
  title: string
  slug: string
  description: string
  coverImageUrl: string
  venue: string
  location: string
  deliveryMode: EventDeliveryMode
  startAt: string
  endAt: string
  stopSalesAtStart: boolean
  timezone: string
  organizerType: EventOrganizerType
  organizerName: string
  organizerEmail: string
  organizerPhone: string
}

const timezoneOptions = [
  'UTC',
  'Africa/Lagos',
  'Africa/Accra',
  'Africa/Nairobi',
  'Africa/Johannesburg',
  'Europe/London',
  'Europe/Paris',
  'America/New_York',
  'America/Los_Angeles',
  'Asia/Tokyo',
]

function toDateTimeLocal(value: string | null | undefined) {
  if (!value) return ''
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return ''
  return new Date(date.getTime() - date.getTimezoneOffset() * 60_000)
    .toISOString()
    .slice(0, 16)
}

function fromDateTimeLocal(value: string): string | null {
  if (!value) return null
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return null
  return date.toISOString()
}

function formatDate(value: string) {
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

const coverImageOptions = Object.entries(editorialPhotos).map(([key, photo]) => ({
  label: key
    .replace(/([A-Z])/g, ' $1')
    .replace(/^./, (letter) => letter.toUpperCase()),
  value: photo.src,
}))

function initialValues(event?: CreatorEvent): EventFormValues {
  return {
    title: event?.title ?? '',
    slug: event?.slug ?? '',
    description: event?.description ?? '',
    coverImageUrl: event?.coverImageUrl ?? '',
    venue: event?.venue ?? '',
    location: event?.location ?? '',
    deliveryMode: event?.deliveryMode ?? 'IN_PERSON',
    startAt: toDateTimeLocal(event?.startAt),
    endAt: toDateTimeLocal(event?.endAt),
    stopSalesAtStart: event?.stopSalesAtStart ?? false,
    timezone: event?.timezone ?? 'UTC',
    organizerType: event?.organizerType ?? 'CREATOR',
    organizerName: event?.organizerName ?? '',
    organizerEmail: event?.organizerEmail ?? '',
    organizerPhone: event?.organizerPhone ?? '',
  }
}

function StudioEventFormPage() {
  const { id: routeId } = useParams()
  const parsedId = routeId ? Number(routeId) : undefined
  const id =
    parsedId && Number.isSafeInteger(parsedId) && parsedId > 0
      ? parsedId
      : undefined
  const eventQuery = useCreatorEvent(id)

  if (routeId && !id) {
    return (
      <section className="studio-section-page" role="alert">
        <h1>Event not found.</h1>
        <Link className="studio-back-link" to="/studio/events">
          <ArrowLeft aria-hidden="true" size={15} /> Back to events
        </Link>
      </section>
    )
  }

  if (id && eventQuery.isLoading) {
    return (
      <div className="studio-events-loading" role="status" aria-live="polite">
        <LoaderCircle aria-hidden="true" className="studio-spin" size={22} />
        Loading event…
      </div>
    )
  }

  if (id && (eventQuery.isError || !eventQuery.data)) {
    return (
      <section
        className="studio-section-page studio-events-error-panel"
        role="alert"
      >
        <h1>Unable to load this event.</h1>
        <p>
          {eventQuery.error instanceof Error
            ? eventQuery.error.message
            : 'The event could not be found or loaded.'}
        </p>
        <button
          className="studio-secondary-action"
          onClick={() => void eventQuery.refetch()}
          type="button"
        >
          <RefreshCw aria-hidden="true" size={15} /> Try again
        </button>
        <Link className="studio-back-link" to="/studio/events">
          <ArrowLeft aria-hidden="true" size={15} /> Back to events
        </Link>
      </section>
    )
  }

  return <EventEditor event={eventQuery.data} key={id ?? 'new'} />
}

function TicketTypeManager({
  eventId,
  eventEndAt,
}: {
  eventId: number
  eventEndAt?: string | null
}) {
  const ticketsQuery = useEventTicketTypes(eventId)
  const createTicket = useCreateTicketType(eventId)
  const updateTicket = useUpdateTicketType(eventId)
  const [editingTicketId, setEditingTicketId] = useState<number | null>(null)
  const [name, setName] = useState('')
  const [description, setDescription] = useState('')
  const [price, setPrice] = useState('')
  const [currency, setCurrency] = useState('KES')
  const [quantity, setQuantity] = useState('50')
  const [salesStartAt, setSalesStartAt] = useState('')
  const [salesEndAt, setSalesEndAt] = useState('')
  const [isActive, setIsActive] = useState(true)
  const [errors, setErrors] = useState<Record<string, string>>({})
  const [message, setMessage] = useState('')
  const [actionError, setActionError] = useState('')
  const [pendingTicketId, setPendingTicketId] = useState<number | null>(null)

  const isSaving = createTicket.isPending || updateTicket.isPending

  function resetForm() {
    setEditingTicketId(null)
    setName('')
    setDescription('')
    setPrice('')
    setCurrency('KES')
    setQuantity('50')
    setSalesStartAt('')
    setSalesEndAt('')
    setIsActive(true)
    setErrors({})
  }

  function startEdit(ticket: EventTicketType) {
    setEditingTicketId(ticket.id)
    setName(ticket.name)
    setDescription(ticket.description)
    setPrice(ticket.price)
    setCurrency(ticket.currency)
    setQuantity(String(ticket.quantityAvailable))
    setSalesStartAt(toDateTimeLocal(ticket.salesStartAt))
    setSalesEndAt(toDateTimeLocal(ticket.salesEndAt))
    setIsActive(ticket.isActive)
    setErrors({})
    setMessage('')
    setActionError('')
  }

  async function handleSubmit(submitEvent: FormEvent<HTMLFormElement>) {
    submitEvent.preventDefault()
    setMessage('')
    setActionError('')
    const nextErrors: Record<string, string> = {}
    if (!name.trim()) nextErrors.name = 'Enter a ticket name.'
    const numericPrice = Number(price)
    if (!price.trim() || !Number.isFinite(numericPrice) || numericPrice < 0) {
      nextErrors.price = 'Enter a price of zero or more.'
    } else if (numericPrice > 0 && !Number.isInteger(numericPrice)) {
      nextErrors.price = 'Enter a whole number for the ticket price.'
    }
    const normalizedCurrency = currency.trim().toUpperCase()
    if (!/^[A-Za-z]{3}$/.test(normalizedCurrency)) {
      nextErrors.currency = 'Enter a three-letter currency code.'
    } else if (
      numericPrice > 0 &&
      normalizedCurrency === 'KES' &&
      numericPrice < 10
    ) {
      nextErrors.price = 'Paid tickets must cost at least KES 10.'
    }
    const numericQuantity = Number(quantity)
    if (
      !quantity.trim() ||
      !Number.isInteger(numericQuantity) ||
      numericQuantity < 1
    ) {
      nextErrors.quantityAvailable = 'Enter a whole number of at least 1.'
    }
    if (salesStartAt && salesEndAt) {
      const startDate = new Date(salesStartAt)
      const endDate = new Date(salesEndAt)
      if (
        !Number.isNaN(startDate.getTime()) &&
        !Number.isNaN(endDate.getTime()) &&
        endDate <= startDate
      ) {
        nextErrors.salesEndAt = 'Ticket sales must end after they start.'
      }
    }
    if (eventEndAt) {
      const eventEnd = new Date(eventEndAt).getTime()
      if (
        salesStartAt &&
        !Number.isNaN(eventEnd) &&
        new Date(salesStartAt).getTime() >= eventEnd
      ) {
        nextErrors.salesStartAt = 'Ticket sales must start before the event ends.'
      }
      if (
        salesEndAt &&
        !Number.isNaN(eventEnd) &&
        new Date(salesEndAt).getTime() > eventEnd
      ) {
        nextErrors.salesEndAt = 'Ticket sales must end no later than the event ends.'
      }
    }
    setErrors(nextErrors)
    if (Object.keys(nextErrors).length > 0) return

    const payload: TicketTypePayload = {
      name: name.trim(),
      description: description.trim(),
      price: numericPrice.toFixed(2),
      currency: normalizedCurrency,
      quantityAvailable: numericQuantity,
      salesStartAt: fromDateTimeLocal(salesStartAt),
      salesEndAt: fromDateTimeLocal(salesEndAt),
      isActive,
    }
    try {
      if (editingTicketId !== null) {
        await updateTicket.mutateAsync({
          ticketId: editingTicketId,
          payload,
        })
        setMessage('Ticket type updated.')
      } else {
        await createTicket.mutateAsync(payload)
        setMessage('Ticket type added.')
      }
      resetForm()
    } catch (error) {
      setActionError(
        error instanceof ApiError
          ? error.message
          : 'The ticket type could not be saved.',
      )
    }
  }

  async function toggleTicket(ticket: EventTicketType) {
    setActionError('')
    setMessage('')
    setPendingTicketId(ticket.id)
    try {
      await updateTicket.mutateAsync({
        ticketId: ticket.id,
        payload: { isActive: !ticket.isActive },
      })
      setMessage(
        ticket.isActive ? 'Ticket type deactivated.' : 'Ticket type activated.',
      )
    } catch (error) {
      setActionError(
        error instanceof ApiError
          ? error.message
          : 'The ticket type could not be updated.',
      )
    } finally {
      setPendingTicketId(null)
    }
  }

  const tickets = ticketsQuery.data ?? []

  return (
    <section
      aria-labelledby="studio-ticket-title"
      className="studio-ticket-section"
    >
      <h2 id="studio-ticket-title">Ticket types</h2>
      <p className="studio-event-form-note">
        Set up the ticket options readers can see on the public event page.
      </p>

      {ticketsQuery.isLoading ? (
        <div className="studio-events-loading" role="status">
          <LoaderCircle aria-hidden="true" className="studio-spin" size={20} />
          Loading ticket types…
        </div>
      ) : ticketsQuery.isError ? (
        <div className="studio-events-error-panel" role="alert">
          <p>Ticket types could not be loaded.</p>
          <button
            className="studio-secondary-action"
            onClick={() => void ticketsQuery.refetch()}
            type="button"
          >
            <RefreshCw aria-hidden="true" size={15} /> Try again
          </button>
        </div>
      ) : tickets.length === 0 ? (
        <p className="studio-event-form-note">No ticket types yet.</p>
      ) : (
        <div className="studio-ticket-list">
          {tickets.map((ticket) => (
            <article className="studio-ticket-row" key={ticket.id}>
              <div>
                <h3>{ticket.name}</h3>
                <div className="studio-ticket-meta">
                  <span>{formatPrice(ticket.price, ticket.currency)}</span>
                  <span>{ticket.quantityAvailable} available</span>
                  <span>
                    Sales:{' '}
                    {ticket.salesStartAt
                      ? formatDate(ticket.salesStartAt)
                      : 'From now'}{' '}
                    –{' '}
                    {ticket.salesEndAt
                      ? formatDate(ticket.salesEndAt)
                      : 'Event end'}
                  </span>
                  <span
                    className={`studio-ticket-state${
                      ticket.isActive ? '' : ' is-inactive'
                    }`}
                  >
                    {ticket.isActive ? 'Active' : 'Inactive'}
                  </span>
                </div>
                {ticket.description && (
                  <p className="studio-event-form-note">{ticket.description}</p>
                )}
              </div>
              <div className="studio-ticket-actions">
                <button
                  aria-label={`Edit ${ticket.name}`}
                  className="studio-secondary-action"
                  disabled={pendingTicketId === ticket.id}
                  onClick={() => startEdit(ticket)}
                  type="button"
                >
                  <Pencil aria-hidden="true" size={15} /> Edit
                </button>
                <button
                  aria-label={`${
                    ticket.isActive ? 'Deactivate' : 'Activate'
                  } ${ticket.name}`}
                  className="studio-secondary-action"
                  disabled={pendingTicketId === ticket.id}
                  onClick={() => void toggleTicket(ticket)}
                  type="button"
                >
                  {ticket.isActive ? 'Deactivate' : 'Activate'}
                </button>
              </div>
            </article>
          ))}
        </div>
      )}

      <form className="studio-ticket-form" noValidate onSubmit={handleSubmit}>
        <h3 className="studio-event-form-note">
          {editingTicketId !== null
            ? 'Edit ticket type'
            : 'Add a ticket type'}
        </h3>
        <div className="studio-ticket-form-grid">
          <label className="studio-event-field">
            <span>Ticket name</span>
            <input
              aria-invalid={Boolean(errors.name)}
              onChange={(event) => setName(event.target.value)}
              required
              type="text"
              value={name}
            />
            {errors.name && (
              <span className="studio-event-field-error">{errors.name}</span>
            )}
          </label>
          <label className="studio-event-field">
            <span>Price</span>
            <input
              aria-invalid={Boolean(errors.price)}
              inputMode="decimal"
              onChange={(event) => setPrice(event.target.value)}
              placeholder="0.00"
              required
              type="text"
              value={price}
            />
            {errors.price && (
              <span className="studio-event-field-error">{errors.price}</span>
            )}
          </label>
          <label className="studio-event-field">
            <span>Currency</span>
            <input
              aria-invalid={Boolean(errors.currency)}
              maxLength={3}
              onChange={(event) => setCurrency(event.target.value)}
              required
              type="text"
              value={currency}
            />
            {errors.currency && (
              <span className="studio-event-field-error">
                {errors.currency}
              </span>
            )}
          </label>
          <label className="studio-event-field">
            <span>Available quantity</span>
            <input
              aria-invalid={Boolean(errors.quantityAvailable)}
              inputMode="numeric"
              min={1}
              onChange={(event) => setQuantity(event.target.value)}
              required
              type="number"
              value={quantity}
            />
            {errors.quantityAvailable && (
              <span className="studio-event-field-error">
                {errors.quantityAvailable}
              </span>
            )}
          </label>
          <label className="studio-event-field">
            <span>Sales start</span>
            <input
              aria-invalid={Boolean(errors.salesStartAt)}
              onChange={(event) => setSalesStartAt(event.target.value)}
              type="datetime-local"
              value={salesStartAt}
            />
            {errors.salesStartAt && (
              <span className="studio-event-field-error">
                {errors.salesStartAt}
              </span>
            )}
          </label>
          <label className="studio-event-field">
            <span>Sales end</span>
            <input
              aria-invalid={Boolean(errors.salesEndAt)}
              onChange={(event) => setSalesEndAt(event.target.value)}
              type="datetime-local"
              value={salesEndAt}
            />
            {errors.salesEndAt && (
              <span className="studio-event-field-error">
                {errors.salesEndAt}
              </span>
            )}
          </label>
          <label className="studio-event-field is-wide">
            <span>Ticket description</span>
            <textarea
              onChange={(event) => setDescription(event.target.value)}
              rows={2}
              value={description}
            />
          </label>
        </div>
        <label className="studio-ticket-checkbox">
          <input
            checked={isActive}
            onChange={(event) => setIsActive(event.target.checked)}
            type="checkbox"
          />
          Ticket sales active
        </label>
        {actionError && (
          <p className="studio-event-form-error" role="alert">
            {actionError}
          </p>
        )}
        {message && (
          <p className="studio-event-success" role="status">
            {message}
          </p>
        )}
        <div className="studio-event-form-actions">
          <button
            className="studio-primary-action"
            disabled={isSaving}
            type="submit"
          >
            {isSaving ? (
              <LoaderCircle aria-hidden="true" size={15} />
            ) : (
              <Plus aria-hidden="true" size={15} />
            )}
            {editingTicketId !== null
              ? 'Save ticket type'
              : 'Add ticket type'}
          </button>
          {editingTicketId !== null && (
            <button
              className="studio-secondary-action"
              onClick={resetForm}
              type="button"
            >
              Cancel
            </button>
          )}
        </div>
      </form>
    </section>
  )
}

function EventEditor({ event }: { event?: CreatorEvent }) {
  const navigate = useNavigate()
  const createEvent = useCreateEvent()
  const updateEvent = useUpdateEvent()
  const [values, setValues] = useState<EventFormValues>(() =>
    initialValues(event),
  )
  const [errors, setErrors] = useState<Record<string, string>>({})
  const [submitError, setSubmitError] = useState('')
  const [successMessage, setSuccessMessage] = useState('')
  const [isSaving, setIsSaving] = useState(false)
  const [isChangingStatus, setIsChangingStatus] = useState(false)
  const [minimumStart] = useState(() =>
    toDateTimeLocal(new Date().toISOString()),
  )

  const title = event ? 'Edit event' : 'Create event'
  const status = event?.status

  function setValue<K extends keyof EventFormValues>(
    key: K,
    value: EventFormValues[K],
  ) {
    setValues((current) => ({ ...current, [key]: value }))
    setErrors((current) => {
      if (!current[key]) return current
      const next = { ...current }
      delete next[key]
      return next
    })
  }

  const previewVenue = useMemo(() => {
    if (values.deliveryMode === 'ONLINE') return 'Online event'
    return (
      [values.venue, values.location].filter(Boolean).join(', ') ||
      'Venue to be confirmed'
    )
  }, [values.deliveryMode, values.location, values.venue])

  function validate(): EventPayload | null {
    const nextErrors: Record<string, string> = {}
    if (!values.title.trim()) nextErrors.title = 'Enter an event title.'
    if (!values.startAt) nextErrors.startAt = 'Choose a start date and time.'
    else {
      const start = new Date(values.startAt)
      if (Number.isNaN(start.getTime()) || start.getTime() <= Date.now()) {
        nextErrors.startAt = 'Start date and time must be in the future.'
      }
    }
    if (values.endAt) {
      const end = new Date(values.endAt)
      if (Number.isNaN(end.getTime())) {
        nextErrors.endAt = 'Choose a valid end date and time.'
      } else if (values.startAt) {
        const start = new Date(values.startAt)
        if (!Number.isNaN(start.getTime()) && end.getTime() <= start.getTime()) {
          nextErrors.endAt = 'The end must be after the start.'
        }
      }
    }
    if (values.deliveryMode === 'IN_PERSON' && !values.venue.trim()) {
      nextErrors.venue = 'Enter a venue for an in-person event.'
    }
    if (!values.timezone.trim()) {
      nextErrors.timezone = 'Enter a time zone.'
    }
    if (values.organizerType === 'EXTERNAL') {
      if (!values.organizerName.trim()) {
        nextErrors.organizerName = 'Enter the external organiser name.'
      }
      if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(values.organizerEmail.trim())) {
        nextErrors.organizerEmail = 'Enter the organiser contact email.'
      }
    }
    setErrors(nextErrors)
    if (Object.keys(nextErrors).length > 0) return null

    return {
      title: values.title.trim(),
      slug: values.slug.trim(),
      description: values.description.trim(),
      coverImageUrl: values.coverImageUrl.trim(),
      venue: values.venue.trim(),
      location: values.location.trim(),
      deliveryMode: values.deliveryMode,
      startAt: new Date(values.startAt).toISOString(),
      endAt: values.endAt ? new Date(values.endAt).toISOString() : null,
      stopSalesAtStart: values.stopSalesAtStart,
      timezone: values.timezone.trim() || 'UTC',
      organizerType: values.organizerType,
      organizerName: values.organizerName.trim(),
      organizerEmail: values.organizerEmail.trim(),
      organizerPhone: values.organizerPhone.trim(),
      status: event?.status ?? 'DRAFT',
    }
  }

  async function handleSubmit(submitEvent: FormEvent<HTMLFormElement>) {
    submitEvent.preventDefault()
    setSubmitError('')
    setSuccessMessage('')
    const payload = validate()
    if (!payload) return

    setIsSaving(true)
    try {
      if (event) {
        await updateEvent.mutateAsync({ id: event.id, payload })
        setSuccessMessage('Event saved.')
      } else {
        const created = await createEvent.mutateAsync({
          ...payload,
          status: 'DRAFT',
        })
        navigate(`/studio/events/${created.id}/edit`, { replace: true })
      }
    } catch (error) {
      if (error instanceof ApiError) {
        setSubmitError(error.message)
        if (Object.keys(error.fieldErrors).length > 0) {
          const mappedErrors: Record<string, string> = {}
          for (const [key, value] of Object.entries(
            error.fieldErrors,
          )) {
            const camelKey = key.replace(/_([a-z])/g, (_, letter) =>
              letter.toUpperCase(),
            )
            mappedErrors[camelKey] = value
          }
          setErrors((current) => ({ ...current, ...mappedErrors }))
        }
      } else {
        setSubmitError('The event could not be saved.')
      }
    } finally {
      setIsSaving(false)
    }
  }

  async function changeStatus(nextStatus: EventStatus) {
    if (!event) return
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
    setSubmitError('')
    setSuccessMessage('')
    setIsChangingStatus(true)
    try {
      await updateEvent.mutateAsync({
        id: event.id,
        payload: { status: nextStatus },
      })
      if (nextStatus === 'PUBLISHED') setSuccessMessage('Event published.')
      else if (nextStatus === 'ARCHIVED') {
        setSuccessMessage('Event archived.')
      } else setSuccessMessage('Event moved to draft.')
    } catch (error) {
      setSubmitError(
        error instanceof ApiError
          ? error.message
          : 'The event status could not be updated.',
      )
    } finally {
      setIsChangingStatus(false)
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
          <h1 id="studio-page-title">{title}</h1>
          <p>
            {event
              ? 'Update the event details, manage ticket types and control publication.'
              : 'Add the details of your event. You can save it as a draft and publish it when ready.'}
          </p>
        </div>
        <Link className="studio-back-link" to="/studio/events">
          <ArrowLeft aria-hidden="true" size={15} /> Back to events
        </Link>
      </header>

      {event && (
        <div className="studio-event-form-actions">
          <span
            className={`studio-event-status is-${event.status.toLowerCase()}`}
          >
            {event.status === 'DRAFT'
              ? 'Draft'
              : event.status === 'PUBLISHED'
                ? 'Published'
                : 'Archived'}
          </span>
          {status === 'PUBLISHED' && (
            <>
              <a
                className="studio-secondary-action"
                href={`/events/${encodeURIComponent(event.slug)}`}
                rel="noreferrer"
                target="_blank"
              >
                <ExternalLink aria-hidden="true" size={15} /> Public page
              </a>
              <button
                className="studio-secondary-action"
                disabled={isChangingStatus}
                onClick={() => void changeStatus('DRAFT')}
                type="button"
              >
                <Undo2 aria-hidden="true" size={15} /> Unpublish event
              </button>
              <button
                className="studio-secondary-action"
                disabled={isChangingStatus}
                onClick={() => void changeStatus('ARCHIVED')}
                type="button"
              >
                <Archive aria-hidden="true" size={15} /> Archive event
              </button>
            </>
          )}
          {status === 'ARCHIVED' && (
            <button
              className="studio-secondary-action"
              disabled={isChangingStatus}
              onClick={() => void changeStatus('DRAFT')}
              type="button"
            >
              <RotateCcw aria-hidden="true" size={15} /> Restore draft
            </button>
          )}
        </div>
      )}

      {submitError && (
        <p className="studio-event-form-error" role="alert">
          {submitError}
        </p>
      )}
      {Object.keys(errors).length > 0 && (
        <div className="studio-form-validation-summary" role="alert">
          <p>Check these fields before saving:</p>
          <ul>
            {Object.keys(errors).map((field) => (
              <li key={field}>
                {field
                  .replace(/([A-Z])/g, ' $1')
                  .replace(/^./, (letter) => letter.toUpperCase())}
              </li>
            ))}
          </ul>
        </div>
      )}
      {successMessage && (
        <p className="studio-event-success" role="status">
          {successMessage}
        </p>
      )}

      <form className="studio-event-form" noValidate onSubmit={handleSubmit}>
        <section className="studio-event-form-panel">
          <h2>Event details</h2>
          <div className="studio-event-form-grid">
            <label className="studio-event-field is-wide">
              <span>Title</span>
              <input
                aria-invalid={Boolean(errors.title)}
                onChange={(event) => setValue('title', event.target.value)}
                required
                type="text"
                value={values.title}
              />
              {errors.title && (
                <span className="studio-event-field-error">{errors.title}</span>
              )}
            </label>
            <label className="studio-event-field">
              <span>Slug</span>
              <input
                onChange={(event) => setValue('slug', event.target.value)}
                placeholder="Generated from the title if left blank"
                type="text"
                value={values.slug}
              />
            </label>
            <label className="studio-event-field">
              <span>Time zone</span>
              <input
                aria-invalid={Boolean(errors.timezone)}
                list="event-timezone-options"
                onChange={(event) => setValue('timezone', event.target.value)}
                required
                type="text"
                value={values.timezone}
              />
              <datalist id="event-timezone-options">
                {timezoneOptions.map((zone) => (
                  <option key={zone} value={zone} />
                ))}
              </datalist>
              {errors.timezone && (
                <span className="studio-event-field-error">
                  {errors.timezone}
                </span>
              )}
            </label>
            <label className="studio-event-field is-wide">
              <span>Description</span>
              <textarea
                onChange={(event) =>
                  setValue('description', event.target.value)
                }
                rows={5}
                value={values.description}
              />
            </label>
            <label className="studio-event-field">
              <span>Cover image URL</span>
              <input
                onChange={(event) =>
                  setValue('coverImageUrl', event.target.value)
                }
                placeholder="https://… or /images/editorial/photos/…"
                type="text"
                value={values.coverImageUrl}
              />
            </label>
            <label className="studio-event-field">
              <span>Choose an image from the editorial library</span>
              <select
                onChange={(event) => {
                  if (event.target.value) {
                    setValue('coverImageUrl', event.target.value)
                  }
                }}
                value={
                  coverImageOptions.some(
                    (option) => option.value === values.coverImageUrl,
                  )
                    ? values.coverImageUrl
                    : ''
                }
              >
                <option value="">Choose an image</option>
                {coverImageOptions.map((option) => (
                  <option key={option.value} value={option.value}>
                    {option.label}
                  </option>
                ))}
              </select>
            </label>
            <label className="studio-event-field">
              <span>Organiser type</span>
              <select
                onChange={(event) =>
                  setValue(
                    'organizerType',
                    event.target.value as EventOrganizerType,
                  )
                }
                value={values.organizerType}
              >
                <option value="CREATOR">Publication / creator-owned</option>
                <option value="EXTERNAL">External organiser</option>
              </select>
            </label>
            {values.organizerType === 'EXTERNAL' && (
              <>
                <label className="studio-event-field">
                  <span>Organiser name</span>
                  <input
                    aria-invalid={Boolean(errors.organizerName)}
                    onChange={(event) =>
                      setValue('organizerName', event.target.value)
                    }
                    required
                    type="text"
                    value={values.organizerName}
                  />
                  {errors.organizerName && (
                    <span className="studio-event-field-error">
                      {errors.organizerName}
                    </span>
                  )}
                </label>
                <label className="studio-event-field">
                  <span>Organiser email</span>
                  <input
                    aria-invalid={Boolean(errors.organizerEmail)}
                    onChange={(event) =>
                      setValue('organizerEmail', event.target.value)
                    }
                    required
                    type="email"
                    value={values.organizerEmail}
                  />
                  {errors.organizerEmail && (
                    <span className="studio-event-field-error">
                      {errors.organizerEmail}
                    </span>
                  )}
                </label>
                <label className="studio-event-field">
                  <span>Organiser phone</span>
                  <input
                    onChange={(event) =>
                      setValue('organizerPhone', event.target.value)
                    }
                    type="text"
                    value={values.organizerPhone}
                  />
                </label>
              </>
            )}
            <label className="studio-event-field">
              <span>Event format</span>
              <select
                onChange={(event) =>
                  setValue(
                    'deliveryMode',
                    event.target.value as EventDeliveryMode,
                  )
                }
                value={values.deliveryMode}
              >
                <option value="IN_PERSON">In person</option>
                <option value="ONLINE">Online</option>
              </select>
            </label>
            <label className="studio-event-field">
              <span>Venue</span>
              <input
                aria-invalid={Boolean(errors.venue)}
                onChange={(event) => setValue('venue', event.target.value)}
                required={values.deliveryMode === 'IN_PERSON'}
                type="text"
                value={values.venue}
              />
              {errors.venue && (
                <span className="studio-event-field-error">{errors.venue}</span>
              )}
            </label>
            <label className="studio-event-field">
              <span>Location</span>
              <input
                onChange={(event) => setValue('location', event.target.value)}
                placeholder="City or address"
                type="text"
                value={values.location}
              />
            </label>
            <label className="studio-event-field">
              <span>Start date and time</span>
              <input
                aria-invalid={Boolean(errors.startAt)}
                min={minimumStart}
                onChange={(event) => {
                  const next = event.target.value
                  setValue('startAt', next)
                  if (values.endAt && next) {
                    if (
                      new Date(values.endAt).getTime() <=
                      new Date(next).getTime()
                    ) {
                      setValue('endAt', '')
                    }
                  }
                }}
                required
                type="datetime-local"
                value={values.startAt}
              />
              {errors.startAt && (
                <span className="studio-event-field-error">
                  {errors.startAt}
                </span>
              )}
            </label>
            <label className="studio-event-field">
              <span>End date and time (optional)</span>
              <input
                aria-invalid={Boolean(errors.endAt)}
                onChange={(event) => setValue('endAt', event.target.value)}
                type="datetime-local"
                value={values.endAt}
              />
              <span className="studio-event-form-note">
                Leave blank to end at 11:59 PM on the start day (Nairobi).
              </span>
              {errors.endAt && (
                <span className="studio-event-field-error">
                  {errors.endAt}
                </span>
              )}
            </label>
            <label className="studio-ticket-checkbox is-wide">
              <input
                checked={values.stopSalesAtStart}
                onChange={(event) =>
                  setValue('stopSalesAtStart', event.target.checked)
                }
                type="checkbox"
              />
              Stop ticket sales when the event starts
            </label>
          </div>
          <div className="studio-form-actionbar studio-event-form-actionbar">
            {event && status === 'DRAFT' && (
              <button
                className="studio-primary-action"
                disabled={isChangingStatus}
                onClick={() => void changeStatus('PUBLISHED')}
                type="button"
              >
                <Send aria-hidden="true" size={15} /> Publish event
              </button>
            )}
            <button
              className="studio-primary-action"
              disabled={isSaving}
              type="submit"
            >
              {isSaving ? (
                <LoaderCircle aria-hidden="true" size={15} />
              ) : (
                <Save aria-hidden="true" size={15} />
              )}
              {event ? 'Save changes' : 'Save draft'}
            </button>
            <Link className="studio-secondary-action" to="/studio/events">
              Cancel
            </Link>
          </div>
        </section>
      </form>

      {event ? (
        <TicketTypeManager
          eventEndAt={event.effectiveEndAt ?? event.endAt}
          eventId={event.id}
        />
      ) : (
        <section className="studio-ticket-section">
          <h2>Ticket types</h2>
          <p className="studio-event-form-note">
            Save the event as a draft first to add ticket types.
          </p>
        </section>
      )}

      <section
        aria-labelledby="studio-event-preview-title"
        className="studio-event-preview"
      >
        <h2 id="studio-event-preview-title">Event preview</h2>
        <div className="studio-event-preview-card">
          {values.coverImageUrl ? (
            <img
              alt=""
              className="studio-event-preview-cover"
              src={values.coverImageUrl}
            />
          ) : (
            <div className="studio-event-preview-cover studio-event-preview-placeholder">
              <CalendarDays aria-hidden="true" size={26} />
            </div>
          )}
          <div>
            <span className="studio-eyebrow">
              {values.deliveryMode === 'ONLINE' ? 'Online event' : 'In person'}
            </span>
            <h3>{values.title.trim() || 'Untitled event'}</h3>
            <p>
              {values.description.trim() ||
                'Add a description to preview how readers will learn about this event.'}
            </p>
            <div className="studio-event-preview-details">
              <span>
                <CalendarDays aria-hidden="true" size={14} />{' '}
                {formatDate(fromDateTimeLocal(values.startAt) ?? '')}
                {values.endAt
                  ? ` – ${formatDate(fromDateTimeLocal(values.endAt) ?? '')}`
                  : ' – 11:59 PM on the start day'}
              </span>
              <span>
                <MapPin aria-hidden="true" size={14} /> {previewVenue}
              </span>
              <span>
                <Ticket aria-hidden="true" size={14} /> Times shown in East
                Africa Time (Nairobi)
              </span>
            </div>
            {event?.status === 'PUBLISHED' && (
              <a
                className="studio-secondary-action"
                href={`/events/${encodeURIComponent(event.slug)}`}
                rel="noreferrer"
                target="_blank"
              >
                <ExternalLink aria-hidden="true" size={15} /> Open public page
              </a>
            )}
          </div>
        </div>
      </section>
    </section>
  )
}

export default StudioEventFormPage
