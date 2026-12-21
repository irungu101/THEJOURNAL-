import { useEffect, useState } from 'react'
import {
  ActionBar,
  Button,
  FormField,
  FormSection,
  Input,
  Select,
  Textarea,
} from '../components/ui/StudioForm'
import { ApiError } from '../features/auth/apiClient'
import { usePageMeta } from '../hooks/usePageMeta'
import { rewardsApi } from '../features/rewards/rewardsApi'
import type { GiftCodeRow, TopMember } from '../features/rewards/rewardsApi'
import '../features/rewards/Rewards.css'

function formatDate(value: string | null) {
  if (!value) return '—'
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return '—'
  return new Intl.DateTimeFormat('en-KE', { dateStyle: 'medium', timeZone: 'Africa/Nairobi' }).format(date)
}

function StudioRewardsPage() {
  usePageMeta('Rewards — Studio', 'Grant rewards, create gift codes and recognise top members.')
  const [kind, setKind] = useState<'PASS' | 'ARTICLES' | 'CREDITS'>('CREDITS')
  const [emails, setEmails] = useState('')
  const [days, setDays] = useState('30')
  const [credits, setCredits] = useState('1')
  const [articleIds, setArticleIds] = useState('')
  const [note, setNote] = useState('')
  const [reason, setReason] = useState('')
  const [expiresAt, setExpiresAt] = useState('')
  const [notice, setNotice] = useState('')
  const [error, setError] = useState('')
  const [saving, setSaving] = useState(false)
  const [codes, setCodes] = useState<GiftCodeRow[]>([])
  const [codeKind, setCodeKind] = useState<'PASS' | 'CREDITS'>('CREDITS')
  const [codeValue, setCodeValue] = useState('1')
  const [maxUses, setMaxUses] = useState('1')
  const [codeLabel, setCodeLabel] = useState('')
  const [period, setPeriod] = useState<'month' | '30d' | 'all'>('month')
  const [top, setTop] = useState<TopMember[]>([])
  const [memberSearch, setMemberSearch] = useState('')

  async function loadSide() {
    try {
      const [codeData, topData] = await Promise.all([
        rewardsApi.ownerGiftCodes(),
        rewardsApi.topMembers(period),
      ])
      setCodes(codeData.results)
      setTop(topData.results)
    } catch {
      // The server is the source of truth; failures show through form actions.
    }
  }

  useEffect(() => {
    void loadSide()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [period])

  async function submitGrant() {
    setError('')
    setNotice('')
    setSaving(true)
    try {
      const entries = emails
        .split(/[\n,]/)
        .map((value) => value.trim())
        .filter(Boolean)
      const usernames = entries
        .filter((value) => value.startsWith('@'))
        .map((value) => value.slice(1))
      const emailList = entries.filter((value) => !value.startsWith('@'))
      const payload: Record<string, unknown> = {
        ...(emailList.length ? { emails: emailList.join(', ') } : {}),
        ...(usernames.length ? { usernames } : {}),
        kind,
        note,
        reason,
        ...(expiresAt ? { expires_at: new Date(expiresAt).toISOString() } : {}),
      }
      if (kind === 'PASS') payload.days = Number(days)
      if (kind === 'CREDITS') payload.credits = Number(credits)
      if (kind === 'ARTICLES') {
        payload.article_ids = articleIds
          .split(',')
          .map((value) => Number(value.trim()))
          .filter((value) => Number.isFinite(value) && value > 0)
      }
      const result = await rewardsApi.grantReward(payload)
      setNotice(`Reward granted to ${result.results.length} reader${result.results.length === 1 ? '' : 's'}.`)
      setEmails('')
      await loadSide()
    } catch (caught) {
      setError(caught instanceof ApiError ? caught.message : 'The reward could not be granted.')
    } finally {
      setSaving(false)
    }
  }

  async function grantToMember(member: TopMember) {
    setError('')
    setNotice('')
    const label = member.username ? `@${member.username}` : member.display_name
    try {
      if (member.username) {
        await rewardsApi.grantReward({ usernames: [member.username], kind: 'CREDITS', credits: 1, reason: `Top member: ${label}` })
      } else {
        await rewardsApi.grantReward({ emails: member.email, kind: 'CREDITS', credits: 1, reason: `Top member: ${label}` })
      }
      setNotice(`One article credit granted to ${label}.`)
      await loadSide()
    } catch (caught) {
      setError(caught instanceof ApiError ? caught.message : 'The reward could not be granted.')
    }
  }

  async function createCode() {
    setError('')
    setNotice('')
    setSaving(true)
    try {
      const payload: Record<string, unknown> = {
        kind: codeKind,
        max_uses: Number(maxUses) || 1,
        label: codeLabel,
      }
      if (codeKind === 'PASS') payload.days = Number(codeValue)
      else payload.credits = Number(codeValue)
      if (expiresAt) payload.expires_at = new Date(expiresAt).toISOString()
      const created = await rewardsApi.createGiftCode(payload)
      setNotice(`Gift code ${created.code} created.`)
      setCodeLabel('')
      await loadSide()
    } catch (caught) {
      setError(caught instanceof ApiError ? caught.message : 'The gift code could not be created.')
    } finally {
      setSaving(false)
    }
  }

  async function toggleCode(code: GiftCodeRow) {
    try {
      await rewardsApi.updateGiftCode(code.id, { is_active: !code.is_active })
      await loadSide()
    } catch (caught) {
      setError(caught instanceof ApiError ? caught.message : 'The gift code could not be updated.')
    }
  }

  return (
    <section aria-labelledby="studio-rewards-title" className="studio-section-page studio-rewards-page">
      <header className="studio-page-heading">
        <span className="studio-eyebrow">Rewards</span>
        <h1 id="studio-rewards-title">Rewards and gift codes</h1>
        <p>Complimentary access is always KES 0 and never counted as revenue.</p>
      </header>

      <div className="studio-rewards-help">
        <h2>How rewards work</h2>
        <ol>
          <li>Search for the reader by @username, name or email.</li>
          <li>Choose pass days, article credits or specific free articles.</li>
          <li>Add a short note so the reader knows why they received it.</li>
          <li>Or create a gift code and share the code with the reader.</li>
          <li>Every grant appears in the reader's rewards history and can be revoked.</li>
        </ol>
      </div>

      {error && <p className="studio-form-error" role="alert">{error}</p>}
      {notice && <p className="studio-form-success" role="status">{notice}</p>}

      <div className="studio-rewards-grid">
        <FormSection
          description="Grant access directly to one or more readers by @username or email."
          title="Grant a reward"
        >
          <div className="studio-form-grid">
            <FormField
              hint="Separate multiple readers with a new line or comma."
              label="Reader usernames or emails (one per line or comma separated)"
              wide
            >
              <Textarea
                onChange={(event) => setEmails(event.target.value)}
                placeholder="@username or reader@example.com"
                rows={2}
                value={emails}
              />
            </FormField>
            <FormField label="Reward type" wide>
              <Select onChange={(event) => setKind(event.target.value as typeof kind)} value={kind}>
                <option value="CREDITS">Article credits</option>
                <option value="PASS">Free pass</option>
                <option value="ARTICLES">Specific free articles</option>
              </Select>
            </FormField>
            {kind === 'PASS' && (
              <FormField label="Pass days (stack on an active pass)" wide>
                <Input inputMode="numeric" onChange={(event) => setDays(event.target.value)} value={days} />
              </FormField>
            )}
            {kind === 'CREDITS' && (
              <FormField label="Number of credits" wide>
                <Input inputMode="numeric" onChange={(event) => setCredits(event.target.value)} value={credits} />
              </FormField>
            )}
            {kind === 'ARTICLES' && (
              <FormField
                hint="Enter article numbers separated by commas."
                label="Article IDs (comma separated)"
                wide
              >
                <Input onChange={(event) => setArticleIds(event.target.value)} placeholder="12, 15" value={articleIds} />
              </FormField>
            )}
            {(kind === 'CREDITS' || kind === 'ARTICLES') && (
              <FormField label="Expires at (optional, for credits)" wide>
                <Input onChange={(event) => setExpiresAt(event.target.value)} type="datetime-local" value={expiresAt} />
              </FormField>
            )}
            <FormField label="Reward note for the reader (optional)" wide>
              <Input onChange={(event) => setNote(event.target.value)} value={note} />
            </FormField>
            <FormField label="Internal reason" wide>
              <Input onChange={(event) => setReason(event.target.value)} value={reason} />
            </FormField>
          </div>
          <ActionBar>
            <Button disabled={saving || !emails.trim()} loading={saving} onClick={() => void submitGrant()}>
              {saving ? 'Saving…' : 'Grant reward'}
            </Button>
          </ActionBar>
        </FormSection>

        <FormSection
          description="Create a shareable code for a pass or article credits."
          title="Gift codes"
        >
          <div className="studio-form-grid">
            <FormField label="Code type">
              <Select onChange={(event) => setCodeKind(event.target.value as typeof codeKind)} value={codeKind}>
                <option value="CREDITS">Article credits</option>
                <option value="PASS">Free pass days</option>
              </Select>
            </FormField>
            <FormField label={codeKind === 'PASS' ? 'Pass days' : 'Credits per redemption'}>
              <Input inputMode="numeric" onChange={(event) => setCodeValue(event.target.value)} value={codeValue} />
            </FormField>
            <FormField label="Usage limit">
              <Input inputMode="numeric" onChange={(event) => setMaxUses(event.target.value)} value={maxUses} />
            </FormField>
            <FormField label="Label (optional)">
              <Input onChange={(event) => setCodeLabel(event.target.value)} value={codeLabel} />
            </FormField>
          </div>
          <ActionBar>
            <Button disabled={saving} loading={saving} onClick={() => void createCode()} variant="secondary">
              Generate gift code
            </Button>
          </ActionBar>
          {codes.length > 0 && (
            <div className="studio-data-table-wrap">
              <table className="studio-data-table">
                <thead>
                  <tr>
                    <th>Code</th>
                    <th>Type</th>
                    <th>Used</th>
                    <th>Status</th>
                    <th />
                  </tr>
                </thead>
                <tbody>
                  {codes.map((code) => (
                    <tr key={code.id}>
                      <td><code>{code.code}</code></td>
                      <td>
                        {code.kind === 'PASS' ? `${code.pass_days} days` : `${code.credits} credits`}
                        {code.label ? ` · ${code.label}` : ''}
                      </td>
                      <td>{code.used_count} / {code.max_uses}</td>
                      <td>{code.is_active ? 'Active' : 'Off'}</td>
                      <td>
                        <Button onClick={() => void toggleCode(code)} variant="secondary">
                          {code.is_active ? 'Turn off' : 'Turn on'}
                        </Button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </FormSection>

        <FormSection
          description="Recognise active readers and grant one article credit at a time."
          title="Top members"
        >
          <FormField label="Search by @username, name or email">
            <Input
              onChange={(event) => setMemberSearch(event.target.value)}
              placeholder="@username, name or email"
              type="search"
              value={memberSearch}
            />
          </FormField>
          <div className="community-preset-row" role="group" aria-label="Top members period">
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
          {top.length === 0 ? (
            <p className="studio-form-hint">No member activity in this period yet.</p>
          ) : (
            <div className="studio-data-table-wrap">
              <table className="studio-data-table">
                <thead>
                  <tr>
                    <th>Member</th>
                    <th>Messages</th>
                    <th>Reactions</th>
                    <th>Articles bought</th>
                    <th>Total spent</th>
                    <th>Member since</th>
                    <th>Last reward</th>
                    <th />
                  </tr>
                </thead>
                <tbody>
                  {top
                    .filter((member) => {
                      const query = memberSearch.trim().replace(/^@/, '').toLowerCase()
                      if (!query) return true
                      return [member.username, member.display_name, member.email]
                        .filter(Boolean)
                        .some((value) => String(value).toLowerCase().includes(query))
                    })
                    .map((member) => (
                    <tr key={member.user_id}>
                      <td>
                        {member.username ? `@${member.username}` : member.display_name}
                        {member.display_name && member.username && (
                          <div className="studio-form-hint">{member.display_name}</div>
                        )}
                      </td>
                      <td>{member.messages}</td>
                      <td>{member.reactions_received}</td>
                      <td>{member.articles_bought}</td>
                      <td>KES {Math.round(Number(member.total_spent) || 0).toLocaleString('en-KE')}</td>
                      <td>{formatDate(member.member_since)}</td>
                      <td>{formatDate(member.last_reward_date)}</td>
                      <td>
                        <Button onClick={() => void grantToMember(member)} variant="secondary">
                          Reward
                        </Button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </FormSection>
      </div>
    </section>
  )
}

export default StudioRewardsPage
