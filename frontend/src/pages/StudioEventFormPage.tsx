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
import { useEffect, useMemo, useState } from 'react'
import type { FormEvent } from 'react'
import { Link, useLocation, useNavigate, useParams } from 'react-router-dom'
import { ApiError } from '../features/auth/apiClient'
import { StudioSuccessNotice } from '../components/ui/StudioSuccessNotice'
import DateTimePicker from '../components/ui/DateTimePicker'
import {
  formatDurationMinutes,
  formatNairobiRange,
  nairobiDateKey,
  nairobiParts,
} from '../lib/nairobiTime'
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

const NAIROBI = 'Africa/Nairobi'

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
  multiDay: boolean
  durationPreset: string
  salesOpenMode: 'now' | 'custom'
  salesStartAt: string
  salesClosePreset: string
  salesCloseAt: string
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

const durationOptions = [
  { value: '60', label: '1 hour' },
  { value: '120', label: '2 hours' },
  { value: '180', label: '3 hours' },
  { value: '240', label: 'Half day (4 hours)' },
  { value: 'allday', label: 'All day (until 23:59)' },
  { value: 'custom', label: 'Custom' },
]

const salesCloseOptions = [
  { value: 'event_end', label: 'When the event ends' },
  { value: 'event_start', label: 'When the event starts' },
  { value: '1h', label: '1 hour before it starts' },
  { value: '2h', label: '2 hours before it starts' },
  { value: '1d', label: '1 day before it starts' },
  { value: 'custom', label: 'Choose date and time' },
]

function toNairobiInput(value: string | null | undefined) {
  if (!value) return ''
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return ''
  try {
    const parts = new Intl.DateTimeFormat('en-GB', {
      timeZone: NAIROBI,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      hourCycle: 'h23',
    }).formatToParts(date)
    const get = (type: string) => parts.find((part) => part.type === type)?.value ?? '00'
    return `${get('year')}-${get('month')}-${get('day')}T${get('hour')}:${get('minute')}`
  } catch {
    return date.toISOString().slice(0, 16)
  }
}

function nairobiInputToDate(value: string): Date | null {
  if (!value) return null
  const date = new Date(`${value}:00+03:00`)
  return Number.isNaN(date.getTime()) ? null : date
}

function fromNairobiInput(value: string): string | null {
  const date = nairobiInputToDate(value)
  return date ? date.toISOString() : null
}

function addMinutesNairobi(value: string, minutes: number) {
  const date = nairobiInputToDate(value)
  if (!date) return ''
  return toNairobiInput(new Date(date.getTime() + minutes * 60_000).toISOString())
}

function allDayEndNairobi(value: string) {
  if (!value) return ''
  return `${value.slice(0, 10)}T23:59`
}

function durationToEnd(startAt: string, preset: string) {
  if (!startAt) return ''
  if (preset === 'allday') return allDayEndNairobi(startAt)
  const minutes = Number(preset)
  if (Number.isFinite(minutes) && minutes > 0) return addMinutesNairobi(startAt, minutes)
  return ''
}

function formatDate(value: string | null | undefined, options?: Intl.DateTimeFormatOptions) {
  if (!value) return 'Not set'
  const date = value.includes('T') && !value.endsWith('Z') && !/[+-]\d\d:\d\d$/.test(value)
    ? nairobiInputToDate(value)
    : new Date(value)
  if (!date || Number.isNaN(date.getTime())) return 'Not set'
  try {
    return new Intl.DateTimeFormat('en-GB', {
      weekday: 'short',
      day: 'numeric',
      month: 'short',
      hour: '2-digit',
      minute: '2-digit',
      hour12: false,
      timeZone: NAIROBI,
      ...options,
    }).format(date)
  } catch {
    return date.toLocaleString('en-GB')
  }
}

function formatPrice(price: string, currency: string) {
  const amount = Number(price)
  if (!Number.isFinite(amount)) return `${currency} ${price}`
  if (currency.toUpperCase() === 'KES') {
    return `KES ${Math.round(amount).toLocaleString('en-US')}`
  }
  return `${currency} ${amount}`
}

