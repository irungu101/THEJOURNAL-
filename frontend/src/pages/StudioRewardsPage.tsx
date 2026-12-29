import { Copy, History, Search, Sparkles, Ticket, Users } from 'lucide-react'
import { useCallback, useEffect, useState } from 'react'
import type { FormEvent } from 'react'
import {
  ActionBar,
  Button,
  FormField,
  FormSection,
  Input,
  RadioCards,
  Switch,
  Textarea,
} from '../components/ui/StudioForm'
import { StudioSuccessNotice } from '../components/ui/StudioSuccessNotice'
import type { StudioSuccessValue } from '../components/ui/StudioSuccessNotice'
import { ApiError } from '../features/auth/apiClient'
import { usePageMeta } from '../hooks/usePageMeta'
import { rewardStatusClass, rewardStatusLabel } from '../features/rewards/RewardsPanel'
import { rewardsApi } from '../features/rewards/rewardsApi'
import type {
  GiftCodeRow,
  OwnerReaderFilter,
  OwnerReaderRow,
  RewardHistoryItem,
  RewardStatus,
} from '../features/rewards/rewardsApi'
import { studioApi } from '../features/studio/studioApi'
import type { StudioReader } from '../features/studio/studioTypes'
import '../features/rewards/Rewards.css'

type TabId = 'readers' | 'reward' | 'codes' | 'history'
type RewardKind = 'PASS' | 'CREDITS'

interface RewardTarget {
  username: string
  displayName: string
  email: string
  daysSinceReward?: number | null
}

interface GrantHistoryRow extends RewardHistoryItem {
  status?: RewardStatus
  reason?: string
  granted_by?: string
  user_username?: string
  user_display_name?: string
  user_email?: string
}

const DAY_PRESETS = ['7', '30', '90'] as const
const CREDIT_PRESETS = ['1', '3', '5'] as const

const FILTERS: Array<[OwnerReaderFilter, string]> = [
  ['all', 'All'],
  ['not_rewarded', 'Not yet rewarded'],
  ['rewarded', 'Rewarded'],
  ['members_only', 'Members only'],
]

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

function memberLabel(member: { username?: string; displayName?: string; display_name?: string; email?: string }) {
  if (member.username) return `@${member.username}`
  return member.displayName || member.display_name || member.email || 'Reader'
}

function memberInitials(name: string) {
  const parts = name.replace(/^@/, '').trim().split(/[\s._-]+/).filter(Boolean)
  if (parts.length === 0) return '?'
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase()
  return `${parts[0][0]}${parts[1][0]}`.toUpperCase()
}

function targetKey(target: RewardTarget) {
  return target.username ? target.username.toLowerCase() : target.email.toLowerCase()
}

function daysAgoText(days: number) {
  if (days <= 0) return 'today'
  return `${days} day${days === 1 ? '' : 's'} ago`
}

