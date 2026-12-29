import {
  ArrowLeft,
  ArrowRight,
  CreditCard,
  Gift,
  X,
} from 'lucide-react'
import { useCallback, useContext, useEffect, useRef, useState } from 'react'
import type { FormEvent } from 'react'
import { Link, useNavigate, useSearchParams } from 'react-router-dom'
import { ApiError } from '../features/auth/apiClient'
import { AuthContext } from '../features/auth/auth-context'
import { studioApi } from '../features/studio/studioApi'
import { Button, FormField, Input, Select } from '../components/ui/StudioForm'
import type {
  StudioAccount,
  StudioAccountAuditEntry,
  StudioAccountDetail,
  StudioAccountFilter,
  StudioAccountSort,
} from '../features/studio/studioTypes'
import './StudioReaders.css'
import './StudioAccounts.css'

export { StudioReaderDetailPage, StudioReaderDetailRoute } from './StudioReaderDetailPage'

const PAGE_SIZE = 25
const SUSPENSION_MESSAGE =
  'This account has been suspended. Contact us if you think this is a mistake.'

const LOG_ACTIONS: Array<[string, string]> = [
  ['', 'All actions'],
  ['REVOKE_MEMBERSHIP', 'Membership revoked'],
  ['BAN_ACCOUNT', 'Account suspended'],
  ['UNBAN_ACCOUNT', 'Account restored'],
  ['ENABLE_2FA', 'Two-factor enabled'],
  ['DISABLE_2FA', 'Two-factor disabled'],
  ['FAILED_2FA', 'Two-factor failed'],
  ['RECOVERY_CODE_USED', 'Recovery code used'],
]

type ModerationKind = 'revoke' | 'ban' | 'unban'

function errorText(error: unknown) {
  return error instanceof ApiError
    ? error.message
    : 'Account information is temporarily unavailable.'
}

function formatDate(value: string | null | undefined) {
  if (!value) return '—'
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return '—'
  return new Intl.DateTimeFormat('en-KE', {
    dateStyle: 'medium',
    timeZone: 'Africa/Nairobi',
  }).format(date)
}

function formatDateTime(value: string | null | undefined) {
  if (!value) return '—'
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return '—'
  return new Intl.DateTimeFormat('en-KE', {
    dateStyle: 'medium',
    timeStyle: 'short',
    timeZone: 'Africa/Nairobi',
  }).format(date)
}

function initials(account: { displayName: string; username: string; email: string }) {
  const source = (account.displayName || account.username || account.email || '?').trim()
  const parts = source.split(/[\s._-]+/).filter(Boolean)
  if (parts.length === 0) return '?'
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase()
  return `${parts[0][0]}${parts[1][0]}`.toUpperCase()
}

function Pagination({
  count,
  page,
  onChange,
}: {
  count: number
  page: number
  onChange: (page: number) => void
}) {
  const pages = Math.max(1, Math.ceil(count / PAGE_SIZE))
  if (pages <= 1) return null
  return (
    <nav aria-label="Account pages" className="studio-reader-pagination">
      <button disabled={page <= 1} onClick={() => onChange(page - 1)} type="button">
        <ArrowLeft aria-hidden="true" size={14} /> Previous
      </button>
      <span>
        Page {page} of {pages}
      </span>
      <button disabled={page >= pages} onClick={() => onChange(page + 1)} type="button">
        Next <ArrowRight aria-hidden="true" size={14} />
      </button>
    </nav>
  )
}

function LogPagination({
  count,
  page,
  onChange,
}: {
  count: number
  page: number
  onChange: (page: number) => void
}) {
  const pages = Math.max(1, Math.ceil(count / 20))
  if (pages <= 1) return null
  return (
    <nav aria-label="Log pages" className="studio-reader-pagination">
      <button disabled={page <= 1} onClick={() => onChange(page - 1)} type="button">
        <ArrowLeft aria-hidden="true" size={14} /> Previous
      </button>
      <span>
        Page {page} of {pages}
      </span>
      <button disabled={page >= pages} onClick={() => onChange(page + 1)} type="button">
        Next <ArrowRight aria-hidden="true" size={14} />
      </button>
    </nav>
  )
}