function inferDurationPreset(event?: CreatorEvent) {
  if (!event?.startAt || !event?.endAt) return 'allday'
  const start = new Date(event.startAt).getTime()
  const end = new Date(event.endAt).getTime()
  if (Number.isNaN(start) || Number.isNaN(end)) return 'custom'
  const minutes = Math.round((end - start) / 60_000)
  if ([60, 120, 180, 240].includes(minutes)) return String(minutes)
  const startLocal = toNairobiInput(event.startAt)
  const endLocal = toNairobiInput(event.endAt)
  if (endLocal.endsWith('T23:59') && startLocal.slice(0, 10) === endLocal.slice(0, 10)) {
    return 'allday'
  }
  return 'custom'
}

function inferSalesClosePreset(event?: CreatorEvent) {
  if (!event) return 'event_end'
  if (event.stopSalesAtStart) return 'event_start'
  if (!event.salesEndAt) return 'event_end'
  const salesEnd = new Date(event.salesEndAt).getTime()
  const start = new Date(event.startAt).getTime()
  const end = (event.effectiveEndAt || event.endAt)
    ? new Date(event.effectiveEndAt ?? event.endAt ?? '').getTime()
    : NaN
  const matches = (target: number, offsetMs = 0) =>
    !Number.isNaN(target) && Math.abs(salesEnd - (target + offsetMs)) < 60_000
  if (matches(end)) return 'event_end'
  if (matches(start)) return 'event_start'
  if (matches(start, -3_600_000)) return '1h'
  if (matches(start, -7_200_000)) return '2h'
  if (matches(start, -86_400_000)) return '1d'
  return 'custom'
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
    startAt: toNairobiInput(event?.startAt),
    endAt: event?.endAt ? toNairobiInput(event.endAt) : '',
    multiDay: Boolean(event?.multiDay),
    durationPreset: inferDurationPreset(event),
    salesOpenMode: event?.salesStartAt ? 'custom' : 'now',
    salesStartAt: event?.salesStartAt ? toNairobiInput(event.salesStartAt) : '',
    salesClosePreset: inferSalesClosePreset(event),
    salesCloseAt: event?.salesEndAt && inferSalesClosePreset(event) === 'custom'
      ? toNairobiInput(event.salesEndAt)
      : '',
    timezone: event?.timezone ?? 'Africa/Nairobi',
    organizerType: event?.organizerType ?? 'CREATOR',
    organizerName: event?.organizerName ?? '',
    organizerEmail: event?.organizerEmail ?? '',
    organizerPhone: event?.organizerPhone ?? '',
  }
}

function resolveSalesClose(
  preset: string,
  closeAt: string,
  startInput: string,
  endInput: string,
): Date | null {
  if (preset === 'custom') return nairobiInputToDate(closeAt)
  const start = nairobiInputToDate(startInput)
  const end = nairobiInputToDate(endInput)
  if (!start || !end) return null
  if (preset === 'event_end') return end
  if (preset === 'event_start') return start
  if (preset === '1h') return new Date(start.getTime() - 3_600_000)
  if (preset === '2h') return new Date(start.getTime() - 7_200_000)
  if (preset === '1d') return new Date(start.getTime() - 86_400_000)
  return null
}