function StudioRewardsPage() {
  usePageMeta('Rewards — Studio', 'Reward readers and manage gift codes.')
  const [tab, setTab] = useState<TabId>('readers')
  const [notice, setNotice] = useState<StudioSuccessValue | null>(null)
  const [error, setError] = useState('')
  const [saving, setSaving] = useState(false)

  // Readers overview
  const [readers, setReaders] = useState<OwnerReaderRow[]>([])
  const [readersLoading, setReadersLoading] = useState(true)
  const [readersError, setReadersError] = useState('')
  const [readerFilter, setReaderFilter] = useState<OwnerReaderFilter>('all')
  const [readerSearchInput, setReaderSearchInput] = useState('')
  const [readerSearch, setReaderSearch] = useState('')

  // Reward form
  const [kind, setKind] = useState<RewardKind>('PASS')
  const [dayPreset, setDayPreset] = useState<string>('30')
  const [customDays, setCustomDays] = useState('')
  const [creditPreset, setCreditPreset] = useState<string>('1')
  const [customCredits, setCustomCredits] = useState('')
  const [note, setNote] = useState('')
  const [targets, setTargets] = useState<RewardTarget[]>([])

  // Reader search (reward tab)
  const [searchQuery, setSearchQuery] = useState('')
  const [searchResults, setSearchResults] = useState<StudioReader[]>([])
  const [searching, setSearching] = useState(false)

  // Gift codes
  const [codeKind, setCodeKind] = useState<RewardKind>('PASS')
  const [codeDayPreset, setCodeDayPreset] = useState('30')
  const [codeCreditsPreset, setCodeCreditsPreset] = useState('1')
  const [codeCustomAmount, setCodeCustomAmount] = useState('')
  const [maxUses, setMaxUses] = useState('1')
  const [customCode, setCustomCode] = useState('')
  const [codeLabel, setCodeLabel] = useState('')
  const [codeExpiresAt, setCodeExpiresAt] = useState('')
  const [codes, setCodes] = useState<GiftCodeRow[]>([])

  // History
  const [history, setHistory] = useState<GrantHistoryRow[]>([])

  const loadReaders = useCallback(async () => {
    setReadersLoading(true)
    setReadersError('')
    try {
      const data = await rewardsApi.ownerReaders(readerFilter, readerSearch)
      setReaders(data.results)
    } catch (caught) {
      setReadersError(
        caught instanceof ApiError ? caught.message : 'Readers could not be loaded right now.',
      )
    } finally {
      setReadersLoading(false)
    }
  }, [readerFilter, readerSearch])

  const loadAll = useCallback(async () => {
    try {
      const [codeData, grantData] = await Promise.all([
        rewardsApi.ownerGiftCodes(),
        rewardsApi.ownerGrants(),
      ])
      setCodes(codeData.results)
      setHistory(grantData.results as unknown as GrantHistoryRow[])
    } catch {
      setError('Rewards could not be loaded right now. Please try again.')
    }
  }, [])

  useEffect(() => {
    void loadReaders()
  }, [loadReaders])

  // Preselect readers passed from Studio > Accounts (bulk or single Rewards action).
  const [preselectDone, setPreselectDone] = useState(false)
  useEffect(() => {
    if (preselectDone || readers.length === 0) return
    setPreselectDone(true)
    const params = new URLSearchParams(window.location.search)
    const raw = params.get('reward') || ''
    const names = raw
      .split(',')
      .map((value) => value.trim().replace(/^@/, '').toLowerCase())
      .filter(Boolean)
    if (names.length === 0) return
    const matched = readers.filter((row) =>
      names.includes(row.username.toLowerCase()),
    )
    if (matched.length === 0) return
    setTargets((current) => {
      const additions: RewardTarget[] = matched
        .filter(
          (row) =>
            !current.some(
              (item) =>
                targetKey(item) ===
                (row.username ? row.username.toLowerCase() : row.email.toLowerCase()),
            ),
        )
        .map((row) => ({
          username: row.username,
          displayName: row.display_name,
          email: row.email,
        }))
      return additions.length ? [...current, ...additions] : current
    })
    setTab('reward')
  }, [readers, preselectDone])

  useEffect(() => {
    void loadAll()
  }, [loadAll])

  useEffect(() => {
    const query = searchQuery.trim()
    if (!query) {
      setSearchResults([])
      return
    }
    let active = true
    setSearching(true)
    const timeout = window.setTimeout(() => {
      studioApi
        .getReaders({ search: query, pageSize: 6 })
        .then((page) => {
          if (active) setSearchResults(page.results)
        })
        .catch(() => {
          if (active) setSearchResults([])
        })
        .finally(() => {
          if (active) setSearching(false)
        })
    }, 300)
    return () => {
      active = false
      window.clearTimeout(timeout)
    }
  }, [searchQuery])

  const daysValue = dayPreset === 'custom' ? customDays : dayPreset
  const creditsValue = creditPreset === 'custom' ? customCredits : creditPreset
  const amountValue = kind === 'PASS' ? daysValue : creditsValue

  function recentDaysFor(target: { username?: string; email?: string }): number | null {
    const username = (target.username || '').replace(/^@/, '').toLowerCase()
    const email = (target.email || '').toLowerCase()
    const match = readers.find(
      (row) =>
        (username && row.username.toLowerCase() === username) ||
        (email && row.email.toLowerCase() === email),
    )
    if (!match || !match.rewarded || match.days_since_last_reward === null) return null
    return match.days_since_last_reward
  }

  function addTarget(target: RewardTarget, openRewardTab = false) {
    const enriched: RewardTarget = {
      ...target,
      daysSinceReward:
        target.daysSinceReward !== undefined ? target.daysSinceReward : recentDaysFor(target),
    }
    setTargets((current) =>
      current.some((item) => targetKey(item) === targetKey(enriched)) ? current : [...current, enriched],
    )
    setNotice(null)
    setError('')
    if (openRewardTab) setTab('reward')
  }

  function removeTarget(target: RewardTarget) {
    setTargets((current) => current.filter((item) => targetKey(item) !== targetKey(target)))
  }

  const recentTargets = targets.filter(
    (target) => target.daysSinceReward !== null && target.daysSinceReward !== undefined && target.daysSinceReward < 30,
  )

  async function submitGrant() {
    setError('')
    setNotice(null)
    if (targets.length === 0) {
      setError('Choose at least one reader to reward.')
      return
    }
    const amount = Number(amountValue)
    if (!Number.isFinite(amount) || amount < 1) {
      setError(kind === 'PASS' ? 'Enter the number of membership days.' : 'Enter the number of free articles.')
      return
    }
    setSaving(true)
    try {
      const usernames = targets
        .filter((item) => item.username)
        .map((item) => item.username.replace(/^@/, ''))
      const emails = targets.filter((item) => !item.username).map((item) => item.email)
      const payload: Record<string, unknown> = {
        kind,
        note: note.trim(),
        reason: note.trim(),
        ...(usernames.length ? { usernames } : {}),
        ...(emails.length ? { emails: emails.join(', ') } : {}),
      }
      if (kind === 'PASS') payload.days = amount
      else payload.credits = amount
      const result = await rewardsApi.grantReward(payload)
      const single = targets.length === 1 ? targets[0] : null
      const recipient = single
        ? single.username
          ? `@${single.username}`
          : single.displayName || single.email
        : `${result.results.length} reader${result.results.length === 1 ? '' : 's'}`
      setNotice({
        message: `Reward given to ${recipient}. It is already active and they were notified.`,
        detail:
          kind === 'PASS'
            ? `${amount} membership day${amount === 1 ? '' : 's'} added.`
            : `${amount} free article${amount === 1 ? '' : 's'} added.`,
        actions: [{ label: 'View history', onClick: () => setTab('history') }],
      })
      setTargets([])
      setNote('')
      await Promise.all([loadAll(), loadReaders()])
    } catch (caught) {
      setError(caught instanceof ApiError ? caught.message : 'The reward could not be given.')
    } finally {
      setSaving(false)
    }
  }

  const codeAmountValue =
    codeKind === 'PASS'
      ? codeDayPreset === 'custom'
        ? codeCustomAmount
        : codeDayPreset
      : codeCreditsPreset === 'custom'
        ? codeCustomAmount
        : codeCreditsPreset

  async function createCode() {
    setError('')
    setNotice(null)
    const amount = Number(codeAmountValue)
    if (!Number.isFinite(amount) || amount < 1) {
      setError(codeKind === 'PASS' ? 'Enter the number of membership days.' : 'Enter the number of free articles.')
      return
    }
    setSaving(true)
    try {
      const payload: Record<string, unknown> = {
        kind: codeKind,
        max_uses: Number(maxUses) || 1,
        label: codeLabel.trim(),
      }
      if (codeKind === 'PASS') payload.days = amount
      else payload.credits = amount
      if (customCode.trim()) payload.custom_code = customCode.trim()
      if (codeExpiresAt) payload.expires_at = new Date(codeExpiresAt).toISOString()
      const created = await rewardsApi.createGiftCode(payload)
      setNotice({
        message: `Gift code ${created.code} created.`,
        actions: [{ label: 'Create another', onClick: () => setNotice(null) }],
      })
      setCustomCode('')
      setCodeLabel('')
      setCodeExpiresAt('')
      await loadAll()
    } catch (caught) {
      setError(caught instanceof ApiError ? caught.message : 'The gift code could not be created.')
    } finally {
      setSaving(false)
    }
  }

  async function copyCode(code: string) {
    try {
      await navigator.clipboard.writeText(code)
      setNotice({ message: `Copied ${code}.` })
    } catch {
      setNotice({ message: `Copy this code: ${code}` })
    }
  }

  async function toggleCode(code: GiftCodeRow, active: boolean) {
    setError('')
    try {
      await rewardsApi.updateGiftCode(code.id, { is_active: active })
      setCodes((current) =>
        current.map((row) => (row.id === code.id ? { ...row, is_active: active } : row)),
      )
    } catch (caught) {
      setError(caught instanceof ApiError ? caught.message : 'The gift code could not be updated.')
    }
  }

  function submitReaderSearch(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setReaderSearch(readerSearchInput.trim())
  }

  return (
    <section aria-labelledby="studio-rewards-title" className="studio-section-page studio-rewards-page">
      <header className="studio-page-heading">
        <span className="studio-eyebrow">Rewards</span>
        <h1 id="studio-rewards-title">Rewards and gift codes</h1>
        <p>Give complimentary access to readers. Rewards apply at once and are never counted as revenue.</p>
      </header>

      <div className="studio-rewards-help">
        <h2>How rewards work</h2>
        <p>
          Choose a reader, the type of reward and the amount, then give it. Free membership days are
          added to the member&apos;s pass straight away and free-article credits appear in their balance
          at once, with a bell notification. Gift codes are the only thing the reader types in.
        </p>
      </div>

      <StudioSuccessNotice notice={notice} onDismiss={() => setNotice(null)} />
      {error && <p className="studio-form-error" role="alert">{error}</p>}

      <div className="studio-rewards-tabs" role="tablist" aria-label="Rewards sections">
        <button
          aria-selected={tab === 'readers'}
          className={`studio-rewards-tab${tab === 'readers' ? ' is-active' : ''}`}
          id="rewards-tab-readers"
          onClick={() => setTab('readers')}
          role="tab"
          type="button"
        >
          <Users aria-hidden="true" size={15} /> Readers
        </button>
        <button
          aria-selected={tab === 'reward'}
          className={`studio-rewards-tab${tab === 'reward' ? ' is-active' : ''}`}
          id="rewards-tab-reward"
          onClick={() => setTab('reward')}
          role="tab"
          type="button"
        >
          <Sparkles aria-hidden="true" size={15} /> Reward a reader
        </button>
        <button
          aria-selected={tab === 'codes'}
          className={`studio-rewards-tab${tab === 'codes' ? ' is-active' : ''}`}
          id="rewards-tab-codes"
          onClick={() => setTab('codes')}
          role="tab"
          type="button"
        >
          <Ticket aria-hidden="true" size={15} /> Gift codes
        </button>
        <button
          aria-selected={tab === 'history'}
          className={`studio-rewards-tab${tab === 'history' ? ' is-active' : ''}`}
          id="rewards-tab-history"
          onClick={() => setTab('history')}
          role="tab"
          type="button"
        >
          <History aria-hidden="true" size={15} /> History
        </button>
      </div>

      {tab === 'readers' && (
        <div aria-labelledby="rewards-tab-readers" className="studio-rewards-grid" role="tabpanel">
          <FormSection
            description="Who got rewarded, who has not, and how active each reader is."
            title="Who got rewarded"
          >
            <div className="studio-rewards-reader-controls">
              <form className="studio-community-search" onSubmit={submitReaderSearch}>
                <FormField label="Search readers">
                  <Input
                    aria-label="Search readers"
                    id="studio-rewards-reader-search"
                    onChange={(event) => setReaderSearchInput(event.target.value)}
                    placeholder="@username or name"
                    type="search"
                    value={readerSearchInput}
                  />
                </FormField>
                <Button aria-label="Search readers" type="submit" variant="secondary">
                  <Search aria-hidden="true" size={16} />
                </Button>
              </form>
              <div
                aria-label="Reader reward filters"
                className="studio-rewards-segmented"
                role="group"
              >
                {FILTERS.map(([key, label]) => (
                  <button
                    aria-pressed={readerFilter === key}
                    className={`community-preset${readerFilter === key ? ' is-active' : ''}`}
                    key={key}
                    onClick={() => setReaderFilter(key)}
                    type="button"
                  >
                    {label}
                  </button>
                ))}
              </div>
            </div>

            {readersError && <p className="studio-form-error" role="alert">{readersError}</p>}
            {readersLoading && <p className="studio-form-hint" role="status">Loading readers…</p>}
            {!readersLoading && !readersError && readers.length === 0 && (
              <p className="studio-form-hint">No readers match this view.</p>
            )}
            {!readersLoading && readers.length > 0 && (
              <ul aria-label="Readers" className="studio-rewards-readers">
                {readers.map((reader) => {
                  const handle = reader.username ? `@${reader.username}` : reader.display_name
                  const target: RewardTarget = {
                    username: reader.username || '',
                    displayName: reader.display_name,
                    email: reader.email,
                    daysSinceReward: reader.days_since_last_reward,
                  }
                  return (
                    <li className="studio-rewards-reader-card" key={reader.user_id}>
                      <div className="studio-rewards-member-head">
                        <span aria-hidden="true" className="studio-rewards-avatar">
                          {memberInitials(reader.username || reader.display_name)}
                        </span>
                        <div>
                          <strong>{handle}</strong>
                          <small>{reader.display_name}{reader.email ? ` · ${reader.email}` : ''}</small>
                        </div>
                      </div>
                      <div className="studio-rewards-reader-status">
                        <span className={reader.rewarded ? 'reward-status is-active' : 'reward-status is-not-yet'}>
                          {reader.rewarded ? 'Rewarded' : 'Not yet rewarded'}
                        </span>
                        {reader.rewarded && (
                          <small>
                            {reader.last_reward_label} · {formatDate(reader.last_reward_date)}
                          </small>
                        )}
                      </div>
                      {reader.recent_reward && reader.days_since_last_reward !== null && (
                        <p className="studio-rewards-warning" role="note">
                          Rewarded {daysAgoText(reader.days_since_last_reward)}: reward again?
                        </p>
                      )}
                      <dl className="studio-rewards-member-stats">
                        <div><dt>Messages</dt><dd>{reader.messages}</dd></div>
                        <div><dt>Articles bought</dt><dd>{reader.articles_bought}</dd></div>
                        <div>
                          <dt>Total spent</dt>
                          <dd>KES {Math.round(Number(reader.total_spent) || 0).toLocaleString('en-KE')}</dd>
                        </div>
                        <div><dt>Member since</dt><dd>{formatDate(reader.member_since)}</dd></div>
                      </dl>
                      <div className="studio-rewards-reader-action">
                        <Button
                          aria-label={`Reward ${handle}`}
                          onClick={() => addTarget(target, true)}
                          variant="secondary"
                        >
                          Reward
                        </Button>
                      </div>
                    </li>
                  )
                })}
              </ul>
            )}
          </FormSection>
        </div>
      )}

      {tab === 'reward' && (
        <div aria-labelledby="rewards-tab-reward" className="studio-rewards-grid" role="tabpanel">
          <FormSection
            description="Pick a reader, choose days or articles, set the amount and add an optional note."
            title="Reward a reader"
          >
            <div className="studio-form-grid">
              <FormField hint="Search by @username or name." label="Find a reader" wide>
                <div className="studio-rewards-search">
                  <Search aria-hidden="true" size={15} />
                  <Input
                    aria-label="Find a reader"
                    onChange={(event) => setSearchQuery(event.target.value)}
                    placeholder="@username or name"
                    type="search"
                    value={searchQuery}
                  />
                </div>
              </FormField>
              {searching && <p className="studio-form-hint">Searching…</p>}
              {!searching && searchQuery.trim() && searchResults.length === 0 && (
                <p className="studio-form-hint">No readers match that search.</p>
              )}
              {searchResults.length > 0 && (
                <ul className="studio-rewards-suggestions" aria-label="Reader search results">
                  {searchResults.map((reader) => {
                    const target: RewardTarget = {
                      username: reader.username || '',
                      displayName: reader.displayName,
                      email: reader.email,
                    }
                    return (
                      <li className="studio-rewards-suggestion-row" key={reader.id}>
                        <span aria-hidden="true" className="studio-rewards-avatar">
                          {memberInitials(target.username || reader.displayName)}
                        </span>
                        <span className="studio-rewards-suggestion-copy">
                          <strong>{target.username ? `@${target.username}` : reader.displayName}</strong>
                          <small>{reader.displayName}{reader.email ? ` · ${reader.email}` : ''}</small>
                        </span>
                        <Button className="studio-rewards-add-button" onClick={() => addTarget(target)} variant="secondary">
                          Add
                        </Button>
                      </li>
                    )
                  })}
                </ul>
              )}

              {targets.length > 0 && (
                <div className="studio-rewards-chips" aria-label="Selected readers">
                  {targets.map((target) => (
                    <button
                      className="studio-rewards-chip"
                      key={targetKey(target)}
                      onClick={() => removeTarget(target)}
                      type="button"
                    >
                      {memberLabel(target)} <span aria-hidden="true">×</span>
                    </button>
                  ))}
                </div>
              )}
              {recentTargets.map((target) => (
                <p className="studio-rewards-warning is-wide" key={`warn-${targetKey(target)}`} role="note">
                  {memberLabel(target)}: Rewarded {daysAgoText(target.daysSinceReward ?? 0)}: reward again?
                </p>
              ))}
              {targets.length === 0 && (
                <p className="studio-form-hint">
                  No readers chosen yet. Pick readers from the suggestions above or from the Readers tab.
                </p>
              )}

              <FormField label="Reward" wide>
                <RadioCards
                  className="studio-rewards-kind-cards"
                  legend="What to give"
                  name="reward-kind"
                  onChange={(value) => setKind(value)}
                  options={[
                    { value: 'PASS', label: 'Free membership days', description: 'Added to their pass right away' },
                    { value: 'CREDITS', label: 'Free articles', description: 'Added to their credit balance right away' },
                  ]}
                  value={kind}
                />
              </FormField>

              {kind === 'PASS' ? (
                <div className="studio-form-field is-wide">
                  <span className="studio-form-label">Membership days</span>
                  <div className="studio-rewards-presets" role="group" aria-label="Membership days">
                    {DAY_PRESETS.map((preset) => (
                      <button
                        aria-pressed={dayPreset === preset}
                        className={`studio-rewards-preset${dayPreset === preset ? ' is-active' : ''}`}
                        key={preset}
                        onClick={() => setDayPreset(preset)}
                        type="button"
                      >
                        {preset} days
                      </button>
                    ))}
                    <button
                      aria-pressed={dayPreset === 'custom'}
                      className={`studio-rewards-preset${dayPreset === 'custom' ? ' is-active' : ''}`}
                      onClick={() => setDayPreset('custom')}
                      type="button"
                    >
                      Custom
                    </button>
                  </div>
                  {dayPreset === 'custom' && (
                    <Input
                      aria-label="Custom membership days"
                      inputMode="numeric"
                      onChange={(event) => setCustomDays(event.target.value)}
                      placeholder="Number of days"
                      value={customDays}
                    />
                  )}
                </div>
              ) : (
                <div className="studio-form-field is-wide">
                  <span className="studio-form-label">Free articles</span>
                  <div className="studio-rewards-presets" role="group" aria-label="Free articles">
                    {CREDIT_PRESETS.map((preset) => (
                      <button
                        aria-pressed={creditPreset === preset}
                        className={`studio-rewards-preset${creditPreset === preset ? ' is-active' : ''}`}
                        key={preset}
                        onClick={() => setCreditPreset(preset)}
                        type="button"
                      >
                        {preset} article{preset === '1' ? '' : 's'}
                      </button>
                    ))}
                    <button
                      aria-pressed={creditPreset === 'custom'}
                      className={`studio-rewards-preset${creditPreset === 'custom' ? ' is-active' : ''}`}
                      onClick={() => setCreditPreset('custom')}
                      type="button"
                    >
                      Custom
                    </button>
                  </div>
                  {creditPreset === 'custom' && (
                    <Input
                      aria-label="Custom free articles"
                      inputMode="numeric"
                      onChange={(event) => setCustomCredits(event.target.value)}
                      placeholder="Number of articles"
                      value={customCredits}
                    />
                  )}
                </div>
              )}

              <FormField
                hint="Optional. The reader sees this with their reward."
                label="Note for the reader"
                wide
              >
                <Textarea
                  aria-label="Note for the reader"
                  onChange={(event) => setNote(event.target.value)}
                  placeholder="Why you are giving this reward"
                  rows={2}
                  value={note}
                />
              </FormField>
            </div>
            <ActionBar>
              <Button disabled={saving || targets.length === 0} loading={saving} onClick={() => void submitGrant()}>
                {saving ? 'Giving…' : 'Give reward'}
              </Button>
            </ActionBar>
          </FormSection>
        </div>
      )}

      {tab === 'codes' && (
        <div aria-labelledby="rewards-tab-codes" className="studio-rewards-grid" role="tabpanel">
          <FormSection
            description="Create a random code or type your own. Codes are not case-sensitive and each person can use a code once."
            title="Create a gift code"
          >
            <div className="studio-form-grid">
              <FormField label="Code type" wide>
                <RadioCards
                  legend="What the code gives"
                  name="code-kind"
                  onChange={(value) => setCodeKind(value)}
                  options={[
                    { value: 'PASS', label: 'Free membership days' },
                    { value: 'CREDITS', label: 'Free articles' },
                  ]}
                  value={codeKind}
                />
              </FormField>
              {codeKind === 'PASS' ? (
                <div className="studio-form-field is-wide">
                  <span className="studio-form-label">Membership days</span>
                  <div className="studio-rewards-presets" role="group" aria-label="Code membership days">
                    {DAY_PRESETS.map((preset) => (
                      <button
                        aria-pressed={codeDayPreset === preset}
                        className={`studio-rewards-preset${codeDayPreset === preset ? ' is-active' : ''}`}
                        key={preset}
                        onClick={() => setCodeDayPreset(preset)}
                        type="button"
                      >
                        {preset} days
                      </button>
                    ))}
                    <button
                      aria-pressed={codeDayPreset === 'custom'}
                      className={`studio-rewards-preset${codeDayPreset === 'custom' ? ' is-active' : ''}`}
                      onClick={() => setCodeDayPreset('custom')}
                      type="button"
                    >
                      Custom
                    </button>
                  </div>
                  {codeDayPreset === 'custom' && (
                    <Input
                      inputMode="numeric"
                      onChange={(event) => setCodeCustomAmount(event.target.value)}
                      placeholder="Number of days"
                      value={codeCustomAmount}
                    />
                  )}
                </div>
              ) : (
                <div className="studio-form-field is-wide">
                  <span className="studio-form-label">Free articles</span>
                  <div className="studio-rewards-presets" role="group" aria-label="Code free articles">
                    {CREDIT_PRESETS.map((preset) => (
                      <button
                        aria-pressed={codeCreditsPreset === preset}
                        className={`studio-rewards-preset${codeCreditsPreset === preset ? ' is-active' : ''}`}
                        key={preset}
                        onClick={() => setCodeCreditsPreset(preset)}
                        type="button"
                      >
                        {preset} article{preset === '1' ? '' : 's'}
                      </button>
                    ))}
                    <button
                      aria-pressed={codeCreditsPreset === 'custom'}
                      className={`studio-rewards-preset${codeCreditsPreset === 'custom' ? ' is-active' : ''}`}
                      onClick={() => setCodeCreditsPreset('custom')}
                      type="button"
                    >
                      Custom
                    </button>
                  </div>
                  {codeCreditsPreset === 'custom' && (
                    <Input
                      inputMode="numeric"
                      onChange={(event) => setCodeCustomAmount(event.target.value)}
                      placeholder="Number of articles"
                      value={codeCustomAmount}
                    />
                  )}
                </div>
              )}
              <FormField
                hint="Leave empty for a random code, or type your own such as THANKS2026."
                label="Custom code (optional)"
                wide
              >
                <Input
                  autoCapitalize="characters"
                  onChange={(event) => setCustomCode(event.target.value.toUpperCase())}
                  placeholder="THANKS2026"
                  value={customCode}
                />
              </FormField>
              <FormField label="How many people can use it">
                <Input
                  inputMode="numeric"
                  onChange={(event) => setMaxUses(event.target.value)}
                  value={maxUses}
                />
              </FormField>
              <FormField label="Label (optional)">
                <Input
                  onChange={(event) => setCodeLabel(event.target.value)}
                  placeholder="Launch thank you"
                  value={codeLabel}
                />
              </FormField>
              <FormField label="Expiry (optional)" wide>
                <Input
                  onChange={(event) => setCodeExpiresAt(event.target.value)}
                  type="datetime-local"
                  value={codeExpiresAt}
                />
              </FormField>
            </div>
            <ActionBar>
              <Button disabled={saving} loading={saving} onClick={() => void createCode()}>
                {saving ? 'Creating…' : 'Create code'}
              </Button>
            </ActionBar>
          </FormSection>

          <FormSection title="Your gift codes">
            {codes.length === 0 ? (
              <p className="studio-form-hint">No gift codes yet. Create one above.</p>
            ) : (
              <ul className="studio-gift-codes">
                {codes.map((code) => (
                  <li className="studio-gift-code" key={code.id}>
                    <div className="studio-gift-code-main">
                      <code>{code.code}</code>
                      <span>
                        {code.kind === 'PASS'
                          ? `${code.pass_days} days of membership`
                          : `${code.credits} free article${code.credits === 1 ? '' : 's'}`}
                        {code.label ? ` · ${code.label}` : ''}
                      </span>
                      <small>
                        Used {code.used_count} of {code.max_uses} · Expires {formatDate(code.expires_at)}
                      </small>
                    </div>
                    <div className="studio-gift-code-actions">
                      <Button onClick={() => void copyCode(code.code)} variant="secondary">
                        <Copy aria-hidden="true" size={14} /> Copy
                      </Button>
                      <Switch
                        checked={code.is_active}
                        label={code.is_active ? 'On' : 'Off'}
                        onChange={(checked) => void toggleCode(code, checked)}
                      />
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </FormSection>
        </div>
      )}

      {tab === 'history' && (
        <div aria-labelledby="rewards-tab-history" className="studio-rewards-grid" role="tabpanel">
          <FormSection
            description="Who received what, when, from whom, and why."
            title="Reward history"
          >
            {history.length === 0 ? (
              <p className="studio-form-hint">No rewards have been given yet.</p>
            ) : (
              <ul className="studio-rewards-history-list">
                {history.map((grant) => {
                  const status: RewardStatus =
                    grant.status || (grant.revoked_at ? 'REVOKED' : 'ACTIVE')
                  return (
                    <li className="studio-rewards-history-card" key={grant.id}>
                      <div className="studio-rewards-member-head">
                        <span aria-hidden="true" className="studio-rewards-avatar">
                          {memberInitials(grant.user_username || grant.user_display_name || grant.user_email || 'Reader')}
                        </span>
                        <div>
                          <strong>
                            {grant.user_username ? `@${grant.user_username}` : grant.user_display_name || grant.user_email}
                          </strong>
                          {grant.user_email && <small>{grant.user_email}</small>}
                        </div>
                        <span className={rewardStatusClass(status)}>{rewardStatusLabel(status)}</span>
                      </div>
                      <dl className="studio-rewards-member-stats">
                        <div>
                          <dt>Reward</dt>
                          <dd>
                            {grant.kind === 'PASS'
                              ? `${grant.pass_days ?? 0} membership day${grant.pass_days === 1 ? '' : 's'}`
                              : grant.kind === 'CREDITS'
                                ? `${grant.credits_granted} free article${grant.credits_granted === 1 ? '' : 's'}`
                                : 'Free article access'}
                          </dd>
                        </div>
                        <div><dt>When</dt><dd>{formatDateTime(grant.created_at)}</dd></div>
                        <div><dt>From</dt><dd>{grant.granted_by || '—'}</dd></div>
                        <div><dt>Why</dt><dd>{grant.reason || grant.note || '—'}</dd></div>
                      </dl>
                    </li>
                  )
                })}
              </ul>
            )}
          </FormSection>
        </div>
      )}
    </section>
  )
}

export default StudioRewardsPage
