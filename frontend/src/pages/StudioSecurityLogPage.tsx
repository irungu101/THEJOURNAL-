import { useEffect, useState } from 'react'
import type { FormEvent } from 'react'
import { ShieldCheck } from 'lucide-react'
import { StudioPageHeader } from '../components/ui/StudioPageHeader'
import { STUDIO_PAGE_DESCRIPTIONS } from '../features/studio/studioPageDescriptions'
import { Button, FormField, Input, Select } from '../components/ui/StudioForm'
import { ApiError, getJson } from '../features/auth/apiClient'
import { useAuth } from '../features/auth/useAuth'
import './StudioSecurityLog.css'

interface SecurityLogRow {
  id: number
  created_at: string
  action: string
  action_label: string
  actor_username: string
  target_username: string
  reason: string
}

interface SecurityLogPage {
  count: number
  next: string | null
  previous: string | null
  results: SecurityLogRow[]
}

const ACTION_OPTIONS = [
  { value: '', label: 'All actions' },
  { value: 'FAILED_LOGIN', label: 'Failed login' },
  { value: 'LOCKOUT', label: 'Login locked' },
  { value: 'BAN_ACCOUNT', label: 'Account suspended' },
  { value: 'UNBAN_ACCOUNT', label: 'Account restored' },
  { value: 'REVOKE_MEMBERSHIP', label: 'Membership revoked' },
  { value: 'ENABLE_2FA', label: 'Two-factor enabled' },
  { value: 'DISABLE_2FA', label: 'Two-factor disabled' },
  { value: 'FAILED_2FA', label: 'Two-factor failed' },
  { value: 'RECOVERY_CODE_USED', label: 'Recovery code used' },
  { value: 'ROLE_CHANGE', label: 'Role changed' },
  { value: 'PAYMENT_RESOLVED', label: 'Payment checked' },
  { value: 'ACCOUNT_DELETED', label: 'Account deleted' },
]

function formatTime(value: string) {
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return value
  return date.toLocaleString('en-KE', {
    timeZone: 'Africa/Nairobi',
    dateStyle: 'medium',
    timeStyle: 'short',
  })
}

function StudioSecurityLogPage() {
  const { user } = useAuth()
  const isOwner = Boolean(user && (user.isPlatformOwner || user.isPrimaryOwner))
  const [rows, setRows] = useState<SecurityLogRow[]>([])
  const [count, setCount] = useState(0)
  const [page, setPage] = useState(1)
  const [searchDraft, setSearchDraft] = useState('')
  const [search, setSearch] = useState('')
  const [action, setAction] = useState('')
  const [dateFrom, setDateFrom] = useState('')
  const [dateTo, setDateTo] = useState('')
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')

  useEffect(() => {
    if (!isOwner) {
      setLoading(false)
      return
    }
    let active = true
    const params = new URLSearchParams()
    params.set('page', String(page))
    if (search) params.set('search', search)
    if (action) params.set('action', action)
    if (dateFrom) params.set('date_from', dateFrom)
    if (dateTo) params.set('date_to', dateTo)
    setLoading(true)
    setError('')
    getJson<SecurityLogPage>(`/studio/security-log/?${params.toString()}`)
      .then((data) => {
        if (!active) return
        setRows(data.results)
        setCount(data.count)
      })
      .catch((caught) => {
        if (!active) return
        setRows([])
        setError(
          caught instanceof ApiError
            ? caught.message
            : 'The security log could not be loaded.',
        )
      })
      .finally(() => {
        if (active) setLoading(false)
      })
    return () => {
      active = false
    }
  }, [action, dateFrom, dateTo, isOwner, page, search])

  function submitSearch(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setPage(1)
    setSearch(searchDraft.trim())
  }

  if (!isOwner) {
    return (
      <section aria-labelledby="studio-page-title" className="studio-section-page">
        <StudioPageHeader
          description={STUDIO_PAGE_DESCRIPTIONS.security}
          eyebrow="Settings"
          title="Security log"
        />
        <p className="studio-membership-note" role="status">
          Only the owner can view the security log.
        </p>
      </section>
    )
  }

  return (
    <section aria-labelledby="studio-page-title" className="studio-section-page studio-security-log-page">
      <StudioPageHeader
        description={STUDIO_PAGE_DESCRIPTIONS.security}
        eyebrow="Settings"
        title={
          <>
            <ShieldCheck aria-hidden="true" size={22} /> Security log
          </>
        }
      />

      <form className="studio-security-filters" onSubmit={submitSearch}>
        <FormField label="Search">
          <Input
            aria-label="Search the security log"
            onChange={(event) => setSearchDraft(event.target.value)}
            placeholder="Username, email or reason"
            type="search"
            value={searchDraft}
          />
        </FormField>
        <FormField label="Action">
          <Select
            aria-label="Action"
            onChange={(event) => {
              setAction(event.target.value)
              setPage(1)
            }}
            value={action}
          >
            {ACTION_OPTIONS.map((option) => (
              <option key={option.value} value={option.value}>
                {option.label}
              </option>
            ))}
          </Select>
        </FormField>
        <FormField label="From">
          <Input
            aria-label="From date"
            onChange={(event) => {
              setDateFrom(event.target.value)
              setPage(1)
            }}
            type="date"
            value={dateFrom}
          />
        </FormField>
        <FormField label="To">
          <Input
            aria-label="To date"
            onChange={(event) => {
              setDateTo(event.target.value)
              setPage(1)
            }}
            type="date"
            value={dateTo}
          />
        </FormField>
        <Button className="studio-search-button" type="submit" variant="primary">
          Search
        </Button>
      </form>

      {loading && <p role="status">Loading the security log…</p>}
      {error && <p className="studio-form-error" role="alert">{error}</p>}
      {!loading && !error && rows.length === 0 && (
        <p className="studio-membership-note">No security events match these filters.</p>
      )}
      {!loading && rows.length > 0 && (
        <div className="studio-data-table-wrap">
          <table className="studio-data-table">
            <thead>
              <tr>
                <th scope="col">Time</th>
                <th scope="col">Who</th>
                <th scope="col">Action</th>
                <th scope="col">Target</th>
                <th scope="col">Reason</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((row) => (
                <tr key={row.id}>
                  <td data-label="Time">{formatTime(row.created_at)}</td>
                  <td data-label="Who">{row.actor_username ? `@${row.actor_username}` : 'System'}</td>
                  <td data-label="Action">{row.action_label || row.action}</td>
                  <td data-label="Target">{row.target_username ? `@${row.target_username}` : '—'}</td>
                  <td data-label="Reason">{row.reason || '—'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      <div className="studio-security-pagination">
        <Button
          disabled={page <= 1 || loading}
          onClick={() => setPage((current) => Math.max(1, current - 1))}
          type="button"
          variant="secondary"
        >
          Previous
        </Button>
        <span>Page {page} · {count} events</span>
        <Button
          disabled={page * 25 >= count || loading}
          onClick={() => setPage((current) => current + 1)}
          type="button"
          variant="secondary"
        >
          Next
        </Button>
      </div>
    </section>
  )
}

export default StudioSecurityLogPage