function closePresetPhrase(preset: string) {
  return (
    salesCloseOptions.find((option) => option.value === preset)?.label.toLowerCase() ??
    'at the chosen time'
  )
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

function TicketTypesSection({
  eventId,
  autoOpen,
  onCountChange,
  onRequestCreateEvent,
}: {
  eventId?: number
  autoOpen: boolean
  onCountChange: (count: number) => void
  onRequestCreateEvent: () => void
}) {
  const ticketsQuery = useEventTicketTypes(eventId)
  const createTicket = useCreateTicketType(eventId ?? 0)
  const updateTicket = useUpdateTicketType(eventId ?? 0)
  const [showForm, setShowForm] = useState(autoOpen)
  const [editingTicketId, setEditingTicketId] = useState<number | null>(null)
  const [name, setName] = useState('')
  const [description, setDescription] = useState('')
  const [price, setPrice] = useState('')
  const [currency, setCurrency] = useState('KES')
  const [quantity, setQuantity] = useState('50')
  const [isActive, setIsActive] = useState(true)
  const [errors, setErrors] = useState<Record<string, string>>({})
  const [message, setMessage] = useState('')
  const [actionError, setActionError] = useState('')
  const [pendingTicketId, setPendingTicketId] = useState<number | null>(null)

  const tickets = ticketsQuery.data ?? []
  useEffect(() => {
    onCountChange(tickets.length)
  }, [tickets.length, onCountChange])

  const isSaving = createTicket.isPending || updateTicket.isPending

  function resetForm() {
    setEditingTicketId(null)
    setName('')
    setDescription('')
    setPrice('')
    setCurrency('KES')
    setQuantity('50')
    setIsActive(true)
    setErrors({})
  }

  function startAdd() {
    if (!eventId) {
      onRequestCreateEvent()
      return
    }
    resetForm()
    setMessage('')
    setActionError('')
    setShowForm(true)
  }

  function startEdit(ticket: EventTicketType) {
    setEditingTicketId(ticket.id)
    setName(ticket.name)
    setDescription(ticket.description)
    setPrice(ticket.price)
    setCurrency(ticket.currency)
    setQuantity(String(ticket.quantityAvailable))
    setIsActive(ticket.isActive)
    setErrors({})
    setMessage('')
    setActionError('')
    setShowForm(true)
  }

  async function handleSubmit() {
    setMessage('')
    setActionError('')
    if (!eventId) return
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
    setErrors(nextErrors)
    if (Object.keys(nextErrors).length > 0) return

    const payload: TicketTypePayload = {
      name: name.trim(),
      description: description.trim(),
      price: numericPrice.toFixed(2),
      currency: normalizedCurrency,
      quantityAvailable: numericQuantity,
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
      setShowForm(false)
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

  const hasTickets = tickets.length > 0

  return (
    <section
      aria-labelledby="studio-ticket-title"
      className="studio-ticket-section"
    >
      <h2 id="studio-ticket-title">Ticket types</h2>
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
      ) : !hasTickets ? (
        <div className="studio-ticket-empty">
          <p>Add your first ticket type (free tickets are allowed)</p>
          <button
            className="studio-primary-action"
            onClick={startAdd}
            type="button"
          >
            <Plus aria-hidden="true" size={15} /> Add ticket type
          </button>
        </div>
      ) : (
        <>
          <div className="studio-ticket-list">
            {tickets.map((ticket) => (
              <article className="studio-ticket-row" key={ticket.id}>
                <div>
                  <h3>{ticket.name}</h3>
                  <div className="studio-ticket-meta">
                    <span>{formatPrice(ticket.price, ticket.currency)}</span>
                    <span>{ticket.quantityAvailable} available</span>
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
          {!showForm && (
            <button
              className="studio-secondary-action"
              onClick={startAdd}
              type="button"
            >
              <Plus aria-hidden="true" size={15} /> Add ticket type
            </button>
          )}
        </>
      )}

      {showForm && (
        <div className="studio-ticket-form">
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
                inputMode="numeric"
                onChange={(event) => setPrice(event.target.value)}
                placeholder="0"
                required
                type="text"
                value={price}
              />
              <span className="studio-event-form-note">
                Enter 0 for a free ticket. Whole shillings only.
              </span>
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
              onClick={() => void handleSubmit()}
              type="button"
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
            <button
              className="studio-secondary-action"
              onClick={() => {
                resetForm()
                setShowForm(false)
              }}
              type="button"
            >
              Cancel
            </button>
          </div>
        </div>
      )}
    </section>
  )
}

function EventEditor({ event }: { event?: CreatorEvent }) {
  const navigate = useNavigate()
  const location = useLocation()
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
  const [ticketCount, setTicketCount] = useState(
    event?.ticketTypes?.length ?? 0,
  )
  const autoOpenTickets = Boolean(
    (location.state as { openTicketForm?: boolean } | null)?.openTicketForm,
  )

  const title = event ? 'Edit event' : 'Create event'
  const status = event?.status
  const startDate = nairobiInputToDate(values.startAt)
  const endDate = nairobiInputToDate(values.endAt)
  const startIsValid = Boolean(
    startDate &&
      startDate.getTime() > Date.now() &&
      endDate &&
      endDate.getTime() > startDate.getTime(),
  )
  const minEndDate = startDate
    ? new Date(startDate.getTime() + 15 * 60_000)
    : null
  const durationMinutes =
    startDate && endDate ? (endDate.getTime() - startDate.getTime()) / 60_000 : 0
  const liveSummary =
    startDate && endDate && endDate.getTime() > startDate.getTime()
      ? (() => {
          const ep = nairobiParts(endDate)
          const startText = formatNairobiRange(startDate, startDate).split(' to ')[0]
          const endText =
            nairobiDateKey(startDate) === nairobiDateKey(endDate)
              ? `${String(ep.hour).padStart(2, '0')}:${String(ep.minute).padStart(2, '0')}`
              : formatNairobiRange(endDate, endDate).split(' to ')[0]
          return `Starts ${startText} · Ends ${endText} (${formatDurationMinutes(durationMinutes)})`
        })()
      : ''
  const softWarnings: string[] = []
  if (startDate && endDate && endDate.getTime() > startDate.getTime()) {
    const sp = nairobiParts(startDate)
    if (sp.hour < 5) {
      softWarnings.push('This event starts between midnight and 5:00 Nairobi time.')
    }
    if (nairobiDateKey(startDate) !== nairobiDateKey(endDate)) {
      softWarnings.push('This event ends after midnight on a different day.')
    }
    if (durationMinutes > 12 * 60) {
      softWarnings.push('This event lasts more than 12 hours.')
    }
    if (startDate.getTime() - Date.now() > 365 * 24 * 60 * 60_000) {
      softWarnings.push('This event starts more than 12 months away.')
    }
  }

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

  function handleStartChange(nextStart: string) {
    setValues((current) => {
      if (current.durationPreset === 'custom') {
        const oldStart = nairobiInputToDate(current.startAt)
        const oldEnd = nairobiInputToDate(current.endAt)
        const newStart = nairobiInputToDate(nextStart)
        if (oldStart && oldEnd && newStart) {
          const shiftedEnd = new Date(
            newStart.getTime() + (oldEnd.getTime() - oldStart.getTime()),
          )
          return { ...current, startAt: nextStart, endAt: toNairobiInput(shiftedEnd.toISOString()) }
        }
        return { ...current, startAt: nextStart }
      }
      return {
        ...current,
        startAt: nextStart,
        endAt: durationToEnd(nextStart, current.durationPreset),
      }
    })
    setErrors((current) => {
      if (!current.startAt) return current
      const next = { ...current }
      delete next.startAt
      return next
    })
  }

  function handleDurationChange(nextPreset: string) {
    setValues((current) => ({
      ...current,
      durationPreset: nextPreset,
      endAt:
        nextPreset === 'custom'
          ? current.endAt || durationToEnd(current.startAt, '60')
          : durationToEnd(current.startAt, nextPreset),
    }))
    setErrors((current) => {
      if (!current.endAt) return current
      const next = { ...current }
      delete next.endAt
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

  const salesCloseDate = resolveSalesClose(
    values.salesClosePreset,
    values.salesCloseAt,
    values.startAt,
    values.endAt,
  )
  const salesOpenDate =
    values.salesOpenMode === 'custom' ? nairobiInputToDate(values.salesStartAt) : new Date()

  const salesSummary = useMemo(() => {
    if (!startIsValid || !salesCloseDate) return ''
    const openText =
      values.salesOpenMode === 'custom' && salesOpenDate
        ? formatDate(salesOpenDate.toISOString(), { weekday: undefined })
        : 'now'
    const closeText = formatDate(salesCloseDate.toISOString(), {
      weekday: 'short',
      day: 'numeric',
      month: 'short',
      hour: '2-digit',
      minute: '2-digit',
    })
    return `Tickets on sale from ${openText} until ${closeText} (${closePresetPhrase(values.salesClosePreset)})`
  }, [startIsValid, salesCloseDate, salesOpenDate, values.salesOpenMode, values.salesClosePreset])

  function validate(): EventPayload | null {
    const nextErrors: Record<string, string> = {}
    if (!values.title.trim()) nextErrors.title = 'Enter an event title.'
    const start = nairobiInputToDate(values.startAt)
    const end = nairobiInputToDate(values.endAt)
    if (!values.startAt || !start) nextErrors.startAt = 'Choose a start date and time.'
    else if (start.getTime() <= Date.now()) {
      nextErrors.startAt = 'Start date and time must be in the future.'
    }
    if (!values.endAt || !end) {
      nextErrors.endAt = 'Choose an end date and time.'
    } else if (start) {
      if (end.getTime() <= start.getTime()) {
        nextErrors.endAt = 'The end must be after the start.'
      } else if (end.getTime() - start.getTime() < 15 * 60_000) {
        nextErrors.endAt = 'The event must last at least 15 minutes.'
      } else if (end.getTime() - start.getTime() > 14 * 24 * 60 * 60_000) {
        nextErrors.endAt = 'An event cannot be longer than 14 days.'
      } else if (!values.multiDay && end.getTime() - start.getTime() > 24 * 60 * 60_000) {
        nextErrors.endAt =
          'An event can last at most 24 hours. Turn on Multi-day for longer events.'
      }
    }
    if (start && end && start.getTime() > Date.now() && end.getTime() > start.getTime()) {
      const openAt =
        values.salesOpenMode === 'custom'
          ? nairobiInputToDate(values.salesStartAt)
          : new Date()
      const closeAt = resolveSalesClose(
        values.salesClosePreset,
        values.salesCloseAt,
        values.startAt,
        values.endAt,
      )
      if (values.salesOpenMode === 'custom') {
        if (!openAt) nextErrors.salesStartAt = 'Choose when ticket sales open.'
        else if (openAt.getTime() <= Date.now()) {
          nextErrors.salesStartAt = 'Ticket sales must open in the future.'
        }
      }
      if (!closeAt) nextErrors.salesCloseAt = 'Choose when ticket sales close.'
      else {
        if (openAt && closeAt.getTime() <= openAt.getTime()) {
          nextErrors.salesCloseAt = 'Ticket sales must close after they open.'
        } else if (closeAt.getTime() > end.getTime()) {
          nextErrors.salesCloseAt = 'Ticket sales must close no later than the event ends.'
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

    const startIso = fromNairobiInput(values.startAt) as string
    const endIso = fromNairobiInput(values.endAt) as string
    const closeIso = closePresetIso(values.salesClosePreset, values.salesCloseAt, startIso, endIso)
    return {
      title: values.title.trim(),
      slug: values.slug.trim(),
      description: values.description.trim(),
      coverImageUrl: values.coverImageUrl.trim(),
      venue: values.venue.trim(),
      location: values.location.trim(),
      deliveryMode: values.deliveryMode,
      startAt: startIso,
      endAt: endIso,
      multiDay: values.multiDay,
      salesStartAt: values.salesOpenMode === 'custom' ? fromNairobiInput(values.salesStartAt) : null,
      salesEndAt: closeIso,
      stopSalesAtStart: values.salesClosePreset === 'event_start',
      timezone: values.timezone.trim() || 'UTC',
      organizerType: values.organizerType,
      organizerName: values.organizerName.trim(),
      organizerEmail: values.organizerEmail.trim(),
      organizerPhone: values.organizerPhone.trim(),
      status: event?.status ?? 'DRAFT',
    }
  }

  function closePresetIso(
    preset: string,
    closeAt: string,
    startIso: string,
    endIso: string,
  ) {
    if (preset === 'custom') return fromNairobiInput(closeAt)
    const start = new Date(startIso).getTime()
    if (preset === 'event_end') return endIso
    if (preset === 'event_start') return startIso
    if (preset === '1h') return new Date(start - 3_600_000).toISOString()
    if (preset === '2h') return new Date(start - 7_200_000).toISOString()
    if (preset === '1d') return new Date(start - 86_400_000).toISOString()
    return endIso
  }

  async function saveEvent() {
    setSubmitError('')
    setSuccessMessage('')
    const payload = validate()
    if (!payload) return null
    setIsSaving(true)
    try {
      if (event) {
        await updateEvent.mutateAsync({ id: event.id, payload })
        setSuccessMessage('Event saved.')
        return event
      }
      const created = await createEvent.mutateAsync({
        ...payload,
        status: 'DRAFT',
      })
      return created
    } catch (error) {
      if (error instanceof ApiError) {
        setSubmitError(error.message)
        if (Object.keys(error.fieldErrors).length > 0) {
          const mappedErrors: Record<string, string> = {}
          for (const [key, value] of Object.entries(error.fieldErrors)) {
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
      return null
    } finally {
      setIsSaving(false)
    }
  }

  async function handleSubmit(submitEvent: FormEvent<HTMLFormElement>) {
    submitEvent.preventDefault()
    const saved = await saveEvent()
    if (saved && !event) {
      navigate(`/studio/events/${saved.id}/edit`, { replace: true })
    }
  }

  async function requestCreateEventForTicket() {
    if (event) return
    const saved = await saveEvent()
    if (saved) {
      navigate(`/studio/events/${saved.id}/edit`, {
        replace: true,
        state: { openTicketForm: true },
      })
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

  async function publishDraft() {
    if (!event) return
    setSubmitError('')
    setSuccessMessage('')
    if (ticketCount === 0) return
    setIsChangingStatus(true)
    try {
      await updateEvent.mutateAsync({
        id: event.id,
        payload: { status: 'PUBLISHED' },
      })
      setSuccessMessage('Event published.')
    } catch (error) {
      setSubmitError(
        error instanceof ApiError
          ? error.message
          : 'The event could not be published.',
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
        <div className="studio-event-form-actions studio-event-top-actions">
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
      <StudioSuccessNotice
        notice={
          successMessage
            ? {
                message: successMessage,
                actions:
                  successMessage === 'Event published.'
                    ? [
                        {
                          label: 'View event',
                          to: event ? `/events/${encodeURIComponent(event.slug)}` : '/events',
                        },
                        { label: 'Add another', to: '/studio/events/new' },
                      ]
                    : undefined,
              }
            : null
        }
        onDismiss={() => setSuccessMessage('')}
      />

      <form className="studio-event-form" noValidate onSubmit={handleSubmit}>
        <section className="studio-event-form-panel">
          <h2>Details</h2>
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
          </div>
        </section>

        <section className="studio-event-form-panel">
          <h2>Date and time</h2>
          <p className="studio-event-form-note">
            Times are shown and entered in East Africa Time (Nairobi).
          </p>
          <div className="studio-event-form-grid">
            <DateTimePicker
              disablePast
              error={errors.startAt}
              id="event-start-at"
              label="Start date and time"
              nextFocusId="event-duration-select"
              onChange={(date) =>
                handleStartChange(date ? toNairobiInput(date.toISOString()) : '')
              }
              value={startDate}
            />
            <label className="studio-event-field">
              <span>Duration</span>
              <select
                id="event-duration-select"
                onChange={(event) =>
                  handleDurationChange(event.target.value)
                }
                value={values.durationPreset}
              >
                {durationOptions.map((option) => (
                  <option key={option.value} value={option.value}>
                    {option.label}
                  </option>
                ))}
              </select>
            </label>
            {values.durationPreset === 'custom' ? (
              <div className="studio-event-custom-end">
                <DateTimePicker
                  disablePast
                  error={errors.endAt}
                  hint="End must be after the start. Up to 24 hours, or 14 days for multi-day events."
                  id="event-end-at"
                  label="End date and time"
                  minDate={minEndDate}
                  onChange={(date) =>
                    setValue('endAt', date ? toNairobiInput(date.toISOString()) : '')
                  }
                  value={endDate}
                />
              </div>
            ) : (
              <div className="studio-event-field">
                <span>Ends</span>
                <strong className="studio-event-derived-value">
                  {endDate
                    ? formatNairobiRange(endDate, endDate).split(' to ')[0]
                    : 'Choose a start date and time'}
                </strong>
                {errors.endAt && (
                  <span className="studio-event-field-error">
                    {errors.endAt}
                  </span>
                )}
              </div>
            )}
            <label className="studio-event-multiday">
              <input
                checked={values.multiDay}
                onChange={(event) => {
                  const checked = event.target.checked
                  setValues((current) => ({
                    ...current,
                    multiDay: checked,
                    endAt:
                      !checked &&
                      current.startAt &&
                      current.endAt &&
                      nairobiInputToDate(current.endAt)!.getTime() -
                        nairobiInputToDate(current.startAt)!.getTime() >
                        24 * 60 * 60_000
                        ? durationToEnd(current.startAt, '120')
                        : current.endAt,
                  }))
                }}
                type="checkbox"
              />
              <span>
                <strong>Multi-day event</strong>
                <small>Allow events longer than 24 hours, up to 14 days.</small>
              </span>
            </label>
          </div>
          {errors.endAt && values.durationPreset !== 'custom' && (
            <span className="studio-event-field-error">{errors.endAt}</span>
          )}
          {liveSummary && (
            <p className="studio-event-live-summary">{liveSummary}</p>
          )}
          {softWarnings.map((warning) => (
            <p className="studio-event-warning" key={warning}>
              {warning}
            </p>
          ))}
        </section>

        <section className="studio-event-form-panel">
          <h2>Ticket sales</h2>
          {!startIsValid && (
            <p className="studio-event-form-note">
              Set the event start first
            </p>
          )}
          <fieldset
            className="studio-event-sales-window"
            disabled={!startIsValid}
          >
            <div className="studio-event-form-grid">
              <label className="studio-event-field">
                <span>Sales open</span>
                <select
                  onChange={(event) =>
                    setValue(
                      'salesOpenMode',
                      event.target.value as 'now' | 'custom',
                    )
                  }
                  value={values.salesOpenMode}
                >
                  <option value="now">Open now</option>
                  <option value="custom">Choose date and time</option>
                </select>
              </label>
              {values.salesOpenMode === 'custom' && (
                <DateTimePicker
                  disablePast
                  error={errors.salesStartAt}
                  id="event-sales-open-at"
                  label="Sales open date and time"
                  onChange={(date) =>
                    setValue('salesStartAt', date ? toNairobiInput(date.toISOString()) : '')
                  }
                  value={nairobiInputToDate(values.salesStartAt)}
                />
              )}
              <label className="studio-event-field">
                <span>Sales close</span>
                <select
                  onChange={(event) =>
                    setValue('salesClosePreset', event.target.value)
                  }
                  value={values.salesClosePreset}
                >
                  {salesCloseOptions.map((option) => (
                    <option key={option.value} value={option.value}>
                      {option.label}
                    </option>
                  ))}
                </select>
              </label>
              {values.salesClosePreset === 'custom' && (
                <DateTimePicker
                  disablePast
                  error={errors.salesCloseAt}
                  id="event-sales-close-at"
                  label="Sales close date and time"
                  minDate={
                    values.salesOpenMode === 'custom' && nairobiInputToDate(values.salesStartAt)
                      ? nairobiInputToDate(values.salesStartAt)
                      : new Date()
                  }
                  onChange={(date) =>
                    setValue('salesCloseAt', date ? toNairobiInput(date.toISOString()) : '')
                  }
                  value={nairobiInputToDate(values.salesCloseAt)}
                />
              )}
            </div>
            {salesSummary && (
              <p className="studio-event-form-note studio-event-sales-summary">
                {salesSummary}
              </p>
            )}
            {errors.salesCloseAt && values.salesClosePreset !== 'custom' && (
              <span className="studio-event-field-error">
                {errors.salesCloseAt}
              </span>
            )}
          </fieldset>
        </section>

        <TicketTypesSection
          autoOpen={autoOpenTickets}
          eventId={event?.id}
          onCountChange={setTicketCount}
          onRequestCreateEvent={() => void requestCreateEventForTicket()}
        />

        <div className="studio-form-actionbar studio-event-form-actionbar studio-event-publish-bar">
          {event && status === 'DRAFT' && (
            <button
              className="studio-primary-action"
              disabled={isChangingStatus || ticketCount === 0}
              onClick={() => void publishDraft()}
              type="button"
            >
              <Send aria-hidden="true" size={15} /> Publish event
            </button>
          )}
          {event && status === 'DRAFT' && ticketCount === 0 && (
            <span className="studio-event-publish-hint">
              Add at least one ticket type.
            </span>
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
      </form>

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
                {formatDate(values.startAt)}
                {values.endAt ? ` – ${formatDate(values.endAt)}` : ''}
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
