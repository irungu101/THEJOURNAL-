import { ArrowLeft, ArrowRight, Gift, Search } from 'lucide-react'
import { useContext, useEffect, useRef, useState } from 'react'
import type { FormEvent } from 'react'
import { Link, useParams } from 'react-router-dom'
import { ApiError, getJson } from '../features/auth/apiClient'
import { AuthContext } from '../features/auth/auth-context'
import { useCreatorPlans } from '../features/memberships/membershipQueries'
import { studioApi } from '../features/studio/studioApi'
import {
  formatMembershipAmount,
  formatMembershipDate,
  membershipStatusLabel,
} from '../features/memberships/membershipUtils'
import {
  useStudioReaders,
  useStudioReader,
  useStudioReaderMemberships,
  useStudioReaderPurchases,
  useStudioReaderTransactions,
  useStudioReaderEntitlements,
} from '../features/studio/studioQueries'
import type { StudioReader, StudioReaderStatus } from '../features/studio/studioTypes'
import './StudioReaders.css'

const pageSize = 20
const SUSPENSION_MESSAGE =
  'This account has been suspended. Contact us if you think this is a mistake.'

function errorText(error: unknown) {
  return error instanceof ApiError
    ? error.message
    : 'Reader information is temporarily unavailable.'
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
  const pages = Math.max(1, Math.ceil(count / pageSize))
  if (pages <= 1) return null

  return (
    <nav aria-label="Reader pages" className="studio-reader-pagination">
      <button
        disabled={page <= 1}
        onClick={() => onChange(page - 1)}
        type="button"
      >
        <ArrowLeft aria-hidden="true" size={14} /> Previous
      </button>
      <span>Page {page} of {pages}</span>
      <button
        disabled={page >= pages}
        onClick={() => onChange(page + 1)}
        type="button"
      >
        Next <ArrowRight aria-hidden="true" size={14} />
      </button>
    </nav>
  )
}

function ReaderIdentity({ reader }: { reader: StudioReader }) {
  return (
    <span className="studio-reader-identity">
      <strong>
        {reader.displayName || 'Reader'}
        {reader.isBanned && (
          <span className="studio-reader-banned-badge">Suspended</span>
        )}
      </strong>
      <small>{reader.email}</small>
    </span>
  )
}

