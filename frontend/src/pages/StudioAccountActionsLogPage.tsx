import { ArrowLeft, ArrowRight, ShieldAlert } from 'lucide-react'
import { useEffect, useState } from 'react'
import type { FormEvent } from 'react'
import { Link } from 'react-router-dom'
import { ApiError } from '../features/auth/apiClient'
import { studioApi } from '../features/studio/studioApi'
import { usePageMeta } from '../hooks/usePageMeta'
import './StudioReaders.css'

interface AccountActionRow {
  id: number
  action: string
  actionLabel: string
  actorEmail: string
  targetEmail: string
  targetId: number | null
  reason: string
  createdAt: string
}

function formatWhen(value: string) {
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return '—'
  return new Intl.DateTimeFormat('en-KE', {
    dateStyle: 'medium',
    timeStyle: 'short',
    timeZone: 'Africa/Nairobi',
  }).format(date)
}

function StudioAccountActionsLogPage() {
  usePageMeta('Account actions log — The Journal', 'Owner actions on reader accounts and staff security.')
  const [rows, setRows] = useState<AccountActionRow[]>([])
  const [count, setCount] = useState(0)
  const [page, setPage] = useState(1)
  const [action, setAction] = useState('')
  const [search, setSearch] = useState('')
  const [searchInput, setSearchInput] = useState('')
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const pageSize = 20

  useEffect(() => {
    let active = true
    setLoading(true)
    setError('')
    studioApi
      .getAccountActionsLog({ action: action || undefined, search: search || undefined, page })
      .then((result) => {
        if (!active) return
        setRows(result.results)
        setCount(result.count)
      })
      .catch((caught) => {
        if (active) setError(caught instanceof ApiError ? caught.message : 'The log could not be loaded.')
      })
      .finally(() => {
        if (active) setLoading(false)
      })
    return () => {
      active = false
    }
  }, [action, search, page])

  function submitSearch(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setSearch(searchInput.trim())
    setPage(1)
  }

  const pages = Math.max(1, Math.ceil(count / pageSize))

  return (
    <section aria-labelledby="studio-account-actions-title" className="studio-section-page studio-readers-page">
      <Link className="studio-reader-back-link" to="/studio/readers">
        <ArrowLeft aria-hidden="true" size={15} /> Readers
      </Link>
      <header className="studio-page-heading">
        <span className="studio-eyebrow">Owner actions</span>
        <h1 id="studio-account-actions-title">
          <ShieldAlert aria-hidden="true" size={22} /> Account actions log
        </h1>
        <p>Bans, revocations, role changes and security events, newest first.</p>
      </header>

      <div className="studio-reader-controls">
        <form className="studio-reader-search" onSubmit={submitSearch}>
          <label htmlFor="account-actions-search">Search the log</label>
          <div>
            <input
              autoComplete="off"
              id="account-actions-search"
              onChange={(event) => setSearchInput(event.target.value)}
              placeholder="Email or reason"
              type="search"
              value={searchInput}
            />
            <button aria-label="Search the log" type="submit">
              Search
            </button>
          </div>
        </form>
        <label className="studio-reader-status-filter" htmlFor="account-actions-type">
          Action
          <select
            id="account-actions-type"
            onChange={(event) => {
              setAction(event.target.value)
              setPage(1)
            }}
            value={action}
          >
            <option value="">All actions</option>
            <option value="REVOKE_MEMBERSHIP">Membership revoked</option>
            <option value="BAN_ACCOUNT">Account suspended</option>
            <option value="UNBAN_ACCOUNT">Account restored</option>
            <option value="ENABLE_2FA">Two-factor enabled</option>
            <option value="DISABLE_2FA">Two-factor disabled</option>
            <option value="FAILED_2FA">Two-factor failed</option>
            <option value="RECOVERY_CODE_USED">Recovery code used</option>
          </select>
        </label>
      </div>

      {loading && <p className="studio-reader-state" role="status">Loading the log…</p>}
      {error && (
        <p className="studio-reader-state studio-reader-error" role="alert">
          {error}
        </p>
      )}
      {!loading && !error && rows.length === 0 && (
        <div className="studio-reader-state">No account actions are recorded yet.</div>
      )}
      {!loading && !error && rows.length > 0 && (
        <div className="studio-reader-history-list">
          {rows.map((row) => (
            <article className="studio-reader-history-card" key={row.id}>
              <div>
                <strong>{row.actionLabel}</strong>
                <small>Target: {row.targetEmail || '—'}</small>
                {row.reason && <small>Reason: {row.reason}</small>}
              </div>
              <span className="studio-reader-history-value">
                <span className="studio-membership-status is-active">{formatWhen(row.createdAt)}</span>
                <small>By {row.actorEmail || 'owner'}</small>
              </span>
            </article>
          ))}
        </div>
      )}
      {pages > 1 && (
        <nav aria-label="Log pages" className="studio-reader-pagination">
          <button disabled={page <= 1} onClick={() => setPage((value) => value - 1)} type="button">
            <ArrowLeft aria-hidden="true" size={14} /> Previous
          </button>
          <span>Page {page} of {pages}</span>
          <button disabled={page >= pages} onClick={() => setPage((value) => value + 1)} type="button">
            Next <ArrowRight aria-hidden="true" size={14} />
          </button>
        </nav>
      )}
    </section>
  )
}

export default StudioAccountActionsLogPage
