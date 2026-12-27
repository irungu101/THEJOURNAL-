import { RefreshCw, Search } from 'lucide-react'
import { useCallback, useEffect, useState } from 'react'
import type { FormEvent } from 'react'
import { ApiError } from '../features/auth/apiClient'
import { Button, FormField, Input } from '../components/ui/StudioForm'
import { StudioSuccessNotice } from '../components/ui/StudioSuccessNotice'
import { communityApi } from '../features/community/communityApi'
import type { CommunityOwnerMember, CommunityReportItem } from '../features/community/communityApi'
import { communityExtras } from '../features/community/communityExtras'
import type { CommunityAuditRow } from '../features/community/communityExtras'
import { formatMembershipDate } from '../features/memberships/membershipUtils'
import CommunityOwnerTools from './CommunityOwnerTools'

type ManageTab = 'members' | 'reports' | 'channels' | 'settings' | 'audit'

const TABS: Array<[ManageTab, string]> = [
  ['members', 'Members'],
  ['reports', 'Reports'],
  ['channels', 'Channels'],
  ['settings', 'Settings'],
  ['audit', 'Moderation log'],
]

function errorText(error: unknown) {
  return error instanceof ApiError ? error.message : 'Community records are temporarily unavailable.'
}

export default function StudioCommunityManagePanel({ initialTab }: { initialTab?: ManageTab } = {}) {
  const [tab, setTab] = useState<ManageTab>(initialTab ?? 'members')
  const [members, setMembers] = useState<CommunityOwnerMember[]>([])
  const [reports, setReports] = useState<CommunityReportItem[]>([])
  const [audit, setAudit] = useState<CommunityAuditRow[]>([])
  const [searchInput, setSearchInput] = useState('')
  const [search, setSearch] = useState('')
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')

  const loadTab = useCallback(async () => {
    if (tab === 'channels' || tab === 'settings') return
    setLoading(true)
    setError('')
    try {
      if (tab === 'members') {
        setMembers(await communityApi.getOwnerMembers(search))
      } else if (tab === 'reports') {
        setReports(await communityApi.getOwnerReports())
      } else {
        setAudit((await communityExtras.getAudit()).results)
      }
    } catch (caught) {
      setError(errorText(caught))
    } finally {
      setLoading(false)
    }
  }, [tab, search])

  useEffect(() => {
    void loadTab()
  }, [loadTab])

  useEffect(() => {
    if (initialTab) setTab(initialTab)
  }, [initialTab])

  useEffect(() => {
    if (!notice) return
    const timer = window.setTimeout(() => setNotice(''), 3500)
    return () => window.clearTimeout(timer)
  }, [notice])

  function submitSearch(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setSearch(searchInput.trim())
  }

  async function moderateUser(action: 'mute' | 'remove' | 'readmit', member: CommunityOwnerMember) {
    const label =
      action === 'mute'
        ? 'Mute this member for 60 minutes?'
        : action === 'remove'
          ? 'Remove this member from the community?'
          : 'Re-admit this member?'
    if (!window.confirm(label)) return
    setError('')
    try {
      await communityApi.moderateUser(action, member.userId, 60)
      setNotice(
        action === 'mute'
          ? `${member.displayName} is muted for 60 minutes.`
          : action === 'remove'
            ? `${member.displayName} was removed.`
            : `${member.displayName} can post again.`,
      )
      await loadTab()
    } catch (actionError) {
      setError(errorText(actionError))
    }
  }

  async function resolveReport(report: CommunityReportItem, action: 'dismiss' | 'act') {
    if (action === 'act' && !window.confirm('Remove the reported message?')) return
    setError('')
    try {
      await communityApi.resolveReport(report.id, action)
      setNotice(action === 'act' ? 'Message removed.' : 'Report dismissed.')
      await loadTab()
    } catch (actionError) {
      setError(errorText(actionError))
    }
  }

  return (
    <section aria-labelledby="studio-manage-title" className="studio-membership-panel studio-community-manage">
      <header className="studio-membership-panel-heading">
        <div>
          <span className="studio-eyebrow">Community tools</span>
          <h2 id="studio-manage-title">Manage community</h2>
          <p>Members, reports, channels, community settings and the moderation log.</p>
        </div>
        {tab !== 'channels' && tab !== 'settings' && (
          <button
            className="studio-membership-secondary"
            disabled={loading}
            onClick={() => void loadTab()}
            type="button"
          >
            <RefreshCw aria-hidden="true" size={14} /> Refresh
          </button>
        )}
      </header>

      <nav aria-label="Community management sections" className="studio-membership-tabs">
        {TABS.map(([key, label]) => (
          <button
            aria-current={tab === key ? 'page' : undefined}
            className={tab === key ? 'is-selected' : ''}
            key={key}
            onClick={() => setTab(key)}
            type="button"
          >
            {label}
          </button>
        ))}
      </nav>

      <StudioSuccessNotice
        notice={notice ? { message: notice } : null}
        onDismiss={() => setNotice('')}
      />
      {error && <p className="studio-membership-error" role="alert">{error}</p>}

      {tab === 'members' && (
        <>
          <form className="studio-community-search" onSubmit={submitSearch}>
            <FormField label="Search members">
              <Input
                aria-label="Search members"
                id="studio-chat-member-search"
                onChange={(event) => setSearchInput(event.target.value)}
                placeholder="Name or username"
                type="search"
                value={searchInput}
              />
            </FormField>
            <Button aria-label="Search members" type="submit" variant="secondary">
              <Search aria-hidden="true" size={16} />
            </Button>
          </form>
          {loading && <p className="studio-reader-state" role="status">Loading members…</p>}
          {!loading && members.length === 0 && (
            <div className="studio-reader-state">
              No members with an active pass match this search.
            </div>
          )}
          <div className="studio-reader-history-list">
            {members.map((member) => (
              <article className="studio-reader-history-card" key={member.userId}>
                <div>
                  <strong>{member.username ? `@${member.username}` : member.displayName}</strong>
                  <small>
                    Pass ends {formatMembershipDate(member.passExpiresAt)}
                    {member.muted ? ' · Muted' : ''}
                    {member.removed ? ' · Removed' : ''}
                  </small>
                </div>
                <div className="studio-chat-actions">
                  <button
                    className="studio-membership-secondary"
                    onClick={() => void moderateUser('mute', member)}
                    type="button"
                  >
                    Mute 60m
                  </button>
                  {member.removed ? (
                    <button
                      className="studio-membership-secondary"
                      onClick={() => void moderateUser('readmit', member)}
                      type="button"
                    >
                      Re-admit
                    </button>
                  ) : (
                    <button
                      className="studio-membership-secondary"
                      onClick={() => void moderateUser('remove', member)}
                      type="button"
                    >
                      Remove
                    </button>
                  )}
                </div>
              </article>
            ))}
          </div>
        </>
      )}

      {tab === 'reports' && (
        <>
          {loading && <p className="studio-reader-state" role="status">Loading reports…</p>}
          {!loading && reports.length === 0 && (
            <div className="studio-reader-state">No open reports. The community is calm.</div>
          )}
          <div className="studio-reader-history-list">
            {reports.map((report) => (
              <article className="studio-reader-history-card" key={report.id}>
                <div>
                  <strong>Reported message #{report.messageId}</strong>
                  <small>{report.body}</small>
                  <small>
                    Reported by {report.reporter} · {formatMembershipDate(report.createdAt)}
                  </small>
                </div>
                <div className="studio-chat-actions">
                  <button
                    className="studio-membership-secondary"
                    onClick={() => void resolveReport(report, 'dismiss')}
                    type="button"
                  >
                    Dismiss
                  </button>
                  <button
                    className="studio-membership-secondary"
                    onClick={() => void resolveReport(report, 'act')}
                    type="button"
                  >
                    Remove message
                  </button>
                </div>
              </article>
            ))}
          </div>
        </>
      )}

      {tab === 'channels' && <CommunityOwnerTools section="channels" />}
      {tab === 'settings' && <CommunityOwnerTools section="settings" />}

      {tab === 'audit' && (
        <>
          {loading && <p className="studio-reader-state" role="status">Loading moderation log…</p>}
          {!loading && audit.length === 0 && (
            <div className="studio-reader-state">Moderation actions will be listed here.</div>
          )}
          <div className="studio-reader-history-list">
            {audit.slice(0, 50).map((row) => (
              <article className="studio-reader-history-card" key={row.id}>
                <div>
                  <strong>{row.action.replaceAll('_', ' ')}</strong>
                  <small>
                    {row.actor} · {formatMembershipDate(row.created_at)}
                  </small>
                  <small>
                    {row.target_user || (row.target_message_id ? `Message #${row.target_message_id}` : '—')}
                    {row.reason ? ` · ${row.reason}` : ''}
                  </small>
                </div>
              </article>
            ))}
          </div>
        </>
      )}
    </section>
  )
}