function StudioReadersPage() {
  const [searchInput, setSearchInput] = useState('')
  const [search, setSearch] = useState('')
  const [status, setStatus] = useState<StudioReaderStatus>('')
  const [type, setType] = useState<'' | 'reader' | 'member'>('')
  const [page, setPage] = useState(1)
  const readersQuery = useStudioReaders({
    search,
    status,
    type: type || undefined,
    page,
    pageSize,
  })

  function submitSearch(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setSearch(searchInput.trim())
    setPage(1)
  }

  function changeStatus(value: StudioReaderStatus) {
    setStatus(value)
    setPage(1)
  }

  return (
    <section aria-labelledby="studio-page-title" className="studio-section-page studio-readers-page">
      <header className="studio-page-heading">
        <span className="studio-eyebrow">Reader relationships</span>
        <h1 id="studio-page-title">Readers</h1>
        <p>Find reader accounts and review their membership, purchase, payment, and access history.</p>
      </header>

      <div className="studio-reader-controls">
        <form className="studio-reader-search" onSubmit={submitSearch}>
          <label htmlFor="studio-reader-search">Search readers</label>
          <div>
            <input
              autoComplete="off"
              id="studio-reader-search"
              onChange={(event) => setSearchInput(event.target.value)}
              placeholder="Name or email"
              type="search"
              value={searchInput}
            />
            <button aria-label="Search readers" type="submit">
              <Search aria-hidden="true" size={16} />
            </button>
          </div>
        </form>
        <label className="studio-reader-status-filter" htmlFor="studio-reader-status">
          Account status
          <select
            id="studio-reader-status"
            onChange={(event) => changeStatus(event.target.value as StudioReaderStatus)}
            value={status}
          >
            <option value="">All readers</option>
            <option value="active">Active</option>
            <option value="inactive">Inactive</option>
            <option value="banned">Suspended</option>
          </select>
        </label>
        <label className="studio-reader-status-filter" htmlFor="studio-reader-type">
          Account type
          <select
            id="studio-reader-type"
            onChange={(event) => {
              setType(event.target.value as '' | 'reader' | 'member')
              setPage(1)
            }}
            value={type}
          >
            <option value="">All accounts</option>
            <option value="member">Members</option>
            <option value="reader">Readers</option>
          </select>
        </label>
      </div>

      {readersQuery.isPending && (
        <p className="studio-reader-state" role="status">Loading readers…</p>
      )}
      {readersQuery.isError && (
        <div className="studio-reader-state studio-reader-error" role="alert">
          {errorText(readersQuery.error)}
          <button
            className="studio-membership-secondary"
            disabled={readersQuery.isFetching}
            onClick={() => void readersQuery.refetch()}
            type="button"
          >
            Try again
          </button>
        </div>
      )}
      {readersQuery.data && (
        <>
          <div className="studio-reader-result-count" aria-live="polite">
            {readersQuery.data.count.toLocaleString()} reader
            {readersQuery.data.count === 1 ? '' : 's'}
          </div>
          {readersQuery.data.results.length > 0 ? (
            <div className="studio-data-table-wrap">
              <table className="studio-data-table">
                <thead>
                  <tr>
                    <th scope="col">Reader</th>
                    <th scope="col">Joined</th>
                    <th scope="col">Type</th>
                    <th scope="col">Pass expiry</th>
                    <th scope="col">Articles bought</th>
                    <th scope="col"><span className="sr-only">Details</span></th>
                  </tr>
                </thead>
                <tbody>
                  {readersQuery.data.results.map((reader) => (
                    <tr key={reader.id}>
                      <td><ReaderIdentity reader={reader} /></td>
                      <td>{formatMembershipDate(reader.createdAt)}</td>
                      <td>
                        <span className={`studio-membership-status is-${reader.accountType === 'Member' ? 'active' : 'inactive'}`}>
                          {reader.accountType}
                        </span>
                      </td>
                      <td>{reader.passExpiresAt ? formatMembershipDate(reader.passExpiresAt) : '—'}</td>
                      <td>{reader.articlesBought}</td>
                      <td>
                        <Link
                          aria-label={`View ${reader.displayName || reader.email}`}
                          className="studio-reader-view-link"
                          to={`/studio/readers/${reader.id}`}
                        >
                          View <ArrowRight aria-hidden="true" size={14} />
                        </Link>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <div className="studio-reader-state">
              No readers match these filters.
            </div>
          )}
          <Pagination
            count={readersQuery.data.count}
            onChange={setPage}
            page={page}
          />
        </>
      )}
    </section>
  )
}

export default StudioReadersPage

const historyTabs = [
  { key: 'memberships', label: 'Memberships' },
  { key: 'purchases', label: 'Article purchases' },
  { key: 'transactions', label: 'Transactions' },
  { key: 'entitlements', label: 'Entitlements' },
] as const

type ReaderHistoryTab = (typeof historyTabs)[number]['key']

interface ArticleOption {
  id: number
  title: string
}

function StudioReaderDetailPage({ readerId }: { readerId: number }) {
  const [tab, setTab] = useState<ReaderHistoryTab>('memberships')
  const [page, setPage] = useState(1)
  const readerQuery = useStudioReader(readerId)
  const memberships = useStudioReaderMemberships(readerId, page, tab === 'memberships')
  const purchases = useStudioReaderPurchases(readerId, page, tab === 'purchases')
  const transactions = useStudioReaderTransactions(readerId, page, tab === 'transactions')
  const entitlements = useStudioReaderEntitlements(readerId, page, tab === 'entitlements')
  const plansQuery = useCreatorPlans(true)
  const [articleOptions, setArticleOptions] = useState<ArticleOption[]>([])
  const [articlesLoaded, setArticlesLoaded] = useState(false)
  const [planId, setPlanId] = useState('')
  const [durationDays, setDurationDays] = useState('')
  const [articleId, setArticleId] = useState('')
  const [articleDays, setArticleDays] = useState('')
  const [note, setNote] = useState('')
  const [noteLoaded, setNoteLoaded] = useState(false)
  const [giftError, setGiftError] = useState('')
  const [giftNotice, setGiftNotice] = useState('')
  const [giftBusy, setGiftBusy] = useState(false)
  const auth = useContext(AuthContext)
  const user = auth?.user
  const isOwner = Boolean(user && (user.isPlatformOwner || user.isPrimaryOwner))
  const [moderationDialog, setModerationDialog] = useState<
    '' | 'revoke' | 'ban' | 'unban'
  >('')
  const [moderationReason, setModerationReason] = useState('')
  const [moderationError, setModerationError] = useState('')
  const [moderationNotice, setModerationNotice] = useState('')
  const [moderationBusy, setModerationBusy] = useState(false)
  const moderationDialogRef = useRef<HTMLDivElement>(null)
  const moderationReasonRef = useRef<HTMLTextAreaElement>(null)

  useEffect(() => {
    if (!moderationDialog) return
    const previousFocus = document.activeElement as HTMLElement | null
    moderationReasonRef.current?.focus()
    function onKeyDown(event: KeyboardEvent) {
      if (event.key === 'Escape') {
        event.preventDefault()
        setModerationDialog('')
        return
      }
      if (event.key !== 'Tab') return
      const dialog = moderationDialogRef.current
      if (!dialog) return
      const focusable = Array.from(
        dialog.querySelectorAll<HTMLElement>(
          'button:not([disabled]), textarea:not([disabled]), input:not([disabled]), select:not([disabled]), a[href], [tabindex]:not([tabindex="-1"])',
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
  }, [moderationDialog])
  const queries = { memberships, purchases, transactions, entitlements }
  const activeQuery = queries[tab]

  useEffect(() => {
    if (!noteLoaded && readerQuery.data) {
      setNoteLoaded(true)
      setNote(readerQuery.data.ownerNote || '')
    }
  }, [noteLoaded, readerQuery.data])

  useEffect(() => {
    if (articlesLoaded) return
    setArticlesLoaded(true)
    void getJson<{ results: Array<{ id: number; title: string }> }>(
      '/creator/articles/?page_size=100',
    )
      .then((data) =>
        setArticleOptions(data.results.map((item) => ({ id: item.id, title: item.title }))),
      )
      .catch(() => setArticleOptions([]))
  }, [articlesLoaded])

  function selectTab(nextTab: ReaderHistoryTab) {
    setTab(nextTab)
    setPage(1)
  }

  async function refreshAccess() {
    await Promise.all([readerQuery.refetch(), memberships.refetch(), purchases.refetch()])
  }

  async function saveNote() {
    setGiftError('')
    try {
      await studioApi.updateReaderNote(readerId, note)
      setGiftNotice('Private note saved.')
      await readerQuery.refetch()
    } catch (noteError) {
      setGiftError(errorText(noteError))
    }
  }

  async function grantPass() {
    setGiftError('')
    setGiftNotice('')
    setGiftBusy(true)
    try {
      const payload: { plan_id?: number; duration_days?: number } = {}
      if (planId) payload.plan_id = Number(planId)
      if (durationDays.trim()) payload.duration_days = Number(durationDays)
      await studioApi.grantComplimentaryMembership(readerId, payload)
      setGiftNotice('Complimentary pass granted. No payment is recorded.')
      setDurationDays('')
      await refreshAccess()
    } catch (grantError) {
      setGiftError(errorText(grantError))
    } finally {
      setGiftBusy(false)
    }
  }

  async function grantArticle() {
    if (!articleId) {
      setGiftError('Choose an article to grant.')
      return
    }
    setGiftError('')
    setGiftNotice('')
    setGiftBusy(true)
    try {
      const payload: { article_id: number; duration_days?: number } = {
        article_id: Number(articleId),
      }
      if (articleDays.trim()) payload.duration_days = Number(articleDays)
      await studioApi.grantComplimentaryArticle(readerId, payload)
      setGiftNotice('Complimentary article access granted. No payment is recorded.')
      setArticleDays('')
      await refreshAccess()
    } catch (grantError) {
      setGiftError(errorText(grantError))
    } finally {
      setGiftBusy(false)
    }
  }

  function openModerationDialog(kind: 'revoke' | 'ban' | 'unban') {
    setModerationDialog(kind)
    setModerationReason('')
    setModerationError('')
    setModerationNotice('')
  }

  async function submitModeration() {
    if (!moderationDialog) return
    if (moderationDialog === 'ban' && !moderationReason.trim()) {
      setModerationError('Enter a reason for suspending this account.')
      return
    }
    setModerationBusy(true)
    setModerationError('')
    setModerationNotice('')
    try {
      if (moderationDialog === 'revoke') {
        await studioApi.revokeMembership(readerId, {
          reason: moderationReason.trim(),
        })
        setModerationNotice('Membership revoked. The reader has been notified.')
      } else if (moderationDialog === 'ban') {
        await studioApi.banReader(readerId, moderationReason.trim())
        setModerationNotice('Account suspended. Existing sessions have been ended.')
      } else {
        await studioApi.unbanReader(readerId, moderationReason.trim())
        setModerationNotice('Account restored.')
      }
      setModerationDialog('')
      setModerationReason('')
      await Promise.all([
        readerQuery.refetch(),
        memberships.refetch(),
        entitlements.refetch(),
      ])
    } catch (caught) {
      setModerationError(errorText(caught))
    } finally {
      setModerationBusy(false)
    }
  }

  async function revokeAccess(payload: { membership_id?: number; purchase_id?: number }) {
    if (!window.confirm('Revoke this complimentary access?')) return
    setGiftError('')
    try {
      await studioApi.revokeComplimentary(readerId, payload)
      setGiftNotice('Complimentary access revoked.')
      await refreshAccess()
    } catch (revokeError) {
      setGiftError(errorText(revokeError))
    }
  }

  return (
    <section aria-labelledby="studio-reader-detail-title" className="studio-section-page studio-readers-page">
      <Link className="studio-reader-back-link" to="/studio/readers">
        <ArrowLeft aria-hidden="true" size={15} /> All readers
      </Link>
      <header className="studio-page-heading">
        <span className="studio-eyebrow">Reader account</span>
        <h1 id="studio-reader-detail-title">
          {readerQuery.data?.displayName || readerQuery.data?.email || 'Reader history'}
        </h1>
        <p>Financial references and private provider metadata are not displayed here.</p>
      </header>

      {readerQuery.isPending && <p className="studio-reader-state" role="status">Loading reader account…</p>}
      {readerQuery.isError && <p className="studio-reader-state studio-reader-error" role="alert">{errorText(readerQuery.error)}</p>}
      {readerQuery.data && (
        <div className="studio-reader-profile">
          <strong>
            {readerQuery.data.displayName || 'Reader'}
            {readerQuery.data.isBanned && (
              <span className="studio-reader-banned-badge">Suspended</span>
            )}
          </strong>
          <span>{readerQuery.data.email}</span>
          <small>
            {readerQuery.data.isBanned
              ? 'Suspended account'
              : readerQuery.data.isActive
                ? 'Active account'
                : 'Inactive account'}
            {' · Joined '}
            {formatMembershipDate(readerQuery.data.createdAt)}
          </small>
          {readerQuery.data.isBanned && (
            <p className="studio-moderation-banner" role="status">
              Suspended {formatMembershipDate(readerQuery.data.bannedAt)}.
              {readerQuery.data.bannedReason
                ? ` Reason: ${readerQuery.data.bannedReason}`
                : ''}
            </p>
          )}
        </div>
      )}

      {isOwner && readerQuery.data && (
        <section
          aria-labelledby="studio-moderation-title"
          className="studio-complimentary studio-moderation"
        >
          <h2 id="studio-moderation-title">Account moderation</h2>
          <p>
            Owner actions only. A suspended reader sees:{' '}
            <q>{SUSPENSION_MESSAGE}</q>
          </p>
          {moderationNotice && (
            <p className="studio-membership-notice" role="status">
              {moderationNotice}
            </p>
          )}
          {moderationError && !moderationDialog && (
            <p className="studio-membership-error" role="alert">
              {moderationError}
            </p>
          )}
          <div className="studio-moderation-actions">
            {!readerQuery.data.isBanned && (
              <>
                <button
                  className="studio-membership-secondary"
                  onClick={() => openModerationDialog('revoke')}
                  type="button"
                >
                  Revoke membership
                </button>
                <button
                  className="studio-membership-secondary studio-moderation-danger"
                  onClick={() => openModerationDialog('ban')}
                  type="button"
                >
                  Ban account
                </button>
              </>
            )}
            {readerQuery.data.isBanned && (
              <button
                className="studio-membership-primary"
                onClick={() => openModerationDialog('unban')}
                type="button"
              >
                Unban account
              </button>
            )}
          </div>
          {moderationDialog && (
            <div className="studio-moderation-backdrop">
              <div
                aria-labelledby="studio-moderation-dialog-title"
                aria-modal="true"
                className="studio-moderation-dialog"
                ref={moderationDialogRef}
                role="dialog"
              >
                <h3 id="studio-moderation-dialog-title">
                  {moderationDialog === 'revoke'
                    ? 'Revoke membership?'
                    : moderationDialog === 'ban'
                      ? 'Ban this account?'
                      : 'Unban this account?'}
                </h3>
                <p>
                  {moderationDialog === 'revoke'
                    ? 'This ends the active pass immediately and keeps it in history as revoked. No refund is implied.'
                    : moderationDialog === 'ban'
                      ? 'The reader cannot log in, is removed from the community, and cannot start payments.'
                      : 'The reader can log in and use their account again.'}
                </p>
                <label htmlFor="studio-moderation-reason">
                  {moderationDialog === 'ban'
                    ? 'Reason'
                    : 'Reason (optional)'}
                  <textarea
                    id="studio-moderation-reason"
                    onChange={(event) => setModerationReason(event.target.value)}
                    ref={moderationReasonRef}
                    rows={3}
                    value={moderationReason}
                  />
                </label>
                {moderationError && (
                  <p className="studio-membership-error" role="alert">
                    {moderationError}
                  </p>
                )}
                <div className="studio-moderation-actions">
                  <button
                    className="studio-membership-secondary"
                    onClick={() => setModerationDialog('')}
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
      )}

      <section className="studio-complimentary" aria-labelledby="studio-complimentary-title">
        <h2 id="studio-complimentary-title">
          <Gift aria-hidden="true" size={16} /> Complimentary access (demo)
        </h2>
        <p>Grant free access for demos. These grants never go through Paystack and never count toward earnings.</p>
        {giftNotice && <p className="studio-membership-notice" role="status">{giftNotice}</p>}
        {giftError && <p className="studio-membership-error" role="alert">{giftError}</p>}
        <div className="studio-complimentary-grid">
          <div className="studio-complimentary-card">
            <h3>Membership pass</h3>
            <label>
              Plan
              <select onChange={(event) => setPlanId(event.target.value)} value={planId}>
                <option value="">Default active plan</option>
                {(plansQuery.data ?? []).filter((plan) => plan.isActive).map((plan) => (
                  <option key={plan.id} value={plan.id}>{plan.name}</option>
                ))}
              </select>
            </label>
            <label>
              Days (optional)
              <input
                inputMode="numeric"
                min={1}
                onChange={(event) => setDurationDays(event.target.value)}
                placeholder="Plan default"
                type="number"
                value={durationDays}
              />
            </label>
            <button
              className="studio-membership-primary"
              disabled={giftBusy}
              onClick={() => void grantPass()}
              type="button"
            >
              Grant complimentary pass
            </button>
          </div>
          <div className="studio-complimentary-card">
            <h3>Single article</h3>
            <label>
              Article
              <select onChange={(event) => setArticleId(event.target.value)} value={articleId}>
                <option value="">Choose an article</option>
                {articleOptions.map((article) => (
                  <option key={article.id} value={article.id}>{article.title}</option>
                ))}
              </select>
            </label>
            <label>
              Days (blank = lifetime)
              <input
                inputMode="numeric"
                min={1}
                onChange={(event) => setArticleDays(event.target.value)}
                placeholder="Lifetime"
                type="number"
                value={articleDays}
              />
            </label>
            <button
              className="studio-membership-primary"
              disabled={giftBusy}
              onClick={() => void grantArticle()}
              type="button"
            >
              Grant article access
            </button>
          </div>
          <div className="studio-complimentary-card">
            <h3>Private owner note</h3>
            <label>
              <span className="sr-only">Private owner note</span>
              <textarea
                onChange={(event) => setNote(event.target.value)}
                placeholder="Only owners can see this note"
                rows={4}
                value={note}
              />
            </label>
            <button className="studio-membership-secondary" onClick={() => void saveNote()} type="button">
              Save note
            </button>
          </div>
        </div>
      </section>

      <nav aria-label="Reader history categories" className="studio-reader-tabs">
        {historyTabs.map(({ key, label }) => (
          <button
            aria-current={tab === key ? 'page' : undefined}
            className={tab === key ? 'is-selected' : ''}
            key={key}
            onClick={() => selectTab(key)}
            type="button"
          >
            {label}
          </button>
        ))}
      </nav>

      {activeQuery.isPending && <p className="studio-reader-state" role="status">Loading {tab}…</p>}
      {activeQuery.isError && (
        <div className="studio-reader-state studio-reader-error" role="alert">
          {errorText(activeQuery.error)}
          <button
            className="studio-membership-secondary"
            disabled={activeQuery.isFetching}
            onClick={() => void activeQuery.refetch()}
            type="button"
          >
            Try again
          </button>
        </div>
      )}

      {tab === 'memberships' && memberships.data && (
        <div className="studio-reader-history-list">
          {memberships.data.results.length ? memberships.data.results.map((item) => (
            <article className="studio-reader-history-card" key={item.id}>
              <div>
                <strong>{item.planName}</strong>
                {item.isComplimentary && <span className="community-creator-badge">Complimentary</span>}
                <small>{item.billingInterval} · Added {formatMembershipDate(item.createdAt)}</small>
                <small>Period: {formatMembershipDate(item.periodStart)} – {formatMembershipDate(item.periodEnd)}</small>
                {item.status === 'REVOKED' && item.revokeReason && (
                  <small>Revoked: {item.revokeReason}</small>
                )}
              </div>
              <span className="studio-reader-history-value">
                <span className={`studio-membership-status is-${item.status.toLowerCase()}`}>
                  {membershipStatusLabel(item.status)}
                </span>
                {item.isComplimentary && (
                  <button
                    className="studio-membership-secondary"
                    onClick={() => void revokeAccess({ membership_id: item.id })}
                    type="button"
                  >
                    Revoke
                  </button>
                )}
              </span>
            </article>
          )) : <p className="studio-reader-state">No membership history is recorded.</p>}
          <Pagination count={memberships.data.count} onChange={setPage} page={page} />
        </div>
      )}

      {tab === 'purchases' && purchases.data && (
        <div className="studio-reader-history-list">
          {purchases.data.results.length ? purchases.data.results.map((item) => (
            <article className="studio-reader-history-card" key={item.id}>
              <div>
                <strong>{item.articleTitle}</strong>
                {item.isComplimentary && <span className="community-creator-badge">Complimentary</span>}
                <small>Purchase date: {formatMembershipDate(item.purchasedAt)} · {item.expiresAt ? `Expires ${formatMembershipDate(item.expiresAt)}` : 'Lifetime'}</small>
              </div>
              <span className="studio-reader-history-value">
                <strong>{item.isComplimentary ? 'Complimentary' : formatMembershipAmount(item.amount, item.currency)}</strong>
                <span className={`studio-membership-status is-${item.status.toLowerCase()}`}>
                  {membershipStatusLabel(item.status)}
                </span>
                {item.isComplimentary && item.status === 'SUCCESSFUL' && (
                  <button
                    className="studio-membership-secondary"
                    onClick={() => void revokeAccess({ purchase_id: item.id })}
                    type="button"
                  >
                    Revoke
                  </button>
                )}
              </span>
            </article>
          )) : <p className="studio-reader-state">No article purchases are recorded.</p>}
          <Pagination count={purchases.data.count} onChange={setPage} page={page} />
        </div>
      )}

      {tab === 'transactions' && transactions.data && (
        <div className="studio-reader-history-list">
          {transactions.data.results.length ? transactions.data.results.map((item) => (
            <article className="studio-reader-history-card" key={item.id}>
              <div>
                <strong>{item.relatedMembershipPlan || membershipStatusLabel(item.transactionType)}</strong>
                <small>Reference: {item.internalReference}</small>
                <small>Created: {formatMembershipDate(item.createdAt)}</small>
              </div>
              <span className="studio-reader-history-value">
                <strong>{formatMembershipAmount(item.amount, item.currency)}</strong>
                <span className={`studio-membership-status is-${item.status.toLowerCase()}`}>
                  {membershipStatusLabel(item.status)}
                </span>
              </span>
            </article>
          )) : <p className="studio-reader-state">No payment transactions are recorded.</p>}
          <Pagination count={transactions.data.count} onChange={setPage} page={page} />
        </div>
      )}

      {tab === 'entitlements' && entitlements.data && (
        <div className="studio-reader-history-list">
          {entitlements.data.results.length ? entitlements.data.results.map((item) => (
            <article className="studio-reader-history-card" key={item.id}>
              <div>
                <strong>{membershipStatusLabel(item.kind)} access</strong>
                <small>From {formatMembershipDate(item.startsAt)} to {formatMembershipDate(item.endsAt)}</small>
              </div>
              <span className={`studio-membership-status is-${item.isActiveAt ? 'active' : item.status.toLowerCase()}`}>
                {item.isActiveAt ? 'Currently active' : membershipStatusLabel(item.status)}
              </span>
            </article>
          )) : <p className="studio-reader-state">No entitlements are recorded.</p>}
          <Pagination count={entitlements.data.count} onChange={setPage} page={page} />
        </div>
      )}
    </section>
  )
}

export { StudioReaderDetailPage }

export function StudioReaderDetailRoute() {
  const { readerId: rawReaderId } = useParams()
  const readerId = rawReaderId && /^\d+$/.test(rawReaderId)
    ? Number(rawReaderId)
    : undefined

  if (!readerId || !Number.isSafeInteger(readerId)) {
    return (
      <section aria-labelledby="studio-reader-detail-title" className="studio-section-page">
        <header className="studio-page-heading">
          <span className="studio-eyebrow">Reader account</span>
          <h1 id="studio-reader-detail-title">Reader not found</h1>
          <p>The requested reader account could not be identified.</p>
        </header>
        <Link className="studio-reader-back-link" to="/studio/readers">
          <ArrowLeft aria-hidden="true" size={15} /> All readers
        </Link>
      </section>
    )
  }

  return <StudioReaderDetailPage readerId={readerId} />
}
