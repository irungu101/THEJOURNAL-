import { ArrowLeft, Bell, Megaphone, MessageCircle, MessagesSquare, RefreshCw, Send } from 'lucide-react'
import { useCallback, useEffect, useRef, useState } from 'react'
import type { FormEvent } from 'react'
import { ApiError } from '../features/auth/apiClient'
import { StudioSuccessNotice } from '../components/ui/StudioSuccessNotice'
import { communityApi } from '../features/community/communityApi'
import type {
  CommunityChannel,
  CommunityInboxItem,
  CommunityMessage,
} from '../features/community/communityApi'
import { communityExtras } from '../features/community/communityExtras'

type HubMode = 'channels' | 'inbox' | 'announcements'

const POLL_MS = 5000

function errorText(error: unknown, fallback: string) {
  return error instanceof ApiError ? error.message : fallback
}

function nairobiTime(value: string) {
  return new Intl.DateTimeFormat('en-GB', {
    hour: '2-digit',
    minute: '2-digit',
    timeZone: 'Africa/Nairobi',
  }).format(new Date(value))
}

function authorLabel(message: CommunityMessage) {
  if (!message.author) return 'Reader'
  const username = message.author.username || message.author.display_name || 'Reader'
  return message.author.is_creator ? `${username} · Creator` : username
}

