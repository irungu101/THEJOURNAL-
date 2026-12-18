import { RefreshCw, Search } from 'lucide-react'
import { useCallback, useEffect, useState } from 'react'
import type { FormEvent } from 'react'
import { ApiError } from '../features/auth/apiClient'
import { communityApi } from '../features/community/communityApi'
import type {
  CommunityInboxItem,
  CommunityOwnerMember,
  CommunityOwnerStats,
  CommunityReportItem,
} from '../features/community/communityApi'
import { formatMembershipDate } from '../features/memberships/membershipUtils'

type ChatTab = 'members' | 'reports' | 'inbox'

function errorText(error: unknown) {
  return error instanceof ApiError ? error.message : 'Community data is temporarily unavailable.'
}

export function StudioChatPanel() {
  const [tab, setTab] = useState<ChatTab>('members')
  const [stats, setStats] = useState<CommunityOwnerStats | null>(null)
  const [members, setMembers] = useState<CommunityOwnerMember[]>([])
  const [reports, setReports] = useState<CommunityReportItem[]>([])
  const [inbox, setInbox] = useState<CommunityInboxItem[]>([])
  const [searchInput, setSearchInput] = useState('')
  const [search, setSearch] = useState('')
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')

  const loadMembers = useCallback(async (query: string) => {
    setLoading(true)
    setError('')
    try {
      setMembers(await communityApi.getOwnerMembers(query))
    } catch (loadError) {
      setError(errorText(loadError))
    } finally {
      setLoading(false)
    }
  }, [])

  const loadTab = useCallback(async () => {
    setLoading(true)
    setError('')
    try {
      if (tab === 'members') {
        const [memberList, statsData] = await Promise.all([
          communityApi.getOwnerMembers(search),
          communityApi.getOwnerStats(),
        ])
        setMembers(memberList)
        setStats(statsData)
      } else if (tab === 'reports') {
        setReports(await communityApi.getOwnerReports())
      } else {
        setInbox(await communityApi.getOwnerInbox())
      }
    } catch (loadError) {
      setError(errorText(loadError))
    } finally {
      setLoading(false)
    }
  }, [tab, search])

  useEffect(() => {
    void loadTab()
  }, [loadTab])

  useEffect(() => {
    if (!notice) return
    const timer = setTimeout(() => setNotice(''), 3500)
    return () => clearTimeout(timer)
  }, [notice])

  function submitSearch(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setSearch(searchInput.trim())
  }

  async function moderateUser(
    action: 'mute' | 'remove' | 'readmit',
    member: CommunityOwnerMember,
  ) {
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
      await loadMembers(search)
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
    <section className="studio-membership-panel" aria-labelledby="studio-chat-title">
      <header className="studio-membership-panel-heading">
        <div>
          <h2 id="studio-chat-title">Members’ community</h2>
          <p>Members, mute and remove controls, reports, and creator messages.</p>
        </div>
        <button
          className="studio-membership-secondary"
          disabled={loading}
          onClick={() => void loadTab()}
          type="button"
        >
          <RefreshCw aria-hidden="true" size={14} /> Refresh
        </button>
      </header>

      {stats && tab === 'members' && (
        <div className="studio-chat-stats">
          <div><strong>{stats.activeMembers}</strong><span>Active members</span></div>
          <div><strong>{stats.messagesThisWeek}</strong><span>Messages this week</span></div>
          <div><strong>{stats.reportsOpen}</strong><span>Open reports</span></div>
          <div><strong>{stats.newMembersThisWeek}</strong><span>New members this week</span></div>
        </div>
      )}

      <nav aria-label="Community owner views" className="studio-membership-tabs">
        {(
          [
            ['members', 'Members'],
            ['reports', 'Reports'],
            ['inbox', 'Creator inbox'],
          ] as Array<[ChatTab, string]>
        ).map(([key, label]) => (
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

      {notice && <p className="studio-membership-notice" role="status">{notice}</p>}
      {error && <p className="studio-membership-error" role="alert">{error}</p>}
      {loading && <p className="studio-reader-state" role="status">Loading community data…</p>}

      {tab === 'members' && (
        <>
          <form className="studio-community-search" onSubmit={submitSearch}>
            <label htmlFor="studio-chat-member-search">Search members</label>
            <div>
              <input
                id="studio-chat-member-search"
                onChange={(event) => setSearchInput(event.target.value)}
                placeholder="Name or email"
                type="search"
                value={searchInput}
              />
              <button aria-label="Search members" type="submit">
                <Search aria-hidden="true" size={16} />
              </button>
            </div>
          </form>
          {!loading && members.length === 0 && (
            <div className="studio-reader-state">
              No members with an active pass match this search.
            </div>
          )}
          <div className="studio-reader-history-list">
            {members.map((member) => (
              <article className="studio-reader-history-card" key={member.userId}>
                <div>
                  <strong>{member.displayName}</strong>
                  <small>{member.email}</small>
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

      {tab === 'reports' && !loading && reports.length === 0 && (
        <div className="studio-reader-state">No open reports. The community is calm.</div>
      )}
      {tab === 'reports' && reports.length > 0 && (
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
      )}

      {tab === 'inbox' && !loading && inbox.length === 0 && (
        <div className="studio-reader-state">No private messages yet.</div>
      )}
      {tab === 'inbox' && inbox.length > 0 && (
        <div className="studio-reader-history-list">
          {inbox.map((item) => (
            <article className="studio-reader-history-card" key={item.channelSlug}>
              <div>
                <strong>{item.memberName}</strong>
                <small>{item.memberEmail}</small>
                <small>{item.lastMessage || 'No messages yet.'}</small>
              </div>
              <div className="studio-chat-actions">
                {item.unreadCount > 0 && (
                  <span className="community-unread">{item.unreadCount} unread</span>
                )}
                <a
                  className="studio-membership-secondary"
                  href={`/community?channel=${encodeURIComponent(item.channelSlug)}`}
                >
                  Open thread
                </a>
              </div>
            </article>
          ))}
        </div>
      )}
    </section>
  )
}

export default StudioChatPanel
