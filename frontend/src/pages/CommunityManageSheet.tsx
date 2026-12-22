import { RefreshCw, Search, X } from 'lucide-react'
import { useCallback, useEffect, useState } from 'react'
import type { FormEvent } from 'react'
import { ApiError } from '../features/auth/apiClient'
import { Button, FormField, Input, Select } from '../components/ui/StudioForm'
import { communityApi } from '../features/community/communityApi'
import type { CommunityOwnerMember, CommunityReportItem } from '../features/community/communityApi'
import { communityExtras } from '../features/community/communityExtras'
import type { CommunityAuditRow } from '../features/community/communityExtras'
import CommunityOwnerTools from './CommunityOwnerTools'

type ManageTab = 'community' | 'members' | 'reports' | 'audit'

function errorText(error: unknown, fallback: string) {
  return error instanceof ApiError ? error.message : fallback
}

export default function CommunityManageSheet({
  open,
  onClose,
  isOwner,
}: {
  open: boolean
  onClose: () => void
  isOwner: boolean
}) {
  const [tab, setTab] = useState<ManageTab>(isOwner ? 'community' : 'members')
  const [members, setMembers] = useState<CommunityOwnerMember[]>([])
  const [reports, setReports] = useState<CommunityReportItem[]>([])
  const [audit, setAudit] = useState<CommunityAuditRow[]>([])
  const [searchInput, setSearchInput] = useState('')
  const [search, setSearch] = useState('')
  const [muteMinutes, setMuteMinutes] = useState('60')
  const [loading, setLoading] = useState(false)
  const [notice, setNotice] = useState('')
  const [error, setError] = useState('')

  const loadTab = useCallback(async () => {
    if (!open) return
    setLoading(true)
    setError('')
    try {
      if (tab === 'members') {
        setMembers(await communityApi.getOwnerMembers(search))
      } else if (tab === 'reports') {
        setReports(await communityApi.getOwnerReports())
      } else if (tab === 'audit' && isOwner) {
        setAudit((await communityExtras.getAudit()).results)
      }
    } catch (caught) {
      setError(errorText(caught, 'Community details are temporarily unavailable.'))
    } finally {
      setLoading(false)
    }
  }, [open, tab, search, isOwner])

  useEffect(() => {
    void loadTab()
  }, [loadTab])

  useEffect(() => {
    if (!notice) return
    const timer = setTimeout(() => setNotice(''), 3000)
    return () => clearTimeout(timer)
  }, [notice])

  if (!open) return null

  function submitSearch(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setSearch(searchInput.trim())
  }

  async function moderateUser(action: 'mute' | 'remove' | 'readmit', member: CommunityOwnerMember) {
    const label =
      action === 'mute'
        ? `Mute ${member.displayName} for ${muteMinutes} minutes?`
        : action === 'remove'
          ? `Remove ${member.displayName} from the community? Their pass and purchases are kept.`
          : `Re-admit ${member.displayName} to the community?`
    if (!window.confirm(label)) return
    setError('')
    try {
      await communityApi.moderateUser(action, member.userId, Number(muteMinutes) || 60)
      setNotice(
        action === 'mute'
          ? `${member.displayName} is muted.`
          : action === 'remove'
            ? `${member.displayName} was removed.`
            : `${member.displayName} can join again.`,
      )
      await loadTab()
    } catch (caught) {
      setError(errorText(caught, 'That action could not be saved.'))
    }
  }

  async function resolveReport(report: CommunityReportItem, action: 'dismiss' | 'act') {
    if (action === 'act' && !window.confirm('Remove the reported message?')) return
    setError('')
    try {
      await communityApi.resolveReport(report.id, action)
      setNotice(action === 'act' ? 'Message removed.' : 'Report dismissed.')
      await loadTab()
    } catch (caught) {
      setError(errorText(caught, 'That report could not be updated.'))
    }
  }

  const tabs: Array<[ManageTab, string]> = isOwner
    ? [
        ['community', 'Community'],
        ['members', 'Members'],
        ['reports', 'Reports'],
        ['audit', 'Audit'],
      ]
    : [
        ['members', 'Members'],
        ['reports', 'Reports'],
      ]

  return (
    <div className="community-sheet-backdrop" role="presentation" onClick={onClose}>
      <section
        aria-label="Community manage"
        aria-modal="true"
        className="community-sheet"
        onClick={(event) => event.stopPropagation()}
        role="dialog"
      >
        <header className="community-sheet-header">
          <h2>Manage community</h2>
          <button aria-label="Close manage" className="community-icon-button" onClick={onClose} type="button">
            <X size={18} aria-hidden="true" />
          </button>
        </header>

        <nav aria-label="Manage sections" className="community-sheet-tabs">
          {tabs.map(([key, label]) => (
            <button
              aria-current={tab === key ? 'page' : undefined}
              className={tab === key ? 'is-active' : ''}
              key={key}
              onClick={() => setTab(key)}
              type="button"
            >
              {label}
            </button>
          ))}
        </nav>

        <div className="community-sheet-body">
          {notice && <p className="community-notice" role="status">{notice}</p>}
          {error && <p className="community-owner-error" role="alert">{error}</p>}

          {tab === 'community' && isOwner && <CommunityOwnerTools compact />}

          {tab === 'members' && (
            <>
              <form className="community-sheet-search" onSubmit={submitSearch}>
                <FormField label="Search members">
                  <Input
                    aria-label="Search members"
                    id="community-manage-search"
                    onChange={(event) => setSearchInput(event.target.value)}
                    placeholder="Search by @username, name, or email"
                    type="search"
                    value={searchInput}
                  />
                </FormField>
                <Button aria-label="Search members" type="submit" variant="secondary">
                  <Search size={16} aria-hidden="true" />
                </Button>
              </form>
              <FormField label="Mute length">
                <Select
                  aria-label="Mute length"
                  onChange={(event) => setMuteMinutes(event.target.value)}
                  value={muteMinutes}
                >
                  <option value="15">15 minutes</option>
                  <option value="60">1 hour</option>
                  <option value="1440">1 day</option>
                  <option value="10080">7 days</option>
                </Select>
              </FormField>
              {loading && <p className="community-sheet-state" role="status">Loading members…</p>}
              {!loading && members.length === 0 && (
                <p className="community-sheet-state">No members with an active pass match this search.</p>
              )}
              <ul className="community-sheet-list">
                {members.map((member) => (
                  <li key={member.userId}>
                    <div>
                      <strong>{member.username ? `@${member.username}` : member.displayName}</strong>

                      <small>
                        Pass ends {member.passExpiresAt ? new Date(member.passExpiresAt).toLocaleDateString('en-KE', { timeZone: 'Africa/Nairobi' }) : '—'}
                        {member.muted ? ' · Muted' : ''}
                        {member.removed ? ' · Removed' : ''}
                      </small>
                    </div>
                    <div className="community-sheet-actions">
                      <button onClick={() => void moderateUser('mute', member)} type="button">Mute</button>
                      {member.removed ? (
                        <button onClick={() => void moderateUser('readmit', member)} type="button">Re-admit</button>
                      ) : (
                        <button onClick={() => void moderateUser('remove', member)} type="button">Remove</button>
                      )}
                    </div>
                  </li>
                ))}
              </ul>
            </>
          )}

          {tab === 'reports' && (
            <>
              {loading && <p className="community-sheet-state" role="status">Loading reports…</p>}
              {!loading && reports.length === 0 && (
                <p className="community-sheet-state">No open reports. The community is calm.</p>
              )}
              <ul className="community-sheet-list">
                {reports.map((report) => (
                  <li key={report.id}>
                    <div>
                      <strong>{report.reason || 'Reported message'}</strong>
                      <small>{report.body.slice(0, 180)}</small>
                      <small>Reported by {report.reporter}</small>
                    </div>
                    <div className="community-sheet-actions">
                      <button onClick={() => void resolveReport(report, 'dismiss')} type="button">Dismiss</button>
                      <button onClick={() => void resolveReport(report, 'act')} type="button">Remove message</button>
                    </div>
                  </li>
                ))}
              </ul>
            </>
          )}

          {tab === 'audit' && isOwner && (
            <>
              <button className="community-sheet-refresh" onClick={() => void loadTab()} type="button">
                <RefreshCw size={14} aria-hidden="true" /> Refresh
              </button>
              {loading && <p className="community-sheet-state" role="status">Loading audit log…</p>}
              {!loading && audit.length === 0 && (
                <p className="community-sheet-state">Moderation actions will be listed here.</p>
              )}
              <ul className="community-sheet-list">
                {audit.slice(0, 50).map((row) => (
                  <li key={row.id}>
                    <div>
                      <strong>{row.action.replaceAll('_', ' ')}</strong>
                      <small>
                        {new Date(row.created_at).toLocaleString('en-KE', { timeZone: 'Africa/Nairobi' })} · {row.actor}
                      </small>
                      <small>
                        {row.target_user || (row.target_message_id ? `Message #${row.target_message_id}` : '—')}
                        {row.reason ? ` · ${row.reason}` : ''}
                      </small>
                    </div>
                  </li>
                ))}
              </ul>
            </>
          )}
        </div>
      </section>
    </div>
  )
}
