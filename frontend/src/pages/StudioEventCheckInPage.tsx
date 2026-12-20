import { ArrowLeft, Download, Search } from 'lucide-react'
import { useCallback, useEffect, useState } from 'react'
import type { FormEvent } from 'react'
import { Link, useParams } from 'react-router-dom'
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
    <section aria-labelledby="studio-checkin-title" className="studio-section-page">
      <Link className="studio-secondary-action" to="/studio/events">
        <ArrowLeft aria-hidden="true" size={15} /> Back to events
      </Link>
      <header className="studio-page-heading">
        <span className="studio-eyebrow">Event check-in</span>
        <h1 id="studio-checkin-title">{eventTitle || 'Check-in'}</h1>
        <p>Type or paste a ticket code to check in an attendee. Codes can be scanned with a keyboard scanner too.</p>
      </header>

      <form className="studio-reward-form" onSubmit={(event) => void handleCheckIn(event)}>
        <label>
          Ticket code
          <input
            autoComplete="off"
            onChange={(event) => setCode(event.target.value)}
            placeholder="Paste or type the ticket code"
            value={code}
          />
        </label>
        <button className="button button-primary" disabled={checking} type="submit">
          {checking ? 'Checking in…' : 'Check in ticket'}
        </button>
      </form>
      {result && (
        <p role={result.ok ? 'status' : 'alert'} className={result.ok ? 'community-owner-success' : 'community-owner-error'}>
          {result.text}
        </p>
      )}

      <div className="finance-tx-filters" style={{ marginTop: 24 }}>
        <form
          className="finance-tx-filters"
          onSubmit={(event) => {
            event.preventDefault()
            setAppliedSearch(search.trim())
          }}
        >
          <label>
            Search attendees
            <input onChange={(event) => setSearch(event.target.value)} value={search} />
          </label>
          <button className="button button-outline" type="submit">
            <Search aria-hidden="true" size={14} /> Search
          </button>
        </form>
        <a
          className="button button-outline"
          href={`/api/v1/studio/events/${id}/attendees/?format=csv&search=${encodeURIComponent(appliedSearch)}`}
        >
          <Download aria-hidden="true" size={14} /> Export CSV
        </a>
      </div>

      {loading && <p role="status">Loading attendees…</p>}
      {error && <p role="alert" className="community-owner-error">{error}</p>}
      {!loading && !error && attendees.length === 0 && (
        <p className="community-owner-note">No attendees match yet.</p>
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
    </section>
  )
}

export default StudioEventCheckInPage
