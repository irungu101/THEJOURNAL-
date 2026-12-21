import { useEffect, useState } from 'react'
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
    <section aria-labelledby="studio-rewards-title" className="studio-section-page">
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

      <div className="studio-rewards-grid">
        <div>
          <h2>Grant a reward</h2>
          <div className="studio-reward-form">
            <label>
              Reader usernames or emails (one per line or comma separated)
              <textarea
                onChange={(event) => setEmails(event.target.value)}
                placeholder="@username or reader@example.com"
                rows={2}
                value={emails}
              />
            </label>
            <label>
              Reward type
              <select onChange={(event) => setKind(event.target.value as typeof kind)} value={kind}>
                <option value="CREDITS">Article credits</option>
                <option value="PASS">Free pass</option>
                <option value="ARTICLES">Specific free articles</option>
              </select>
            </label>
            {kind === 'PASS' && (
              <label>
                Pass days (stack on an active pass)
                <input inputMode="numeric" onChange={(event) => setDays(event.target.value)} value={days} />
              </label>
            )}
            {kind === 'CREDITS' && (
              <label>
                Number of credits
                <input inputMode="numeric" onChange={(event) => setCredits(event.target.value)} value={credits} />
              </label>
            )}
            {kind === 'ARTICLES' && (
              <label>
                Article IDs (comma separated)
                <input onChange={(event) => setArticleIds(event.target.value)} placeholder="12, 15" value={articleIds} />
              </label>
            )}
            {(kind === 'CREDITS' || kind === 'ARTICLES') && (
              <label>
                Expires at (optional, for credits)
                <input onChange={(event) => setExpiresAt(event.target.value)} type="datetime-local" value={expiresAt} />
              </label>
            )}
            <label>
              Reward note for the reader (optional)
              <input onChange={(event) => setNote(event.target.value)} value={note} />
            </label>
            <label>
              Internal reason
              <input onChange={(event) => setReason(event.target.value)} value={reason} />
            </label>
            {error && <p role="alert" className="community-owner-error">{error}</p>}
            {notice && <p role="status" className="community-owner-success">{notice}</p>}
            <button className="button button-primary" disabled={saving || !emails.trim()} onClick={() => void submitGrant()} type="button">
              {saving ? 'Saving…' : 'Grant reward'}
            </button>
          </div>
        </div>

        <div>
          <h2>Gift codes</h2>
          <div className="studio-reward-form">
            <label>
              Code type
              <select onChange={(event) => setCodeKind(event.target.value as typeof codeKind)} value={codeKind}>
                <option value="CREDITS">Article credits</option>
                <option value="PASS">Free pass days</option>
              </select>
            </label>
            <label>
              {codeKind === 'PASS' ? 'Pass days' : 'Credits per redemption'}
              <input inputMode="numeric" onChange={(event) => setCodeValue(event.target.value)} value={codeValue} />
            </label>
            <label>
              Usage limit
              <input inputMode="numeric" onChange={(event) => setMaxUses(event.target.value)} value={maxUses} />
            </label>
            <label>
              Label (optional)
              <input onChange={(event) => setCodeLabel(event.target.value)} value={codeLabel} />
            </label>
            <button className="button button-outline" disabled={saving} onClick={() => void createCode()} type="button">
              Generate gift code
            </button>
          </div>
          {codes.length > 0 && (
            <div className="studio-data-table-wrap" style={{ marginTop: 16 }}>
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
                        <button className="button button-outline" onClick={() => void toggleCode(code)} type="button">
                          {code.is_active ? 'Turn off' : 'Turn on'}
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>

        <div>
          <h2>Top members</h2>
          <label>
            Search by @username, name or email
            <input
              onChange={(event) => setMemberSearch(event.target.value)}
              placeholder="@username, name or email"
              type="search"
              value={memberSearch}
            />
          </label>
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
            <p className="community-owner-note">No member activity in this period yet.</p>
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
                          <div className="community-owner-note">{member.display_name}</div>
                        )}
                      </td>
                      <td>{member.messages}</td>
                      <td>{member.reactions_received}</td>
                      <td>{member.articles_bought}</td>
                      <td>KES {Math.round(Number(member.total_spent) || 0).toLocaleString('en-KE')}</td>
                      <td>{formatDate(member.member_since)}</td>
                      <td>{formatDate(member.last_reward_date)}</td>
                      <td>
                        <button
                          className="button button-outline"
                          onClick={() => void grantToMember(member)}
                          type="button"
                        >
                          Reward
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </div>
    </section>
  )
}

export default StudioRewardsPage