function StudioReadersPage() {
  const auth = useContext(AuthContext)
  const user = auth?.user
  const isOwner = Boolean(user && (user.isPlatformOwner || user.isPrimaryOwner))
  const [searchParams, setSearchParams] = useSearchParams()
  const tab: 'accounts' | 'log' = searchParams.get('tab') === 'log' ? 'log' : 'accounts'

  if (!isOwner) {
    return (
      <section aria-labelledby="studio-page-title" className="studio-section-page studio-readers-page">
        <header className="studio-page-heading">
          <span className="studio-eyebrow">Owner tools</span>
          <h1 id="studio-page-title">Accounts</h1>
          <p>Only the owner can manage accounts. Ask the owner for help.</p>
        </header>
      </section>
    )
  }

  function changeTab(next: 'accounts' | 'log') {
    const params = new URLSearchParams(searchParams)
    if (next === 'log') params.set('tab', 'log')
    else params.delete('tab')
    setSearchParams(params, { replace: true })
  }

  return <AccountsManager onChangeTab={changeTab} tab={tab} />
}

function AccountsManager({
  tab,
  onChangeTab,
}: {
  tab: 'accounts' | 'log'
  onChangeTab: (next: 'accounts' | 'log') => void
}) {
  const navigate = useNavigate()

  // All accounts list
  const [searchInput, setSearchInput] = useState('')
  const [search, setSearch] = useState('')
  const [filter, setFilter] = useState<StudioAccountFilter>('all')
  const [sort, setSort] = useState<StudioAccountSort>('newest')
  const [page, setPage] = useState(1)
  const [accounts, setAccounts] = useState<StudioAccount[]>([])
  const [accountCount, setAccountCount] = useState(0)
  const [listLoading, setListLoading] = useState(true)
  const [listError, setListError] = useState('')
  const [selected, setSelected] = useState<Set<number>>(new Set())

  const [panelId, setPanelId] = useState<number | null>(null)
  const [detail, setDetail] = useState<StudioAccountDetail | null>(null)
  const [detailLoading, setDetailLoading] = useState(false)
  const [detailError, setDetailError] = useState('')
  const [note, setNote] = useState('')
  const [panelNotice, setPanelNotice] = useState('')
  const [panelBusy, setPanelBusy] = useState(false)
  const [grantDays, setGrantDays] = useState('')
  const [extendDays, setExtendDays] = useState('30')

  // Destructive confirmation dialog
  const [moderationAction, setModerationAction] = useState<ModerationKind | ''>('')
  const [moderationReason, setModerationReason] = useState('')
  const [moderationPassword, setModerationPassword] = useState('')
  const [moderationError, setModerationError] = useState('')
  const [moderationBusy, setModerationBusy] = useState(false)
  const moderationDialogRef = useRef<HTMLDivElement>(null)
  const moderationReasonRef = useRef<HTMLTextAreaElement>(null)
  const moderationPasswordRef = useRef<HTMLInputElement>(null)

  // Activity log
  const [logSearchInput, setLogSearchInput] = useState('')
  const [logSearch, setLogSearch] = useState('')
  const [logAction, setLogAction] = useState('')
  const [logDateFrom, setLogDateFrom] = useState('')
  const [logDateTo, setLogDateTo] = useState('')
  const [logPage, setLogPage] = useState(1)
  const [logRows, setLogRows] = useState<StudioAccountAuditEntry[]>([])
  const [logCount, setLogCount] = useState(0)
  const [logLoading, setLogLoading] = useState(false)
  const [logError, setLogError] = useState('')

  const loadAccounts = useCallback(async () => {
    setListLoading(true)
    setListError('')
    try {
      const result = await studioApi.getAccounts({
        search: search || undefined,
        filter,
        sort,
        page,
        pageSize: PAGE_SIZE,
      })
      setAccounts(result.results)
      setAccountCount(result.count)
    } catch (caught) {
      setListError(errorText(caught))
    } finally {
      setListLoading(false)
    }
  }, [search, filter, sort, page])

  useEffect(() => {
    if (tab !== 'accounts') return
    let active = true
    setListLoading(true)
    setListError('')
    studioApi
      .getAccounts({
        search: search || undefined,
        filter,
        sort,
        page,
        pageSize: PAGE_SIZE,
      })
      .then((result) => {
        if (!active) return
        setAccounts(result.results)
        setAccountCount(result.count)
      })
      .catch((caught) => {
        if (active) setListError(errorText(caught))
      })
      .finally(() => {
        if (active) setListLoading(false)
      })
    return () => {
      active = false
    }
  }, [tab, search, filter, sort, page])

  useEffect(() => {
    if (tab !== 'log') return
    let active = true
    setLogLoading(true)
    setLogError('')
    studioApi
      .getAccountActionsLog({
        action: logAction || undefined,
        search: logSearch || undefined,
        dateFrom: logDateFrom || undefined,
        dateTo: logDateTo || undefined,
        page: logPage,
      })
      .then((result) => {
        if (!active) return
        setLogRows(result.results)
        setLogCount(result.count)
      })
      .catch((caught) => {
        if (active) setLogError(errorText(caught))
      })
      .finally(() => {
        if (active) setLogLoading(false)
      })
    return () => {
      active = false
    }
  }, [tab, logAction, logSearch, logDateFrom, logDateTo, logPage])

  const loadDetail = useCallback(async (id: number) => {
    setDetailError('')
    try {
      const data = await studioApi.getAccount(id)
      setDetail(data)
      setNote(data.profile.ownerNote || '')
    } catch (caught) {
      setDetailError(errorText(caught))
    }
  }, [])

  useEffect(() => {
    if (panelId === null) return
    let active = true
    setDetail(null)
    setDetailLoading(true)
    setPanelNotice('')
    setDetailError('')
    studioApi
      .getAccount(panelId)
      .then((data) => {
        if (!active) return
        setDetail(data)
        setNote(data.profile.ownerNote || '')
      })
      .catch((caught) => {
        if (active) setDetailError(errorText(caught))
      })
      .finally(() => {
        if (active) setDetailLoading(false)
      })
    return () => {
      active = false
    }
  }, [panelId])

  useEffect(() => {
    if (panelId === null) return
    function onKeyDown(event: KeyboardEvent) {
      if (event.key === 'Escape') setPanelId(null)
    }
    document.addEventListener('keydown', onKeyDown)
    return () => document.removeEventListener('keydown', onKeyDown)
  }, [panelId])

  useEffect(() => {
    if (!moderationAction) return
    const previousFocus = document.activeElement as HTMLElement | null
    moderationReasonRef.current?.focus()
    function onKeyDown(event: KeyboardEvent) {
      if (event.key === 'Escape') {
        event.preventDefault()
        setModerationAction('')
        return
      }
      if (event.key !== 'Tab') return
      const dialog = moderationDialogRef.current
      if (!dialog) return
      const focusable = Array.from(
        dialog.querySelectorAll<HTMLElement>(
          'button:not([disabled]), textarea:not([disabled]), input:not([disabled]), select:not([disabled]), a[href]',
        ),
      ).filter((element) => element.offsetParent !== null || element === document.activeElement)
      if (focusable.length === 0) return
      const first = focusable[0]
      const last = focusable[focusable.length - 1]
      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault()
        last.focus()
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault()
        first.focus()
      }
    }
    document.addEventListener('keydown', onKeyDown)
    return () => {
      document.removeEventListener('keydown', onKeyDown)
      previousFocus?.focus?.()
    }
  }, [moderationAction])

  function submitSearch(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setSearch(searchInput.trim())
    setPage(1)
  }

  function submitLogSearch(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setLogSearch(logSearchInput.trim())
    setLogPage(1)
  }

  function toggleSelected(id: number) {
    setSelected((current) => {
      const next = new Set(current)
      if (next.has(id)) next.delete(id)
      else next.add(id)
      return next
    })
  }

  function toggleAllOnPage() {
    setSelected((current) => {
      const allSelected =
        accounts.length > 0 && accounts.every((account) => current.has(account.id))
      const next = new Set(current)
      accounts.forEach((account) => {
        if (allSelected) next.delete(account.id)
        else next.add(account.id)
      })
      return next
    })
  }

  function rewardSelected() {
    const handles = accounts
      .filter((account) => selected.has(account.id))
      .map((account) => account.username || account.email)
      .filter(Boolean)
    if (handles.length === 0) return
    navigate(`/studio/rewards?reward=${handles.map(encodeURIComponent).join(',')}`)
  }

  async function refreshAfterChange() {
    await loadAccounts()
    if (panelId !== null) await loadDetail(panelId)
  }

  async function saveNote() {
    if (!detail) return
    setPanelBusy(true)
    setPanelNotice('')
    setDetailError('')
    try {
      const updated = await studioApi.updateAccountNote(detail.profile.id, note)
      setDetail(updated)
      setPanelNotice('Private note saved.')
    } catch (caught) {
      setDetailError(errorText(caught))
    } finally {
      setPanelBusy(false)
    }
  }

  async function grantPass() {
    if (!detail) return
    setPanelBusy(true)
    setPanelNotice('')
    setDetailError('')
    try {
      const payload: { duration_days?: number } = {}
      if (grantDays.trim()) payload.duration_days = Number(grantDays)
      await studioApi.grantComplimentaryMembership(detail.profile.id, payload)
      setPanelNotice('Complimentary pass granted. No payment is recorded.')
      setGrantDays('')
      await refreshAfterChange()
    } catch (caught) {
      setDetailError(errorText(caught))
    } finally {
      setPanelBusy(false)
    }
  }

  async function extendPass() {
    if (!detail) return
    const days = Number(extendDays)
    if (!Number.isFinite(days) || days < 1) {
      setDetailError('Enter a number of days between 1 and 3650.')
      return
    }
    setPanelBusy(true)
    setPanelNotice('')
    setDetailError('')
    try {
      const result = await studioApi.extendAccountPass(detail.profile.id, days)
      setPanelNotice(result.detail || 'Pass extended.')
      await refreshAfterChange()
    } catch (caught) {
      setDetailError(errorText(caught))
    } finally {
      setPanelBusy(false)
    }
  }

  function openModeration(kind: ModerationKind) {
    setModerationAction(kind)
    setModerationReason('')
    setModerationPassword('')
    setModerationError('')
  }

  async function submitModeration() {
    if (!moderationAction || !detail) return
    setModerationBusy(true)
    setModerationError('')
    try {
      const id = detail.profile.id
      const reason = moderationReason.trim()
      const passwordPayload = moderationPassword
        ? { current_password: moderationPassword }
        : {}
      if (moderationAction === 'revoke') {
        await studioApi.revokeMembership(id, { reason, ...passwordPayload })
        setPanelNotice('Membership revoked. The reader has been notified.')
      } else if (moderationAction === 'ban') {
        await studioApi.banReader(id, reason, moderationPassword)
        setPanelNotice('Account suspended. Existing sessions have been ended.')
      } else {
        await studioApi.unbanReader(id, reason, moderationPassword)
        setPanelNotice('Account restored.')
      }
      setModerationAction('')
      setModerationReason('')
      setModerationPassword('')
      await refreshAfterChange()
    } catch (caught) {
      setModerationError(errorText(caught))
      if (caught instanceof ApiError && caught.stepUpRequired) {
        setModerationError('Enter your password to confirm this change.')
        moderationPasswordRef.current?.focus()
      }
    } finally {
      setModerationBusy(false)
    }
  }

  const moderationConsequence =
    moderationAction === 'revoke'
      ? 'They lose access immediately. No refund is implied.'
      : moderationAction === 'ban'
        ? 'They lose access immediately. They cannot sign in, existing sessions end, and no refund is implied.'
        : 'They can sign in and use their account again.'

  return (
    <section aria-labelledby="studio-page-title" className="studio-section-page studio-readers-page">
      <header className="studio-page-heading">
        <span className="studio-eyebrow">People</span>
        <h1 id="studio-page-title">Accounts</h1>
        <p>Find a reader, then reward, upgrade, suspend or review their account.</p>
      </header>

      <div className="studio-account-tabs" role="tablist" aria-label="Accounts views">
        <button
          aria-selected={tab === 'accounts'}
          className={tab === 'accounts' ? 'is-active' : ''}
          onClick={() => onChangeTab('accounts')}
          role="tab"
          type="button"
        >
          All accounts
        </button>
        <button
          aria-selected={tab === 'log'}
          className={tab === 'log' ? 'is-active' : ''}
          onClick={() => onChangeTab('log')}
          role="tab"
          type="button"
        >
          Activity log
        </button>
      </div>

      {tab === 'accounts' && (
        <div role="tabpanel" aria-label="All accounts">
          <form className="studio-account-search-row" onSubmit={submitSearch} role="search">
            <FormField label="Search accounts">
              <Input
                aria-label="Search accounts"
                autoComplete="off"
                onChange={(event) => setSearchInput(event.target.value)}
                placeholder="Username, name or email"
                type="search"
                value={searchInput}
              />
            </FormField>
            <Button className="studio-search-button" type="submit" variant="primary">
              Search
            </Button>
            <FormField label="Filter">
              <Select
                aria-label="Filter accounts"
                onChange={(event) => {
                  setFilter(event.target.value as StudioAccountFilter)
                  setPage(1)
                }}
                value={filter}
              >
                <option value="all">All</option>
                <option value="members">Members</option>
                <option value="not_members">Not members</option>
                <option value="suspended">Suspended</option>
                <option value="staff">Staff</option>
              </Select>
            </FormField>
            <FormField label="Sort">
              <Select
                aria-label="Sort accounts"
                onChange={(event) => {
                  setSort(event.target.value as StudioAccountSort)
                  setPage(1)
                }}
                value={sort}
              >
                <option value="newest">Newest</option>
                <option value="name">Name</option>
                <option value="pass_expiry">Pass expiry</option>
              </Select>
            </FormField>
          </form>

          <div className="studio-account-bulk">
            <label>
              <input
                aria-label="Select all accounts on this page"
                checked={
                  accounts.length > 0 && accounts.every((account) => selected.has(account.id))
                }
                onChange={toggleAllOnPage}
                type="checkbox"
              />{' '}
              Select page
            </label>
            {selected.size > 0 && (
              <Button onClick={rewardSelected} type="button" variant="secondary">
                <Gift aria-hidden="true" size={15} /> Reward selected ({selected.size})
              </Button>
            )}
          </div>

          {listLoading && (
            <p className="studio-reader-state" role="status">
              Loading accounts…
            </p>
          )}
          {listError && (
            <div className="studio-reader-state studio-reader-error" role="alert">
              {listError}
              <button
                className="studio-membership-secondary"
                onClick={() => void loadAccounts()}
                type="button"
              >
                Try again
              </button>
            </div>
          )}
          {!listLoading && !listError && (
            <>
              <div className="studio-reader-result-count" aria-live="polite">
                {accountCount.toLocaleString()} account{accountCount === 1 ? '' : 's'}
              </div>
              {accounts.length === 0 ? (
                <div className="studio-reader-state">No accounts match these filters.</div>
              ) : (
                <ul className="studio-account-list">
                  {accounts.map((account) => (
                    <li className="studio-account-row" key={account.id}>
                      <input
                        aria-label={`Select ${account.username || account.email}`}
                        checked={selected.has(account.id)}
                        onChange={() => toggleSelected(account.id)}
                        type="checkbox"
                      />
                      <span aria-hidden="true" className="studio-account-avatar">
                        {initials(account)}
                      </span>
                      <button
                        className="studio-account-open"
                        onClick={() => setPanelId(account.id)}
                        type="button"
                      >
                        <strong>
                          {account.username ? `@${account.username}` : account.displayName || 'Account'}
                        </strong>
                        <small>{account.displayName || 'No name yet'}</small>
                        <small>{account.email}</small>
                        <span className="studio-account-chips">
                          {account.accountType === 'Member' && (
                            <span className="studio-account-chip is-member">
                              Member until {formatDate(account.passExpiresAt)}
                            </span>
                          )}
                          {account.accountType !== 'Member' && (
                            <span className="studio-account-chip">Reader</span>
                          )}
                          {account.isBanned && (
                            <span className="studio-account-chip is-suspended studio-reader-banned-badge">
                              Suspended
                            </span>
                          )}
                          {account.isStaffAccount && (
                            <span className="studio-account-chip is-staff">Staff</span>
                          )}
                        </span>
                        <span className="studio-account-meta">
                          <span>Joined {formatDate(account.createdAt)}</span>
                          <span>Last login {account.lastLogin ? formatDateTime(account.lastLogin) : 'Never'}</span>
                        </span>
                      </button>
                      <button
                        className="studio-account-manage"
                        onClick={() => setPanelId(account.id)}
                        type="button"
                      >
                        Manage <ArrowRight aria-hidden="true" size={14} />
                      </button>
                    </li>
                  ))}
                </ul>
              )}
              <Pagination count={accountCount} onChange={setPage} page={page} />
            </>
          )}
        </div>
      )}

      {tab === 'log' && (
        <div role="tabpanel" aria-label="Activity log">
          <div className="studio-page-heading">
            <h2>Account actions log</h2>
            <p>Bans, revocations, role changes and security events, newest first.</p>
          </div>
          <form className="studio-account-search-row" onSubmit={submitLogSearch} role="search">
            <FormField label="Search the log">
              <Input
                aria-label="Search the log"
                autoComplete="off"
                onChange={(event) => setLogSearchInput(event.target.value)}
                placeholder="Username, email or reason"
                type="search"
                value={logSearchInput}
              />
            </FormField>
            <Button className="studio-search-button" type="submit" variant="primary">
              Search
            </Button>
            <FormField label="Action">
              <Select
                aria-label="Action"
                onChange={(event) => {
                  setLogAction(event.target.value)
                  setLogPage(1)
                }}
                value={logAction}
              >
                {LOG_ACTIONS.map(([value, label]) => (
                  <option key={value || 'all'} value={value}>
                    {label}
                  </option>
                ))}
              </Select>
            </FormField>
            <FormField label="From">
              <Input
                aria-label="From date"
                onChange={(event) => {
                  setLogDateFrom(event.target.value)
                  setLogPage(1)
                }}
                type="date"
                value={logDateFrom}
              />
            </FormField>
            <FormField label="To">
              <Input
                aria-label="To date"
                onChange={(event) => {
                  setLogDateTo(event.target.value)
                  setLogPage(1)
                }}
                type="date"
                value={logDateTo}
              />
            </FormField>
          </form>

          {logLoading && (
            <p className="studio-reader-state" role="status">
              Loading the log…
            </p>
          )}
          {logError && (
            <p className="studio-reader-state studio-reader-error" role="alert">
              {logError}
            </p>
          )}
          {!logLoading && !logError && logRows.length === 0 && (
            <div className="studio-reader-state">No account actions are recorded yet.</div>
          )}
          {!logLoading && !logError && logRows.length > 0 && (
            <div className="studio-accounts-log-table-wrap">
              <table className="studio-accounts-log-table">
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
                  {logRows.map((row) => (
                    <tr key={row.id}>
                      <td data-label="Time">{formatDateTime(row.createdAt)}</td>
                      <td data-label="Who">
                        {row.actorUsername ? `@${row.actorUsername}` : row.actorEmail || 'Owner'}
                      </td>
                      <td data-label="Action">{row.actionLabel}</td>
                      <td data-label="Target">
                        {row.targetUsername
                          ? `@${row.targetUsername}`
                          : row.targetEmail || '—'}
                      </td>
                      <td data-label="Reason">{row.reason || '—'}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          <LogPagination count={logCount} onChange={setLogPage} page={logPage} />
        </div>
      )}

      {panelId !== null && (
        <div
          className="studio-account-panel-backdrop"
          onClick={(event) => {
            if (event.target === event.currentTarget) setPanelId(null)
          }}
        >
          <div
            aria-labelledby="studio-account-panel-title"
            aria-modal="true"
            className="studio-account-panel"
            role="dialog"
          >
            <div className="studio-account-panel-header">
              <div>
                <span className="studio-eyebrow">Account actions</span>
                <h2 id="studio-account-panel-title">
                  {detail
                    ? detail.profile.username
                      ? `@${detail.profile.username}`
                      : detail.profile.displayName || detail.profile.email
                    : 'Account'}
                </h2>
              </div>
              <button
                aria-label="Close account panel"
                className="studio-account-panel-close"
                onClick={() => setPanelId(null)}
                type="button"
              >
                <X aria-hidden="true" size={18} />
              </button>
            </div>

            {detailLoading && (
              <p className="studio-reader-state" role="status">
                Loading account…
              </p>
            )}
            {detailError && (
              <p className="studio-membership-error" role="alert">
                {detailError}
              </p>
            )}
            {panelNotice && (
              <p className="studio-membership-notice" role="status">
                {panelNotice}
              </p>
            )}

            {detail && (
              <>
                <div className="studio-account-panel-section">
                  <h3>Profile</h3>
                  <dl className="studio-account-facts">
                    <div>
                      <dt>Name</dt>
                      <dd>{detail.profile.displayName || '—'}</dd>
                    </div>
                    <div>
                      <dt>Username</dt>
                      <dd>@{detail.profile.username || '—'}</dd>
                    </div>
                    <div>
                      <dt>Email</dt>
                      <dd>{detail.profile.email}</dd>
                    </div>
                    <div>
                      <dt>Role</dt>
                      <dd>
                        {detail.profile.isOwnerAccount
                          ? 'Owner'
                          : detail.profile.isStaffAccount
                            ? 'Staff'
                            : 'Reader'}
                      </dd>
                    </div>
                    <div>
                      <dt>Joined</dt>
                      <dd>{formatDate(detail.profile.createdAt)}</dd>
                    </div>
                    <div>
                      <dt>Last login</dt>
                      <dd>
                        {detail.profile.lastLogin
                          ? formatDateTime(detail.profile.lastLogin)
                          : 'Never'}
                      </dd>
                    </div>
                    {detail.profile.isBanned && (
                      <div>
                        <dt>Status</dt>
                        <dd>Suspended {formatDate(detail.profile.bannedAt)}</dd>
                      </div>
                    )}
                  </dl>
                  {detail.profile.isBanned && (
                    <p className="studio-moderation-banner" role="status">
                      Suspended {formatDate(detail.profile.bannedAt)}.
                      {detail.profile.bannedReason
                        ? ` Reason: ${detail.profile.bannedReason}`
                        : ''}
                      {' '}The reader sees: <q>{SUSPENSION_MESSAGE}</q>
                    </p>
                  )}
                </div>

                <div className="studio-account-panel-section">
                  <h3>Pass</h3>
                  {detail.pass ? (
                    <dl className="studio-account-facts">
                      <div>
                        <dt>Plan</dt>
                        <dd>{detail.pass.planName || 'Pass'}</dd>
                      </div>
                      <div>
                        <dt>Status</dt>
                        <dd>{detail.pass.isActive ? 'Active' : detail.pass.status}</dd>
                      </div>
                      <div>
                        <dt>Started</dt>
                        <dd>{formatDate(detail.pass.startedAt)}</dd>
                      </div>
                      <div>
                        <dt>Expires</dt>
                        <dd>{formatDate(detail.pass.expiresAt)}</dd>
                      </div>
                      <div>
                        <dt>Type</dt>
                        <dd>{detail.pass.isComplimentary ? 'Complimentary' : 'Paid'}</dd>
                      </div>
                    </dl>
                  ) : (
                    <p>No membership pass is recorded for this account.</p>
                  )}
                </div>

                <div className="studio-account-panel-section">
                  <h3>Stats</h3>
                  <div className="studio-account-stats">
                    <div className="studio-account-stat">
                      <span>Articles bought</span>
                      <strong>{detail.stats.articlesBought}</strong>
                    </div>
                    <div className="studio-account-stat">
                      <span>Total spent</span>
                      <strong>
                        {detail.stats.currency} {Number(detail.stats.totalSpent).toLocaleString('en-KE')}
                      </strong>
                    </div>
                    <div className="studio-account-stat">
                      <span>Orders</span>
                      <strong>{detail.stats.orders}</strong>
                    </div>
                    <div className="studio-account-stat">
                      <span>Tickets</span>
                      <strong>{detail.stats.tickets}</strong>
                    </div>
                  </div>
                </div>

                <div className="studio-account-panel-section">
                  <h3>Private owner note</h3>
                  <FormField label="Private owner note">
                    <textarea
                      className="studio-form-control studio-form-textarea"
                      onChange={(event) => setNote(event.target.value)}
                      placeholder="Only owners can see this note"
                      rows={3}
                      value={note}
                    />
                  </FormField>
                  <div className="studio-account-action-row">
                    <Button disabled={panelBusy} onClick={() => void saveNote()} type="button" variant="secondary">
                      Save note
                    </Button>
                  </div>
                </div>

                <div className="studio-account-panel-section">
                  <h3>Recent account activity</h3>
                  {detail.recentAudit.length > 0 ? (
                    <ul className="studio-account-audit-list">
                      {detail.recentAudit.map((entry) => (
                        <li key={entry.id}>
                          <strong>{entry.actionLabel}</strong>
                          <span>{entry.reason || 'No reason given'}</span>
                          <small>
                            {formatDateTime(entry.createdAt)} ·{' '}
                            {entry.actorUsername ? `@${entry.actorUsername}` : entry.actorEmail || 'Owner'}
                          </small>
                        </li>
                      ))}
                    </ul>
                  ) : (
                    <p>No account activity is recorded yet.</p>
                  )}
                </div>

                <div className="studio-account-panel-section">
                  <h3>Actions</h3>
                  {detail.profile.isSelf && (
                    <p>You cannot suspend or revoke your own account.</p>
                  )}
                  {detail.profile.isStaffAccount && !detail.profile.isSelf && (
                    <p>Staff accounts must be demoted first. Owner and staff accounts cannot be suspended or given reader passes.</p>
                  )}

                  <div className="studio-account-action-group">
                    <h4>Membership</h4>
                    {!detail.profile.isStaffAccount && (
                      <>
                        <div className="studio-account-inline-form">
                          <FormField label="Days (optional)">
                            <Input
                              aria-label="Complimentary pass days"
                              inputMode="numeric"
                              min={1}
                              onChange={(event) => setGrantDays(event.target.value)}
                              placeholder="Plan default"
                              type="number"
                              value={grantDays}
                            />
                          </FormField>
                          <Button
                            disabled={panelBusy}
                            onClick={() => void grantPass()}
                            type="button"
                            variant="secondary"
                          >
                            Grant a complimentary pass
                          </Button>
                        </div>
                        {detail.pass?.isActive && (
                          <div className="studio-account-inline-form">
                            <FormField label="Extend by days">
                              <Input
                                aria-label="Extend pass days"
                                inputMode="numeric"
                                min={1}
                                onChange={(event) => setExtendDays(event.target.value)}
                                type="number"
                                value={extendDays}
                              />
                            </FormField>
                            <Button
                              disabled={panelBusy}
                              onClick={() => void extendPass()}
                              type="button"
                              variant="secondary"
                            >
                              Extend pass
                            </Button>
                          </div>
                        )}
                      </>
                    )}
                    {detail.pass?.isActive && !detail.profile.isStaffAccount && (
                      <div className="studio-account-action-row">
                        <Button
                          onClick={() => openModeration('revoke')}
                          type="button"
                          variant="danger"
                        >
                          Revoke membership
                        </Button>
                      </div>
                    )}
                  </div>

                  <div className="studio-account-action-group">
                    <h4>Rewards</h4>
                    <div className="studio-account-action-row">
                      <Link
                        className="studio-form-button is-secondary"
                        to={`/studio/rewards?reward=${encodeURIComponent(
                          detail.profile.username || detail.profile.email,
                        )}`}
                      >
                        <Gift aria-hidden="true" size={15} /> Reward this reader
                      </Link>
                    </div>
                  </div>

                  <div className="studio-account-action-group">
                    <h4>Account</h4>
                    <div className="studio-account-action-row">
                      {!detail.profile.isBanned &&
                        !detail.profile.isSelf &&
                        !detail.profile.isStaffAccount && (
                          <Button
                            onClick={() => openModeration('ban')}
                            type="button"
                            variant="danger"
                          >
                            Ban account
                          </Button>
                        )}
                      {detail.profile.isBanned && (
                        <Button
                          onClick={() => openModeration('unban')}
                          type="button"
                          variant="primary"
                        >
                          Unban account
                        </Button>
                      )}
                      <Link
                        className="studio-form-button is-secondary"
                        to={`/studio/transactions?search=${encodeURIComponent(detail.profile.email)}`}
                      >
                        <CreditCard aria-hidden="true" size={15} /> Open in Payments
                      </Link>
                    </div>
                  </div>
                </div>
              </>
            )}
          </div>
        </div>
      )}

      {moderationAction && detail && (
        <div className="studio-moderation-backdrop">
          <div
            aria-labelledby="studio-moderation-dialog-title"
            aria-modal="true"
            className="studio-moderation-dialog"
            ref={moderationDialogRef}
            role="dialog"
          >
            <h3 id="studio-moderation-dialog-title">
              {moderationAction === 'revoke'
                ? 'Revoke membership?'
                : moderationAction === 'ban'
                  ? 'Ban this account?'
                  : 'Unban this account?'}
            </h3>
            <p>
              <strong>
                {detail.profile.username
                  ? `@${detail.profile.username}`
                  : detail.profile.displayName || detail.profile.email}
              </strong>
            </p>
            <p>{moderationConsequence}</p>
            <label htmlFor="studio-moderation-reason">
              Reason (optional)
              <textarea
                id="studio-moderation-reason"
                onChange={(event) => setModerationReason(event.target.value)}
                ref={moderationReasonRef}
                rows={3}
                value={moderationReason}
              />
            </label>
            <label htmlFor="studio-moderation-password">
              Your password
              <input
                autoComplete="current-password"
                id="studio-moderation-password"
                onChange={(event) => setModerationPassword(event.target.value)}
                placeholder="Confirm with your password"
                ref={moderationPasswordRef}
                type="password"
                value={moderationPassword}
              />
            </label>
            <p className="studio-moderation-hint">
              Your password confirms this change and stays valid for 10 minutes.
            </p>
            {moderationError && (
              <p className="studio-membership-error" role="alert">
                {moderationError}
              </p>
            )}
            <div className="studio-moderation-actions">
              <button
                className="studio-membership-secondary"
                onClick={() => setModerationAction('')}
                type="button"
              >
                Cancel
              </button>
              <button
                className="studio-membership-primary"
                disabled={moderationBusy}
                onClick={() => void submitModeration()}
                type="button"
              >
                {moderationBusy ? 'Saving…' : 'Confirm'}
              </button>
            </div>
          </div>
        </div>
      )}
    </section>
  )
}

export default StudioReadersPage
