import { Download, Mail, Search, Trash2 } from 'lucide-react'
import { useCallback, useEffect, useState } from 'react'
import type { FormEvent } from 'react'
import {
  Button,
  FormField,
  FormSection,
  Input,
} from '../components/ui/StudioForm'
import { StudioSuccessNotice } from '../components/ui/StudioSuccessNotice'
import { ApiError } from '../features/auth/apiClient'
import { organiseApi } from '../features/studio/organiseApi'
import type { SubscriberRow } from '../features/studio/organiseApi'
import { usePageMeta } from '../hooks/usePageMeta'
import './StudioMemberships.css'
import './StudioNewsletter.css'

function formatJoined(value: string | null) {
  if (!value) return '—'
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return '—'
  return new Intl.DateTimeFormat('en-KE', {
    dateStyle: 'medium',
    timeZone: 'Africa/Nairobi',
  }).format(date)
}

function StudioNewsletterPage() {
  usePageMeta('Newsletter — Studio', 'View and remove newsletter subscribers, or download the list as a CSV file.')
  const [rows, setRows] = useState<SubscriberRow[]>([])
  const [search, setSearch] = useState('')
  const [appliedSearch, setAppliedSearch] = useState('')
  const [status, setStatus] = useState('')
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [removingId, setRemovingId] = useState<number | null>(null)

  const load = useCallback(async () => {
    setError('')
    try {
      const data = await organiseApi.listSubscribers({
        search: appliedSearch || undefined,
        status: status || undefined,
      })
      setRows(data.results)
    } catch (caught) {
      setError(caught instanceof ApiError ? caught.message : 'Subscribers could not be loaded.')
    } finally {
      setLoading(false)
    }
  }, [appliedSearch, status])

  useEffect(() => {
    void load()
  }, [load])

  function submitSearch(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setAppliedSearch(search.trim())
  }

  async function removeSubscriber(row: SubscriberRow) {
    if (!window.confirm(`Remove ${row.email} from the newsletter list? This cannot be undone.`)) {
      return
    }
    setError('')
    setNotice('')
    setRemovingId(row.id)
    try {
      await organiseApi.removeSubscriber(row.id)
      setNotice(`${row.email} removed from the list.`)
      await load()
    } catch (caught) {
      setError(caught instanceof ApiError ? caught.message : 'The subscriber could not be removed.')
    } finally {
      setRemovingId(null)
    }
  }

  return (
    <section aria-labelledby="studio-page-title" className="studio-section-page studio-newsletter-page">
      <header className="studio-page-heading">
        <span className="studio-eyebrow">Audience</span>
        <h1 id="studio-page-title">Subscribers</h1>
        <p>
          Readers sign up on the public site and confirm by email. Remove an address here or
          download the list for your records. Messages cannot be sent from Studio.
        </p>
      </header>

      <StudioSuccessNotice notice={notice ? { message: notice } : null} onDismiss={() => setNotice('')} />
      {error && (
        <p className="studio-form-error" role="alert">
          {error}
        </p>
      )}

      <FormSection
        description="Search by email address and filter by status. The CSV includes each email, status and key dates."
        title="Subscribers"
      >
        <div className="studio-newsletter-toolbar">
          <form className="studio-newsletter-search" noValidate onSubmit={submitSearch}>
            <FormField label="Search by email">
              <Input
                onChange={(event) => setSearch(event.target.value)}
                placeholder="name@example.com"
                type="search"
                value={search}
              />
            </FormField>
            <Button type="submit" variant="secondary">
              <Search aria-hidden="true" size={15} /> Search
            </Button>
          </form>
          <FormField label="Status">
            <select
              className="studio-select"
              onChange={(event) => setStatus(event.target.value)}
              value={status}
            >
              <option value="">All subscribers</option>
              <option value="confirmed">Confirmed</option>
              <option value="pending">Pending</option>
            </select>
          </FormField>
          <a
            aria-label="Download subscribers as CSV"
            className="button button-primary"
            download
            href="/api/v1/studio/newsletter/subscribers/export/"
          >
            <Download aria-hidden="true" size={15} /> Download CSV
          </a>
        </div>

        {loading && <p role="status">Loading subscribers…</p>}
        {!loading && rows.length === 0 && (
          <p className="studio-reader-state">
            <Mail aria-hidden="true" size={14} /> No subscribers match yet.
          </p>
        )}
        {rows.length > 0 && (
          <div className="studio-data-table-wrap">
            <table className="studio-data-table">
              <thead>
                <tr>
                  <th>Email</th>
                  <th>Status</th>
                  <th>Joined</th>
                  <th>Action</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((row) => (
                  <tr key={row.id}>
                    <td>{row.email}</td>
                    <td>{row.status_label}</td>
                    <td>{formatJoined(row.joined_at)}</td>
                    <td>
                      <Button
                        loading={removingId === row.id}
                        onClick={() => void removeSubscriber(row)}
                        type="button"
                        variant="secondary"
                      >
                        <Trash2 aria-hidden="true" size={15} /> Remove
                      </Button>
                    </td>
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

export default StudioNewsletterPage
