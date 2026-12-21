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
import { usePageMeta } from '../hooks/usePageMeta'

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
      const data = await getJson<{ event: string; attendees: Attendee[] }>(
        `/studio/events/${id}/attendees/?search=${encodeURIComponent(appliedSearch)}`,
      )
      setEventTitle(data.event)
      setAttendees(data.attendees)
    } catch (caught) {
      setError(caught instanceof ApiError ? caught.message : 'Attendees could not be loaded.')
    } finally {
      setLoading(false)
    }
  }, [id, appliedSearch])

  useEffect(() => {
    void load()
  }, [load])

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
