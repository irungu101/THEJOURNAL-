import { ArrowLeft, Download, Search } from 'lucide-react'
import { useCallback, useEffect, useState } from 'react'
import type { FormEvent } from 'react'
import { Link, useParams } from 'react-router-dom'
import {
  Button,
  FormField,
  FormSection,
  Input,
} from '../components/ui/StudioForm'
import { ApiError, getJson, postJson } from '../features/auth/apiClient'
import { organiseApi } from '../features/studio/organiseApi'
import type { EventDashboard } from '../features/studio/organiseApi'
import { usePageMeta } from '../hooks/usePageMeta'
import { formatKes } from '../lib/money'
import './StudioNewsletter.css'

interface Attendee {
  id: number
  code: string
  holder_name: string
  ticket_type: string
  checked_in_at: string | null
}

function formatWhen(value: string | null) {
  if (!value) return ''
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return ''
  return new Intl.DateTimeFormat('en-KE', {
    dateStyle: 'medium',
    timeStyle: 'short',
    timeZone: 'Africa/Nairobi',
  }).format(date)
}

function StudioEventCheckInPage() {
  usePageMeta('Check-in — Studio', 'Check in attendees by ticket code.')
  const { eventId } = useParams()
  const id = Number(eventId)
  const [code, setCode] = useState('')
  const [result, setResult] = useState<{ ok: boolean; text: string } | null>(null)
  const [checking, setChecking] = useState(false)
  const [search, setSearch] = useState('')
  const [appliedSearch, setAppliedSearch] = useState('')
  const [eventTitle, setEventTitle] = useState('')
  const [attendees, setAttendees] = useState<Attendee[]>([])
  const [dashboard, setDashboard] = useState<EventDashboard | null>(null)
  const [resendingId, setResendingId] = useState<number | null>(null)
  const [resendMessage, setResendMessage] = useState('')
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')

  const load = useCallback(async () => {
    if (!Number.isFinite(id) || id < 1) {
      setError('Event not found.')
      setLoading(false)
      return
    }
    setLoading(true)
    setError('')
    try {
      const [data, dashboardData] = await Promise.all([
        getJson<{ event: string; attendees: Attendee[] }>(
          `/studio/events/${id}/attendees/?search=${encodeURIComponent(appliedSearch)}`,
        ),
        organiseApi.getEventDashboard(id).catch(() => null),
      ])
      setEventTitle(data.event)
      setAttendees(data.attendees)
      if (dashboardData) setDashboard(dashboardData)
    } catch (caught) {
      setError(caught instanceof ApiError ? caught.message : 'Attendees could not be loaded.')
    } finally {
      setLoading(false)
    }
  }, [id, appliedSearch])

  useEffect(() => {
    void load()
  }, [load])

  async function handleResend(orderId: number) {
    setResendMessage('')
    setResendingId(orderId)
    try {
      const result = await organiseApi.resendTicket(id, orderId)
      setResendMessage(result.detail || 'Ticket sent to the ticket holder.')
    } catch (caught) {
      setResendMessage(
        caught instanceof ApiError ? caught.message : 'The ticket could not be resent right now.',
      )
    } finally {
      setResendingId(null)
    }
  }

  async function handleCheckIn(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!code.trim()) {
      setResult({ ok: false, text: 'Enter a ticket code.' })
      return
    }
    setChecking(true)
    setResult(null)
    try {
      const data = await postJson<{ ticket: { code: string; holder_name: string; ticket_type: string } }>(
        `/studio/events/${id}/check-in/`,
        { code: code.trim() },
      )
      setResult({
        ok: true,
        text: `Checked in ${data.ticket.holder_name} (${data.ticket.ticket_type}).`,
      })
      setCode('')
      await load()
    } catch (caught) {
      setResult({
        ok: false,
        text: caught instanceof ApiError ? caught.message : 'Check-in could not be completed.',
      })
    } finally {
      setChecking(false)
    }
  }

  return (
    <section aria-labelledby="studio-checkin-title" className="studio-section-page studio-form-page">
      <Link className="studio-secondary-action" to="/studio/events">
        <ArrowLeft aria-hidden="true" size={15} /> Back to events
      </Link>
      <header className="studio-page-heading">
        <span className="studio-eyebrow">Event check-in</span>
        <h1 id="studio-checkin-title">{eventTitle || 'Check-in'}</h1>
        <p>Type or paste a ticket code to check in an attendee. Codes can be scanned with a keyboard scanner too.</p>
      </header>

      {dashboard && (
        <FormSection
          description="Tickets sold against capacity, money taken, and how many guests are checked in."
          title="Event dashboard"
        >
          <div className="studio-event-stats">
            <div className="studio-event-stat">
              <span>Tickets sold</span>
              <strong>
                {dashboard.tickets_sold} / {dashboard.capacity}
              </strong>
              <div
                aria-label="Tickets sold versus capacity"
                aria-valuemax={dashboard.capacity}
                aria-valuemin={0}
                aria-valuenow={dashboard.tickets_sold}
                className="studio-event-progress"
                role="progressbar"
              >
                <span
                  style={{
                    width: `${
                      dashboard.capacity > 0
                        ? Math.min(100, Math.round((dashboard.tickets_sold / dashboard.capacity) * 100))
                        : 0
                    }%`,
                  }}
                />
              </div>
            </div>
            <div className="studio-event-stat">
              <span>Revenue</span>
              <strong>{formatKes(dashboard.revenue)}</strong>
            </div>
            <div className="studio-event-stat">
              <span>Checked in</span>
              <strong>
                {dashboard.checked_in} / {dashboard.tickets_sold}
              </strong>
            </div>
          </div>
          <p>
            <Link className="studio-secondary-action" to={`/studio/scan?event=${id}`}>
              Open scanner for this event
            </Link>
          </p>
          {dashboard.orders.length > 0 && (
            <div className="studio-data-table-wrap">
              <table className="studio-data-table">
                <thead>
                  <tr>
                    <th>Ticket holder</th>
                    <th>Qty</th>
                    <th>Amount</th>
                    <th>Resend</th>
                  </tr>
                </thead>
                <tbody>
                  {dashboard.orders.map((order) => (
                    <tr key={order.id}>
                      <td>{order.holder_name}</td>
                      <td>{order.quantity}</td>
                      <td>{formatKes(order.amount)}</td>
                      <td>
                        <Button
                          loading={resendingId === order.id}
                          onClick={() => void handleResend(order.id)}
                          type="button"
                          variant="secondary"
                        >
                          Resend ticket
                        </Button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          {resendMessage && (
            <p className="studio-form-hint" role="status">
              {resendMessage}
            </p>
          )}
        </FormSection>
      )}

      <FormSection
        description="Check in one attendee at a time. The code is checked as soon as you submit."
        title="Check in a ticket"
      >
        <form noValidate onSubmit={(event) => void handleCheckIn(event)}>
          <FormField label="Ticket code" wide>
            <Input
              autoComplete="off"
              onChange={(event) => setCode(event.target.value)}
              placeholder="Paste or type the ticket code"
              value={code}
            />
          </FormField>
          <Button loading={checking} type="submit">
            {checking ? 'Checking in…' : 'Check in ticket'}
          </Button>
        </form>
        {result && (
          <p
            className={result.ok ? 'studio-form-success' : 'studio-form-error'}
            role={result.ok ? 'status' : 'alert'}
          >
            {result.text}
          </p>
        )}
      </FormSection>

      <FormSection title="Attendee list">
        <form
          className="studio-checkin-search"
          onSubmit={(event) => {
            event.preventDefault()
            setAppliedSearch(search.trim())
          }}
        >
          <FormField label="Search attendees">
            <Input
              onChange={(event) => setSearch(event.target.value)}
              placeholder="Name, email or code"
              type="search"
              value={search}
            />
          </FormField>
          <Button type="submit" variant="secondary">
            <Search aria-hidden="true" size={14} /> Search
          </Button>
          <a
            className="studio-form-button is-secondary"
            href={`/api/v1/studio/events/${id}/attendees/?format=csv&search=${encodeURIComponent(appliedSearch)}`}
          >
            <Download aria-hidden="true" size={14} /> Export CSV
          </a>
        </form>

        {loading && <p role="status">Loading attendees…</p>}
        {error && <p role="alert" className="studio-form-error">{error}</p>}
        {!loading && !error && attendees.length === 0 && (
          <p className="studio-form-hint">No attendees match yet.</p>
        )}
        {attendees.length > 0 && (
          <div className="studio-data-table-wrap">
            <table className="studio-data-table">
              <thead>
                <tr>
                  <th>Code</th>
                  <th>Attendee</th>
                  <th>Ticket type</th>
                  <th>Checked in</th>
                </tr>
              </thead>
              <tbody>
                {attendees.map((attendee) => (
                  <tr key={attendee.id}>
                    <td><code>{attendee.code}</code></td>
                    <td>{attendee.holder_name}</td>
                    <td>{attendee.ticket_type}</td>
                    <td>{attendee.checked_in_at ? formatWhen(attendee.checked_in_at) : 'Not yet'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </FormSection>
    </section>
  )
}

export default StudioEventCheckInPage