export function StudioChatPanel({ initialMode }: { initialMode?: HubMode } = {}) {
  const [mode, setMode] = useState<HubMode>(initialMode ?? 'channels')
  const [channels, setChannels] = useState<CommunityChannel[]>([])
  const [inbox, setInbox] = useState<CommunityInboxItem[]>([])
  const [listLoading, setListLoading] = useState(true)
  const [listError, setListError] = useState('')
  const [activeSlug, setActiveSlug] = useState('')
  const [messages, setMessages] = useState<CommunityMessage[]>([])
  const [threadLoading, setThreadLoading] = useState(false)
  const [threadError, setThreadError] = useState('')
  const [threadOpen, setThreadOpen] = useState(false)
  const [draft, setDraft] = useState('')
  const [mentionResults, setMentionResults] = useState<Array<{ id: number; username?: string; display_name: string }>>([])
  const [mentionIds, setMentionIds] = useState<number[]>([])
  const [sending, setSending] = useState(false)
  const [notice, setNotice] = useState('')
  const [composerError, setComposerError] = useState('')
  const listRef = useRef<HTMLDivElement>(null)
  const lastIdRef = useRef(0)

  const loadLists = useCallback(async (quiet = false) => {
    if (!quiet) setListLoading(true)
    setListError('')
    try {
      const [channelData, inboxData] = await Promise.all([
        communityApi.getChannels(),
        communityApi.getOwnerInbox(),
      ])
      setChannels(channelData)
      setInbox(inboxData)
    } catch (error) {
      if (!quiet) setListError(errorText(error, 'Community conversations are temporarily unavailable.'))
    } finally {
      if (!quiet) setListLoading(false)
    }
  }, [])

  useEffect(() => {
    void loadLists()
    const timer = window.setInterval(() => {
      if (!document.hidden) void loadLists(true)
    }, 10000)
    return () => window.clearInterval(timer)
  }, [loadLists])

  const visibleChannels =
    mode === 'announcements'
      ? channels.filter((channel) => channel.kind === 'announcements' || channel.ownerOnlyPost)
      : channels.filter((channel) => channel.kind !== 'direct' && channel.kind !== 'announcements')

  const threads = inbox

  // Choose a sensible default conversation for the current list.
  useEffect(() => {
    if (mode === 'inbox') return
    const list = mode === 'announcements'
      ? channels.filter((channel) => channel.kind === 'announcements' || channel.ownerOnlyPost)
      : channels.filter((channel) => channel.kind !== 'direct' && channel.kind !== 'announcements')
    if (list.length === 0) return
    if (list.some((channel) => channel.slug === activeSlug)) return
    const preferred =
      list.find((channel) => channel.kind === 'general' || channel.kind === 'announcements') ?? list[0]
    setActiveSlug(preferred.slug)
  }, [mode, channels, activeSlug])

  const scrollToEnd = useCallback(() => {
    const node = listRef.current
    if (node) node.scrollTop = node.scrollHeight
  }, [])

  // Load the open conversation and poll for new messages every 5 seconds.
  useEffect(() => {
    if (!activeSlug) return
    if (mode === 'inbox' && !threadOpen) return
    let cancelled = false
    let timer: number | undefined

    async function loadInitial() {
      setThreadLoading(true)
      setThreadError('')
      setMessages([])
      lastIdRef.current = 0
      try {
        const page = await communityApi.getMessages(activeSlug)
        if (cancelled) return
        setMessages(page.results)
        lastIdRef.current = page.results[page.results.length - 1]?.id ?? 0
        void communityApi.markRead(activeSlug, lastIdRef.current || undefined).catch(() => undefined)
        window.setTimeout(scrollToEnd, 0)
      } catch (error) {
        if (!cancelled) setThreadError(errorText(error, 'This conversation could not be loaded.'))
      } finally {
        if (!cancelled) setThreadLoading(false)
      }
    }

    async function poll() {
      if (cancelled) return
      if (document.hidden || lastIdRef.current <= 0) {
        timer = window.setTimeout(() => void poll(), POLL_MS)
        return
      }
      try {
        const page = await communityApi.getMessages(activeSlug, { after: lastIdRef.current })
        if (cancelled) return
        if (page.results.length > 0) {
          setMessages((current) => [
            ...current,
            ...page.results.filter((item) => !current.some((existing) => existing.id === item.id)),
          ])
          lastIdRef.current = page.results[page.results.length - 1].id
          void communityApi.markRead(activeSlug, lastIdRef.current).catch(() => undefined)
        }
      } catch {
        // Polling failures stay quiet; the next poll retries.
      }
      timer = window.setTimeout(() => void poll(), POLL_MS)
    }

    void loadInitial()
    timer = window.setTimeout(() => void poll(), POLL_MS)
    return () => {
      cancelled = true
      if (timer) window.clearTimeout(timer)
    }
  }, [activeSlug, mode, threadOpen, scrollToEnd])

  useEffect(() => {
    if (!initialMode) return
    setMode(initialMode)
    setThreadOpen(false)
    setDraft('')
    setMentionResults([])
    setMentionIds([])
  }, [initialMode])

  function chooseMode(next: HubMode) {
    setMode(next)
    setThreadOpen(false)
    setDraft('')
    setMentionResults([])
    setMentionIds([])
    if (next === 'inbox') {
      setActiveSlug(inbox[0]?.channelSlug ?? '')
    } else {
      setActiveSlug('')
    }
  }

  function openChannel(slug: string) {
    setActiveSlug(slug)
    setThreadOpen(true)
    setDraft('')
    setMentionResults([])
    setMentionIds([])
    setThreadError('')
  }

  function openThread(thread: CommunityInboxItem) {
    setActiveSlug(thread.channelSlug)
    setThreadOpen(true)
    setDraft('')
    setMentionResults([])
    setMentionIds([])
    setThreadError('')
    setInbox((current) =>
      current.map((item) => (item.channelSlug === thread.channelSlug ? { ...item, unreadCount: 0 } : item)),
    )
  }

  function backToList() {
    setThreadOpen(false)
    setThreadError('')
  }

  function handleDraftChange(value: string) {
    setDraft(value)
    const match = /(?:^|\s)@([A-Za-z0-9_.-]{1,40})$/.exec(value)
    if (!match) {
      setMentionResults([])
      return
    }
    communityExtras
      .searchMembers(match[1])
      .then((data) => setMentionResults(data.results))
      .catch(() => setMentionResults([]))
  }

  function insertMention(member: { id: number; username?: string; display_name: string }) {
    const handle = member.username || member.display_name
    setDraft((current) =>
      current.replace(/(?:^|\s)@([A-Za-z0-9_.-]{1,40})$/, (whole) => `${whole.startsWith(' ') ? ' ' : ''}@${handle} `),
    )
    setMentionIds((current) => (current.includes(member.id) ? current : [...current, member.id]))
    setMentionResults([])
  }

  async function handleSend(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const body = draft.trim()
    if (!body || !activeSlug) return
    if (body.length > 1000) {
      setComposerError('Keep messages under 1000 characters.')
      return
    }
    setSending(true)
    setComposerError('')
    setNotice('')
    try {
      const saved = await communityApi.sendMessage(
        activeSlug,
        body,
        null,
        mentionIds.length ? mentionIds : undefined,
      )
      setMessages((current) => [...current, saved])
      lastIdRef.current = Math.max(lastIdRef.current, saved.id)
      setDraft('')
      setMentionIds([])
      setMentionResults([])
      window.setTimeout(scrollToEnd, 0)
      setNotice('Message sent.')
    } catch (error) {
      setComposerError(errorText(error, 'Your message could not be sent. Please try again.'))
    } finally {
      setSending(false)
    }
  }

  useEffect(() => {
    if (!notice) return
    const timer = window.setTimeout(() => setNotice(''), 3500)
    return () => window.clearTimeout(timer)
  }, [notice])

  const activeChannel = channels.find((channel) => channel.slug === activeSlug)
  const activeThread = inbox.find((thread) => thread.channelSlug === activeSlug)
  const poolChannelUnread = channels
    .filter((channel) => channel.kind !== 'direct')
    .reduce((total, channel) => total + channel.unreadCount, 0)
  const inboxUnread = inbox.reduce((total, thread) => total + thread.unreadCount, 0)
  const activeTitle =
    mode === 'inbox'
      ? activeThread
        ? `@${activeThread.memberUsername || activeThread.memberName}`
        : 'Private inbox'
      : activeChannel?.name ?? (mode === 'announcements' ? 'Announcements' : 'Chat')

  return (
    <section aria-labelledby="studio-chat-title" className="studio-hub">
      <header className="studio-hub-heading">
        <div>
          <h2 id="studio-chat-title">Community chat</h2>
          <p>Talk with members in channels, answer private messages and post announcements.</p>
        </div>
        <button
          className="studio-membership-secondary"
          disabled={listLoading}
          onClick={() => void loadLists()}
          type="button"
        >
          <RefreshCw aria-hidden="true" size={14} /> Refresh
        </button>
      </header>

      <div className="studio-hub-cards" role="group" aria-label="Community entry points">
        <button
          aria-pressed={mode === 'channels'}
          className={`studio-hub-card${mode === 'channels' ? ' is-active' : ''}`}
          onClick={() => chooseMode('channels')}
          type="button"
        >
          <MessagesSquare aria-hidden="true" size={18} />
          <span>
            <strong>Chat</strong>
            <small>Channels for members</small>
          </span>
          {poolChannelUnread > 0 && <span className="studio-hub-count">{poolChannelUnread} new</span>}
        </button>
        <button
          aria-pressed={mode === 'inbox'}
          className={`studio-hub-card${mode === 'inbox' ? ' is-active' : ''}`}
          onClick={() => chooseMode('inbox')}
          type="button"
        >
          <MessageCircle aria-hidden="true" size={18} />
          <span>
            <strong>Inbox</strong>
            <small>Private messages from members</small>
          </span>
          {inboxUnread > 0 && <span className="studio-hub-count">{inboxUnread} unread</span>}
        </button>
        <button
          aria-pressed={mode === 'announcements'}
          className={`studio-hub-card${mode === 'announcements' ? ' is-active' : ''}`}
          onClick={() => chooseMode('announcements')}
          type="button"
        >
          <Megaphone aria-hidden="true" size={18} />
          <span>
            <strong>Announcements</strong>
            <small>Post news to all members</small>
          </span>
        </button>
      </div>

      <StudioSuccessNotice
        notice={notice ? { message: notice } : null}
        onDismiss={() => setNotice('')}
      />
      {listError && <p className="studio-membership-error" role="alert">{listError}</p>}

      <div className={`studio-hub-split${threadOpen ? ' has-thread' : ''}`}>
        <aside aria-label="Conversations" className="studio-hub-list">
          {listLoading && <p className="studio-reader-state" role="status">Loading conversations…</p>}

          {!listLoading && mode !== 'inbox' && visibleChannels.length === 0 && (
            <div className="studio-reader-state">No channels are available yet.</div>
          )}
          {!listLoading && mode !== 'inbox' && visibleChannels.map((channel) => (
            <button
              aria-current={activeSlug === channel.slug ? 'true' : undefined}
              className={`studio-hub-item${activeSlug === channel.slug ? ' is-active' : ''}`}
              key={channel.id}
              onClick={() => openChannel(channel.slug)}
              type="button"
            >
              <span>
                <strong>{channel.emoji ? `${channel.emoji} ` : ''}{channel.name}</strong>
                <small>{channel.kind === 'announcements' || channel.ownerOnlyPost ? 'Announcements' : 'Channel'}</small>
              </span>
              {channel.unreadCount > 0 && <span className="studio-hub-badge">{channel.unreadCount}</span>}
            </button>
          ))}

          {!listLoading && mode === 'inbox' && inbox.length === 0 && (
            <div className="studio-reader-state">No private messages yet.</div>
          )}
          {!listLoading && mode === 'inbox' && threads.map((thread) => (
            <button
              aria-current={activeSlug === thread.channelSlug ? 'true' : undefined}
              className={`studio-hub-item${activeSlug === thread.channelSlug ? ' is-active' : ''}`}
              key={thread.channelSlug}
              onClick={() => openThread(thread)}
              type="button"
            >
              <span>
                <strong>@{thread.memberUsername || thread.memberName}</strong>
                <small>{thread.lastMessage || 'No messages yet.'}</small>
              </span>
              {thread.unreadCount > 0 && <span className="studio-hub-badge">{thread.unreadCount}</span>}
            </button>
          ))}
        </aside>

        <div className="studio-hub-thread">
          <header className="studio-hub-thread-head">
            <button
              aria-label="Back to conversations"
              className="studio-hub-back"
              onClick={backToList}
              type="button"
            >
              <ArrowLeft aria-hidden="true" size={16} /> Back
            </button>
            <strong>{activeTitle}</strong>
            {activeSlug && (
              <a
                className="studio-dashboard-link"
                href={
                  mode === 'inbox'
                    ? `/community?channel=${encodeURIComponent(activeSlug)}&inbox=1`
                    : `/community?channel=${encodeURIComponent(activeSlug)}`
                }
              >
                Open full page
              </a>
            )}
          </header>

          {!activeSlug && (
            <p className="studio-hub-empty">
              <Bell aria-hidden="true" size={16} /> Pick a conversation to read and reply.
            </p>
          )}
          {activeSlug && !threadOpen && mode === 'inbox' && (
            <p className="studio-hub-empty">Pick a private conversation from the list.</p>
          )}
          {activeSlug && (mode !== 'inbox' || threadOpen) && (
            <>
              {threadLoading && <p className="studio-reader-state" role="status">Loading messages…</p>}
              {threadError && <p className="studio-membership-error" role="alert">{threadError}</p>}
              <div className="studio-hub-messages" ref={listRef}>
                {!threadLoading && messages.length === 0 && !threadError && (
                  <p className="studio-hub-empty">No messages yet. Start the conversation below.</p>
                )}
                {messages.map((message) => (
                  <article
                    className={`studio-hub-message${message.is_own ? ' is-own' : ''}`}
                    key={message.id}
                  >
                    <header>
                      <strong>{authorLabel(message)}</strong>
                      <time dateTime={message.created_at}>{nairobiTime(message.created_at)}</time>
                    </header>
                    <p>{message.deleted_at ? 'message removed' : message.body}</p>
                  </article>
                ))}
              </div>
              {composerError && (
                <p className="studio-membership-error" role="alert">{composerError}</p>
              )}
              {mentionResults.length > 0 && (
                <div aria-label="Mention suggestions" className="studio-hub-mentions" role="listbox">
                  {mentionResults.map((member) => (
                    <button
                      key={member.id}
                      onClick={() => insertMention(member)}
                      role="option"
                      type="button"
                    >
                      @{member.username || member.display_name}
                    </button>
                  ))}
                </div>
              )}
              <form className="studio-hub-composer" onSubmit={handleSend}>
                <label className="sr-only" htmlFor="studio-hub-draft">Write a message</label>
                <textarea
                  id="studio-hub-draft"
                  maxLength={1000}
                  onChange={(event) => handleDraftChange(event.target.value)}
                  placeholder="Write a message… Use @ to mention a member"
                  rows={2}
                  value={draft}
                />
                <button
                  aria-label="Send message"
                  className="studio-hub-send"
                  disabled={sending || !draft.trim()}
                  type="submit"
                >
                  <Send aria-hidden="true" size={16} />
                  <span>{sending ? 'Sending…' : 'Send'}</span>
                </button>
              </form>
            </>
          )}
        </div>
      </div>
    </section>
  )
}

export default StudioChatPanel
