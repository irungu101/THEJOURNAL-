import { Copy, History, Search, Sparkles, Ticket } from 'lucide-react'
import { useCallback, useEffect, useMemo, useState } from 'react'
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
import { rewardsApi } from '../features/rewards/rewardsApi'
import type { GiftCodeRow, TopMember } from '../features/rewards/rewardsApi'
import { studioApi } from '../features/studio/studioApi'
import type { StudioReader } from '../features/studio/studioTypes'
import type { RewardHistoryItem } from '../features/rewards/rewardsApi'
import '../features/rewards/Rewards.css'

type TabId = 'reward' | 'codes' | 'history'
type RewardKind = 'PASS' | 'CREDITS'

interface RewardTarget {
  username: string
  displayName: string
  email: string
}

interface GrantHistoryRow extends RewardHistoryItem {
  reason?: string
  granted_by?: string
  user_username?: string
  user_display_name?: string
  user_email?: string
}

const DAY_PRESETS = ['7', '30', '90'] as const
const CREDIT_PRESETS = ['1', '3', '5'] as const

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

function StudioRewardsPage() {
  usePageMeta('Rewards — Studio', 'Reward readers and manage gift codes.')
  const [tab, setTab] = useState<TabId>('reward')
  const [notice, setNotice] = useState<StudioSuccessValue | null>(null)
  const [showExtras, setShowExtras] = useState(false)
  const [error, setError] = useState('')
  const [saving, setSaving] = useState(false)

  // Reward form
  const [kind, setKind] = useState<RewardKind>('PASS')
  const [dayPreset, setDayPreset] = useState<string>('30')
  const [customDays, setCustomDays] = useState('')
  const [creditPreset, setCreditPreset] = useState<string>('1')
  const [customCredits, setCustomCredits] = useState('')
  const [note, setNote] = useState('')
  const [expiresAt, setExpiresAt] = useState('')
  const [targets, setTargets] = useState<RewardTarget[]>([])

  // Reader search
  const [searchQuery, setSearchQuery] = useState('')
  const [searchResults, setSearchResults] = useState<StudioReader[]>([])
  const [searching, setSearching] = useState(false)
  const [memberFilter, setMemberFilter] = useState('')

  // Top members
  const [period, setPeriod] = useState<'month' | '30d' | 'all'>('month')
  const [top, setTop] = useState<TopMember[]>([])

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

  const loadAll = useCallback(async () => {
    try {
      const [codeData, topData, grantData] = await Promise.all([
        rewardsApi.ownerGiftCodes(),
        rewardsApi.topMembers(period),
        rewardsApi.ownerGrants(),
      ])
      setCodes(codeData.results)
      setTop(topData.results)
      setHistory(grantData.results as unknown as GrantHistoryRow[])
    } catch {
      setError('Rewards could not be loaded right now. Please try again.')
    }
  }, [period])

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

  function addTarget(target: RewardTarget) {
    setTargets((current) =>
      current.some((item) => targetKey(item) === targetKey(target))
        ? current
        : [...current, target],
    )
    setNotice(null)
  }

  function removeTarget(target: RewardTarget) {
    setTargets((current) =>
      current.filter((item) => targetKey(item) !== targetKey(target)),
    )
  }

  function toggleTopMember(member: TopMember) {
    const target: RewardTarget = {
      username: member.username || '',
      displayName: member.display_name,
      email: member.email,
    }
    const exists = targets.some((item) => targetKey(item) === targetKey(target))
    if (exists) removeTarget(target)
    else addTarget(target)
  }

  function isSelected(member: TopMember) {
    const key = (member.username || member.email).toLowerCase()
    return targets.some((item) => targetKey(item) === key)
  }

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
        ...(expiresAt ? { expires_at: new Date(expiresAt).toISOString() } : {}),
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
        message: `Reward given to ${recipient}.`,
        detail: kind === 'PASS' ? `${amount} membership day${amount === 1 ? '' : 's'} added.` : `${amount} free article${amount === 1 ? '' : 's'} added.`,
        actions: [{ label: 'View history', onClick: () => setTab('history') }],
      })
      setTargets([])
      setNote('')
      setExpiresAt('')
      setShowExtras(false)
      await loadAll()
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

  const filteredTop = useMemo(() => {
    const query = memberFilter.trim().replace(/^@/, '').toLowerCase()
    if (!query) return top
    return top.filter((member) =>
      [member.username, member.display_name, member.email]
        .filter(Boolean)
        .some((value) => String(value).toLowerCase().includes(query)),
    )
  }, [memberFilter, top])

  return (
    <section aria-labelledby="studio-rewards-title" className="studio-section-page studio-rewards-page">
      <header className="studio-page-heading">
        <span className="studio-eyebrow">Rewards</span>
        <h1 id="studio-rewards-title">Rewards and gift codes</h1>
        <p>Give complimentary access to readers. Rewards are never counted as revenue.</p>
      </header>

      <div className="studio-rewards-help">
        <h2>How rewards work</h2>
        <p>
          Reward a reader with free membership days or free article credits, or share a gift code
          they can redeem themselves. Every reward unlocks access right away, never adds a
          payment, and appears in the reader&apos;s history and in History below.
        </p>
      </div>

      <StudioSuccessNotice notice={notice} onDismiss={() => setNotice(null)} />
      {error && <p className="studio-form-error" role="alert">{error}</p>}

      <div className="studio-rewards-tabs" role="tablist" aria-label="Rewards sections">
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

      {tab === 'reward' && (
        <div
          aria-labelledby="rewards-tab-reward"
          className="studio-rewards-grid studio-rewards-two-col"
          role="tabpanel"
        >
          <FormSection
            description="Search by @username or name, choose a reward, then give it."
            title="Give a reward"
          >
            <div className="studio-form-grid">
              <FormField hint="Search by @username or name." label="Find a reader" wide>
                <div className="studio-rewards-search">
                  <Search aria-hidden="true" size={15} />
                  <Input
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
              {targets.length === 0 && (
                <p className="studio-form-hint">
                  No readers chosen yet. Pick readers from the suggestions list on the right.
                </p>
              )}

              <FormField label="Reward" wide>
                <RadioCards
                  className="studio-rewards-kind-cards"
                  legend="What to give"
                  name="reward-kind"
                  onChange={(value) => setKind(value)}
                  options={[
                    { value: 'PASS', label: 'Free membership days', description: 'Unlocks every paid article' },
                    { value: 'CREDITS', label: 'Free articles', description: 'Each credit unlocks one paid article' },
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
                      inputMode="numeric"
                      onChange={(event) => setCustomCredits(event.target.value)}
                      placeholder="Number of articles"
                      value={customCredits}
                    />
                  )}
                </div>
              )}

              <div className="studio-form-field is-wide">
                <button
                  aria-controls="reward-extra-fields"
                  aria-expanded={showExtras}
                  className="studio-rewards-more"
                  onClick={() => setShowExtras((current) => !current)}
                  type="button"
                >
                  {showExtras ? 'Hide note and expiry' : 'Add a note or expiry (optional)'}
                </button>
              </div>
              {showExtras && (
                <div className="studio-form-field is-wide studio-rewards-extra" id="reward-extra-fields">
                  <FormField label="Note for the reader (optional)">
                    <Textarea
                      onChange={(event) => setNote(event.target.value)}
                      placeholder="Why you are giving this reward"
                      rows={2}
                      value={note}
                    />
                  </FormField>
                  <FormField hint="For free article credits." label="Expiry (optional)">
                    <Input
                      onChange={(event) => setExpiresAt(event.target.value)}
                      type="datetime-local"
                      value={expiresAt}
                    />
                  </FormField>
                </div>
              )}
            </div>
            <ActionBar>
              <Button disabled={saving || targets.length === 0} loading={saving} onClick={() => void submitGrant()}>
                {saving ? 'Giving…' : 'Give reward'}
              </Button>
            </ActionBar>
          </FormSection>

          <FormSection
            description="Pick one reader or several readers for the same reward."
            title="Top members"
          >
            <FormField label="Search suggestions by @username or name">
              <Input
                onChange={(event) => setMemberFilter(event.target.value)}
                placeholder="@username or name"
                type="search"
                value={memberFilter}
              />
            </FormField>
            <div className="studio-rewards-segmented" role="group" aria-label="Top members period">
              {(['month', '30d', 'all'] as const).map((item) => (
                <button
                  aria-pressed={period === item}
                  className={`community-preset${period === item ? ' is-active' : ''}`}
                  key={item}
                  onClick={() => setPeriod(item)}
                  type="button"
                >
                  {item === 'month' ? 'This month' : item === '30d' ? 'Last 30 days' : 'All time'}
                </button>
              ))}
            </div>
            {filteredTop.length === 0 ? (
              <p className="studio-form-hint">No member activity in this period yet.</p>
            ) : (
              <ul className="studio-rewards-member-list">
                {filteredTop.map((member) => {
                  const handle = member.username ? `@${member.username}` : member.display_name
                  return (
                    <li className="studio-rewards-member-card" key={member.user_id}>
                      <input
                        aria-label={`Select ${handle}`}
                        checked={isSelected(member)}
                        className="studio-rewards-member-check"
                        onChange={() => toggleTopMember(member)}
                        type="checkbox"
                      />
                      <div className="studio-rewards-member-main">
                        <div className="studio-rewards-member-head">
                          <span aria-hidden="true" className="studio-rewards-avatar">
                            {memberInitials(member.username || member.display_name)}
                          </span>
                          <div>
                            <strong>{handle}</strong>
                            <small>{member.display_name}</small>
                          </div>
                        </div>
                        <dl className="studio-rewards-member-stats">
                          <div><dt>Messages</dt><dd>{member.messages}</dd></div>
                          <div><dt>Articles bought</dt><dd>{member.articles_bought}</dd></div>
                          <div>
                            <dt>Total spent</dt>
                            <dd>KES {Math.round(Number(member.total_spent) || 0).toLocaleString('en-KE')}</dd>
                          </div>
                          <div><dt>Last reward</dt><dd>{formatDate(member.last_reward_date)}</dd></div>
                          <div><dt>Member since</dt><dd>{formatDate(member.member_since)}</dd></div>
                        </dl>
                      </div>
                      <Button
                        onClick={() => {
                          addTarget({
                            username: member.username || '',
                            displayName: member.display_name,
                            email: member.email,
                          })
                          setTab('reward')
                        }}
                        variant="secondary"
                      >
                        Reward
                      </Button>
                    </li>
                  )
                })}
              </ul>
            )}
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
                {history.map((grant) => (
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
                          {grant.revoked_at ? ' · Revoked' : ''}
                        </dd>
                      </div>
                      <div><dt>When</dt><dd>{formatDateTime(grant.created_at)}</dd></div>
                      <div><dt>From</dt><dd>{grant.granted_by || '—'}</dd></div>
                      <div><dt>Why</dt><dd>{grant.reason || grant.note || '—'}</dd></div>
                    </dl>
                  </li>
                ))}
              </ul>
            )}
          </FormSection>
        </div>
      )}
    </section>
  )
}

export default StudioRewardsPage
