import { rememberLoginIntent } from '../features/auth/postLoginRedirect'
import type { CSSProperties, ReactNode } from 'react'
import {
  ArrowDown,
  ArrowLeft,
  ArrowRight,
  ChevronDown,
  Inbox,
  LockKeyhole,
  Megaphone,
  MessageCircle,
  MoreHorizontal,
  Pin,
  RefreshCw,
  Send,
  Smile,
  Trash2,
  X,
} from 'lucide-react'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import type { FormEvent } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { useQueryClient } from '@tanstack/react-query'
import { ApiError } from '../features/auth/apiClient'
import { Input } from '../components/ui/StudioForm'
import { useAuth } from '../features/auth/useAuth'
import { REACTION_EMOJIS, communityApi } from '../features/community/communityApi'
import type { CommunityChannel, CommunityInboxItem, CommunityMessage } from '../features/community/communityApi'
import { communityQueryKeys, useCommunityChannels, useCommunityStatus } from '../features/community/communityQueries'
import { usePageMeta } from '../hooks/usePageMeta'
import { useSharedPoll } from '../lib/useSharedPoll'
import {
  backgroundPositionCss,
  communityExtras,
  overlayColor,
  resolveAppearance,
} from '../features/community/communityExtras'
import type { CommunityThemeSettings } from '../features/community/communityExtras'
import CommunityManageSheet from './CommunityManageSheet'
import './CommunityPage.css'

const QUICK_EMOJIS = ['😊', '😂', '❤️', '🙏', '👍', '👏', '🔥', '🎉']
const WELCOME_SEEN_KEY = 'journal-community-welcome-seen'

function nairobiTime(value: string): string {
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return ''
  return new Intl.DateTimeFormat('en-KE', {
    timeZone: 'Africa/Nairobi',
    hour: '2-digit',
    minute: '2-digit',
  }).format(date)
}

function nairobiDate(value: string): string {
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return ''
  return new Intl.DateTimeFormat('en-KE', {
    timeZone: 'Africa/Nairobi',
    day: 'numeric',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
  }).format(date)
}

function nairobiDayKey(value: string): string {
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return ''
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Africa/Nairobi',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(date)
}

function memberInitials(name: string): string {
  const parts = name.replace(/^@/, '').trim().split(/[\s._-]+/).filter(Boolean)
  if (parts.length === 0) return '?'
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase()
  return `${parts[0][0]}${parts[1][0]}`.toUpperCase()
}

function dayLabel(value: string): string {
  const key = nairobiDayKey(value)
  const now = new Date()
  const todayKey = nairobiDayKey(now.toISOString())
  const yesterday = new Date(now.getTime() - 24 * 60 * 60 * 1000)
  const yesterdayKey = nairobiDayKey(yesterday.toISOString())
  if (key === todayKey) return 'Today'
  if (key === yesterdayKey) return 'Yesterday'
  const date = new Date(value)
  return new Intl.DateTimeFormat('en-KE', {
    timeZone: 'Africa/Nairobi',
    day: 'numeric',
    month: 'long',
    year: 'numeric',
  }).format(date)
}

function errorText(error: unknown, fallback: string): string {
  if (error instanceof ApiError && error.status > 0 && error.status < 500 && error.message) {
    return error.message
  }
  return fallback
}

function renderBody(body: string): ReactNode {
  const parts = body.split(/(https?:\/\/[^\s<]+)/g)
  return parts.map((part, index) => {
    if (/^https?:\/\//.test(part)) {
      return (
        <a href={part} key={index} rel="noopener noreferrer nofollow" target="_blank">
          {part}
        </a>
      )
    }
    return <span key={index}>{part}</span>
  })
}

interface ReplyTarget {
  id: number
  body: string
  author: string
}

function useChannelMessages(slug: string, enabled: boolean) {
  const [messages, setMessages] = useState<CommunityMessage[]>([])
  const [pinned, setPinned] = useState<CommunityMessage[]>([])
  const [hasMore, setHasMore] = useState(false)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')
  const [unseenCount, setUnseenCount] = useState(0)

  const messagesRef = useRef<CommunityMessage[]>([])
  const loadingEarlierRef = useRef(false)
  const quietSinceRef = useRef(Date.now())
  const scrollToBottomRef = useRef<() => void>(() => undefined)

  const updateMessages = useCallback((updater: (current: CommunityMessage[]) => CommunityMessage[]) => {
    setMessages((current) => {
      const next = updater(current)
      messagesRef.current = next
      return next
    })
  }, [])

  const lastRealId = useCallback(() => {
    const real = [...messagesRef.current].reverse().find((message) => message.id > 0)
    return real?.id ?? 0
  }, [])

  useEffect(() => {
    if (!enabled) return
    let cancelled = false
    let timer: ReturnType<typeof setTimeout> | undefined

    async function initialLoad() {
      setLoading(true)
      setError('')
      setMessages([])
      messagesRef.current = []
      setPinned([])
      setUnseenCount(0)
      quietSinceRef.current = Date.now()
      try {
        const page = await communityApi.getMessages(slug)
        if (cancelled) return
        updateMessages(() => page.results)
        setPinned(page.pinned)
        setHasMore(page.has_more)
        if (page.results.length > 0) scrollToBottomRef.current()
        const highest = page.results[page.results.length - 1]?.id
        if (highest) void communityApi.markRead(slug, highest).catch(() => undefined)
      } catch (loadError) {
        if (!cancelled) {
          setError(errorText(loadError, 'The community could not be loaded. Please try again.'))
        }
      } finally {
        if (!cancelled) setLoading(false)
      }
    }

    void initialLoad()
    return () => {
      cancelled = true
      if (timer) clearTimeout(timer)
    }
  }, [slug, enabled, lastRealId, updateMessages])

  const chatPoll = useSharedPoll({
    key: `community:${slug}`,
    enabled,
    baseMs: 5000,
    poll: async () => {
      const after = lastRealId()
      if (after > 0) {
        const page = await communityApi.getMessages(slug, { after })
        const incoming = page.results.filter(
          (message) => !messagesRef.current.some((existing) => existing.id === message.id),
        )
        if (incoming.length > 0) {
          quietSinceRef.current = Date.now()
          updateMessages((current) => [...current, ...incoming])
          setUnseenCount((count) => count + incoming.length)
          const highest = incoming[incoming.length - 1].id
          void communityApi.markRead(slug, highest).catch(() => undefined)
        }
      }
      return Date.now() - quietSinceRef.current > 2 * 60 * 1000 ? 15000 : 5000
    },
  })

  const loadEarlier = useCallback(async () => {
    if (loadingEarlierRef.current) return
    const oldest = messagesRef.current.find((message) => message.id > 0)
    if (!oldest) return
    loadingEarlierRef.current = true
    try {
      const page = await communityApi.getMessages(slug, { before: oldest.id })
      updateMessages((current) => [...page.results, ...current])
      setHasMore(page.has_more)
    } catch {
      // Keep current list; user can retry.
    } finally {
      loadingEarlierRef.current = false
    }
  }, [slug, updateMessages])

  return {
    messages,
    pinned,
    hasMore,
    loading,
    error,
    unseenCount,
    setUnseenCount,
    loadEarlier,
    updateMessages,
    scrollToBottomRef,
    pollStalled: chatPoll.stalled,
    retryPoll: chatPoll.retry,
  }
}

function LockedPanel({ reason, passExpiresAt }: { reason: string; passExpiresAt: string | null }) {
  const title =
    reason === 'expired'
      ? 'Your pass has ended.'
      : reason === 'removed'
        ? 'Your community access is paused.'
        : reason === 'muted'
          ? 'You are muted for now.'
          : 'The community is for members.'
  const body =
    reason === 'expired'
      ? 'Renew to rejoin the community. Your history is kept and returns when you renew.'
      : reason === 'removed'
        ? 'The creator has removed this account from the community. Contact the creator if you think this is a mistake.'
        : reason === 'muted'
          ? 'You can read the conversation. Posting returns when your mute ends.'
          : 'Get a membership pass to join the conversation, read announcements and message the creator.'

  return (
    <section className="community-locked" aria-labelledby="community-locked-title">
      <span className="community-locked-icon" aria-hidden="true">
        <LockKeyhole size={22} />
      </span>
      <h2 id="community-locked-title">{title}</h2>
      <p>{body}</p>
      {passExpiresAt && reason === 'expired' && (
        <p className="community-locked-note">Your last pass ended on {nairobiDate(passExpiresAt)}.</p>
      )}
      <div className="community-locked-actions">
        {reason !== 'removed' && reason !== 'muted' && (
          <Link className="button button-primary" to="/membership">
            {reason === 'expired' ? 'Renew your pass' : 'Join with a pass'}
            <ArrowRight size={15} aria-hidden="true" />
          </Link>
        )}
        <Link className="button button-outline" to="/articles">
          Read the stories
        </Link>
      </div>
    </section>
  )
}

function MessageBubble({
  message,
  grouped,
  isManager,
  menuOpen,
  reactionPickerOpen,
  onToggleMenu,
  onToggleReactionPicker,
  onReply,
  onReact,
  onDelete,
  onReport,
  onHighlight,
  onDoubleTap,
}: {
  message: CommunityMessage
  grouped: boolean
  isManager: boolean
  menuOpen: boolean
  reactionPickerOpen: boolean
  onToggleMenu: () => void
  onToggleReactionPicker: () => void
  onReply: () => void
  onReact: (emoji: string) => void
  onDelete: () => void
  onReport: () => void
  onHighlight: () => void
  onDoubleTap: () => void
}) {
  const removed = Boolean(message.deleted_at)
  const authorName = message.author?.username || message.author?.display_name || 'Member'
  const roleLabel = message.author?.is_creator
    ? 'Creator'
    : message.author?.is_moderator
      ? 'Moderator'
      : null
  const heart = message.reactions.find((item) => item.emoji === '❤️')
  const otherReactions = message.reactions.filter((item) => item.emoji !== '❤️')

  return (
    <article
      className={`community-message${message.is_own ? ' is-own' : ''}${removed ? ' is-removed' : ''}${grouped ? ' is-grouped' : ''}`}
      data-testid="community-message"
      onDoubleClick={() => {
        if (!removed && message.id > 0) onDoubleTap()
      }}
    >
      {!grouped && (
        <span className="community-avatar" aria-hidden="true">
          {authorName.charAt(0).toUpperCase()}
        </span>
      )}
      {grouped && <span className="community-avatar-spacer" aria-hidden="true" />}
      <div className="community-bubble-wrap">
        <div className="community-bubble">
          {!grouped && (
            <header className="community-message-meta">
              <strong>@{authorName}</strong>
              {roleLabel && <span className="community-role-label">{roleLabel}</span>}
            </header>
          )}
          {message.reply_to_body && (
            <p className="community-reply-quote">Replying to: {message.reply_to_body}</p>
          )}
          <p className="community-message-body">{removed ? 'message removed' : renderBody(message.body)}</p>
          <footer className="community-bubble-meta">
            {message.pending && <span className="community-pending">Sending…</span>}
            <time dateTime={message.created_at}>{nairobiTime(message.created_at)}</time>
          </footer>
        </div>

        {!removed && message.id > 0 && (
          <>
            <button
              aria-label="Message menu"
              aria-expanded={menuOpen}
              className="community-bubble-more"
              onClick={onToggleMenu}
              type="button"
            >
              <MoreHorizontal size={16} aria-hidden="true" />
            </button>
            <div className="community-reactions" aria-label="Reactions">
              <button
                aria-label="React with a heart"
                aria-pressed={Boolean(heart?.reacted)}
                className={`community-reaction${heart?.reacted ? ' is-active' : ''}`}
                onClick={() => onReact('❤️')}
                type="button"
              >
                ❤️{heart && heart.count > 0 ? ` ${heart.count}` : ''}
              </button>
              {otherReactions.map((reaction) => (
                <button
                  aria-label={`React with ${reaction.emoji}`}
                  aria-pressed={reaction.reacted}
                  className={`community-reaction${reaction.reacted ? ' is-active' : ''}`}
                  key={reaction.emoji}
                  onClick={() => onReact(reaction.emoji)}
                  type="button"
                >
                  {reaction.emoji} {reaction.count}
                </button>
              ))}
              <button
                aria-label="More reactions"
                aria-expanded={reactionPickerOpen}
                className="community-reaction-add"
                onClick={onToggleReactionPicker}
                type="button"
              >
                <Smile size={13} aria-hidden="true" />
              </button>
            </div>
            {reactionPickerOpen && (
              <div className="community-reaction-picker" role="menu" aria-label="Choose a reaction">
                {REACTION_EMOJIS.map((emoji) => (
                  <button key={emoji} onClick={() => onReact(emoji)} role="menuitem" type="button">
                    {emoji}
                  </button>
                ))}
              </div>
            )}
            {menuOpen && (
              <div className="community-message-menu" role="menu" aria-label="Message actions">
                <button onClick={onReply} role="menuitem" type="button">Reply</button>
                {message.is_own && (
                  <button onClick={onDelete} role="menuitem" type="button">
                    <Trash2 size={13} aria-hidden="true" /> Delete
                  </button>
                )}
                {!message.is_own && (
                  <button onClick={onReport} role="menuitem" type="button">Report</button>
                )}
                {isManager && (
                  <>
                    <button onClick={onHighlight} role="menuitem" type="button">
                      <Pin size={13} aria-hidden="true" />
                      {message.pinned ? 'Remove highlight' : 'Highlight'}
                    </button>
                    {!message.is_own && (
                      <button onClick={onDelete} role="menuitem" type="button">
                        <Trash2 size={13} aria-hidden="true" /> Remove message
                      </button>
                    )}
                  </>
                )}
              </div>
            )}
          </>
        )}
        {message.failed && (
          <p className="community-message-failed" role="alert">Message not sent.</p>
        )}
      </div>
    </article>
  )
}

function CommunityPage() {
  usePageMeta(
    'Community — The Journal',
    'A members’ community for thoughtful conversation with the creator and other readers.',
  )
  const { isLoading: authLoading, user } = useAuth()
  const queryClient = useQueryClient()
  const [themeSettings, setThemeSettings] = useState<CommunityThemeSettings | null>(null)
  const [mentionResults, setMentionResults] = useState<Array<{ id: number; username?: string; display_name: string }>>([])
  const [mentionIds, setMentionIds] = useState<number[]>([])
  const [searchParams, setSearchParams] = useSearchParams()
  const statusQuery = useCommunityStatus(Boolean(user))
  const status = statusQuery.data
  const isMember = Boolean(status?.isMember)
  const isOwner = Boolean(user?.isPlatformOwner || user?.isPrimaryOwner)
  const channelsQuery = useCommunityChannels(Boolean(user && isMember))
  const channels: CommunityChannel[] = channelsQuery.data ?? []

  const [manageOpen, setManageOpen] = useState(false)
  const [welcomeDismissed, setWelcomeDismissed] = useState(false)
  const [emojiPickerOpen, setEmojiPickerOpen] = useState(false)
  const [openMenuId, setOpenMenuId] = useState<number | null>(null)
  const [reactionPickerId, setReactionPickerId] = useState<number | null>(null)
  const [keyboardOffset, setKeyboardOffset] = useState(0)
  const [inboxOpen, setInboxOpen] = useState(false)
  const [inboxThreads, setInboxThreads] = useState<CommunityInboxItem[]>([])
  const [inboxLoading, setInboxLoading] = useState(false)
  const [inboxError, setInboxError] = useState('')
  const [inboxSearch, setInboxSearch] = useState('')
  const [inboxUnreadOnly, setInboxUnreadOnly] = useState(false)
  const [selectedThread, setSelectedThread] = useState<CommunityInboxItem | null>(null)
  const inboxMessagesRef = useRef<HTMLDivElement | null>(null)
  const [threadMessages, setThreadMessages] = useState<CommunityMessage[]>([])
  const [threadLoading, setThreadLoading] = useState(false)
  const [threadReply, setThreadReply] = useState('')
  const [threadSending, setThreadSending] = useState(false)

  useEffect(() => {
    let active = true
    communityExtras
      .getSettings()
      .then((value) => {
        if (active) setThemeSettings(value)
      })
      .catch(() => {})
    return () => {
      active = false
    }
  }, [])

  // Keep the composer above the mobile keyboard.
  useEffect(() => {
    const viewport = window.visualViewport
    if (!viewport) return
    function update() {
      const offset = Math.max(0, window.innerHeight - viewport!.height - viewport!.offsetTop)
      setKeyboardOffset(offset > 80 ? offset : 0)
    }
    viewport.addEventListener('resize', update)
    viewport.addEventListener('scroll', update)
    return () => {
      viewport.removeEventListener('resize', update)
      viewport.removeEventListener('scroll', update)
    }
  }, [])

  const requestedSlug = searchParams.get('channel') || 'general'
  const activeSlug = channels.some((channel) => channel.slug === requestedSlug)
    ? requestedSlug
    : channels.find((channel) => channel.kind === 'general')?.slug ??
      channels[0]?.slug ??
      'general'
  const activeChannel = channels.find((channel) => channel.slug === activeSlug)
  const directChannel = channels.find((channel) => channel.kind === 'direct')
  const inboxUnreadCount = inboxThreads.reduce((total, thread) => total + thread.unreadCount, 0)

  const loadInbox = useCallback(async () => {
    setInboxLoading(true)
    setInboxError('')
    try {
      setInboxThreads(await communityApi.getOwnerInbox())
    } catch (inboxErrorValue) {
      setInboxError(errorText(inboxErrorValue, 'The inbox could not be loaded right now.'))
    } finally {
      setInboxLoading(false)
    }
  }, [])

  useEffect(() => {
    if (status?.isManager) void loadInbox()
  }, [status?.isManager, loadInbox])

  // Studio's "Open full page" passes ?inbox=1&channel=direct-<id>.
  const inboxRequested = searchParams.get('inbox') === '1'
  useEffect(() => {
    if (!inboxRequested || !status?.isManager) return
    setInboxOpen(true)
    void loadInbox()
  }, [inboxRequested, status?.isManager, loadInbox])

  useEffect(() => {
    if (!inboxRequested || !inboxOpen || !status?.isManager) return
    if (!requestedSlug.startsWith('direct-')) return
    if (selectedThread?.channelSlug === requestedSlug) return
    const match = inboxThreads.find((thread) => thread.channelSlug === requestedSlug)
    if (match) void openInboxThread(match)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [inboxRequested, inboxOpen, status?.isManager, requestedSlug, inboxThreads, selectedThread?.channelSlug])

  // The inbox is a full-screen sheet: lock the page behind it and close on Escape.
  useEffect(() => {
    if (!inboxOpen) return
    const previousOverflow = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    function handleKeyDown(event: KeyboardEvent) {
      if (event.key !== 'Escape') return
      setInboxOpen(false)
      setSelectedThread(null)
    }
    window.addEventListener('keydown', handleKeyDown)
    return () => {
      document.body.style.overflow = previousOverflow
      window.removeEventListener('keydown', handleKeyDown)
    }
  }, [inboxOpen])

  // Keep the newest message in view when a thread opens or a reply is added.
  useEffect(() => {
    const node = inboxMessagesRef.current
    if (node) node.scrollTop = node.scrollHeight
  }, [selectedThread?.channelSlug, threadLoading, threadMessages.length])

  async function openInboxThread(thread: CommunityInboxItem) {
    setSelectedThread(thread)
    setThreadLoading(true)
    setInboxError('')
    setThreadReply('')
    try {
      const page = await communityApi.getMessages(thread.channelSlug)
      setThreadMessages(page.results)
      void communityApi.markRead(thread.channelSlug).catch(() => undefined)
      setInboxThreads((current) =>
        current.map((item) =>
          item.channelSlug === thread.channelSlug ? { ...item, unreadCount: 0 } : item,
        ),
      )
    } catch (threadError) {
      setInboxError(errorText(threadError, 'This conversation could not be loaded.'))
    } finally {
      setThreadLoading(false)
    }
  }

  async function sendInboxReply(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!selectedThread) return
    const body = threadReply.trim()
    if (!body) return
    if (body.length > 1000) {
      setInboxError('Keep replies under 1000 characters.')
      return
    }
    setThreadSending(true)
    setInboxError('')
    try {
      const saved = await communityApi.sendMessage(selectedThread.channelSlug, body)
      setThreadMessages((current) => [...current, saved])
      setThreadReply('')
      void loadInbox()
    } catch (replyError) {
      setInboxError(errorText(replyError, 'Your reply could not be sent. Please try again.'))
    } finally {
      setThreadSending(false)
    }
  }

  async function markThreadUnread(thread: CommunityInboxItem) {
    try {
      const count = await communityApi.markInboxUnread(thread.channelSlug)
      setInboxThreads((current) =>
        current.map((item) =>
          item.channelSlug === thread.channelSlug
            ? { ...item, unreadCount: Math.max(1, count) }
            : item,
        ),
      )
    } catch (unreadError) {
      setInboxError(errorText(unreadError, 'The conversation could not be marked unread.'))
    }
  }

  async function toggleThreadResolved(thread: CommunityInboxItem) {
    try {
      const resolved = await communityApi.resolveInboxThread(thread.channelSlug)
      setInboxThreads((current) =>
        current.map((item) =>
          item.channelSlug === thread.channelSlug ? { ...item, resolved } : item,
        ),
      )
      setSelectedThread((current) =>
        current && current.channelSlug === thread.channelSlug ? { ...current, resolved } : current,
      )
    } catch (resolveError) {
      setInboxError(errorText(resolveError, 'The conversation could not be updated.'))
    }
  }

  function mentionThreadInGeneral(thread: CommunityInboxItem) {
    const handle = thread.memberUsername || thread.memberName
    setDraft(`@${handle} `)
    if (thread.memberId) {
      setMentionIds((current) => (current.includes(thread.memberId!) ? current : [...current, thread.memberId!]))
    }
    chooseChannel('general')
    setInboxOpen(false)
    setSelectedThread(null)
    window.setTimeout(() => textareaRef.current?.focus(), 0)
  }

  const {
    messages,
    pinned,
    hasMore,
    loading,
    error,
    unseenCount,
    setUnseenCount,
    loadEarlier,
    updateMessages,
    scrollToBottomRef,
    pollStalled,
    retryPoll,
  } = useChannelMessages(activeSlug, Boolean(user && isMember && activeChannel))

  const [draft, setDraft] = useState('')
  const [replyTarget, setReplyTarget] = useState<ReplyTarget | null>(null)
  const [sending, setSending] = useState(false)
  const [composerError, setComposerError] = useState('')
  const [notice, setNotice] = useState('')
  const [showNewButton, setShowNewButton] = useState(false)
  const listRef = useRef<HTMLDivElement>(null)
  const textareaRef = useRef<HTMLTextAreaElement>(null)
  const nearBottomRef = useRef(true)
  const previousCountRef = useRef(0)

  const welcomeText = themeSettings?.welcome_message?.trim() ?? ''
  const showWelcome = Boolean(welcomeText) && !welcomeDismissed

  useEffect(() => {
    if (!welcomeText) return
    let seen = ''
    try {
      seen = window.localStorage.getItem(WELCOME_SEEN_KEY) ?? ''
    } catch {
      seen = ''
    }
    setWelcomeDismissed(seen === welcomeText)
  }, [welcomeText])

  const scrollToBottom = useCallback(() => {
    const node = listRef.current
    if (!node) return
    node.scrollTop = node.scrollHeight
    nearBottomRef.current = true
    setShowNewButton(false)
    setUnseenCount(0)
  }, [setUnseenCount])

  useEffect(() => {
    scrollToBottomRef.current = scrollToBottom
  }, [scrollToBottom, scrollToBottomRef])

  useEffect(() => {
    const node = textareaRef.current
    if (!node) return
    node.style.height = 'auto'
    node.style.height = `${Math.min(node.scrollHeight, 140)}px`
  }, [draft])

  useEffect(() => {
    const count = messages.filter((message) => message.id > 0).length
    if (count > previousCountRef.current && previousCountRef.current > 0) {
      if (nearBottomRef.current) scrollToBottom()
      else setShowNewButton(true)
    }
    previousCountRef.current = count
  }, [messages, scrollToBottom])

  useEffect(() => {
    setReplyTarget(null)
    setComposerError('')
    setOpenMenuId(null)
    setReactionPickerId(null)
    setEmojiPickerOpen(false)
    previousCountRef.current = 0
  }, [activeSlug])

  useEffect(() => {
    if (!notice) return
    const timer = setTimeout(() => setNotice(''), 3000)
    return () => clearTimeout(timer)
  }, [notice])

  const orderedMessages = useMemo(() => messages, [messages])

  function handleScroll() {
    const node = listRef.current
    if (!node) return
    const distance = node.scrollHeight - node.scrollTop - node.clientHeight
    nearBottomRef.current = distance < 120
    if (nearBottomRef.current) setShowNewButton(false)
  }

  function chooseChannel(slug: string) {
    setSearchParams({ channel: slug }, { replace: true })
  }

  function dismissWelcome() {
    setWelcomeDismissed(true)
    try {
      if (welcomeText) window.localStorage.setItem(WELCOME_SEEN_KEY, welcomeText)
    } catch {
      // Storage can be unavailable in private mode; dismissing still works.
    }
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

  function insertEmoji(emoji: string) {
    setDraft((current) => `${current}${emoji}`)
    setEmojiPickerOpen(false)
    textareaRef.current?.focus()
  }

  async function handleSend(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const body = draft.trim()
    if (!body || !activeChannel) return
    if (body.length > 1000) {
      setComposerError('Keep messages under 1000 characters.')
      return
    }
    setComposerError('')
    const tempId = -Date.now()
    const optimistic: CommunityMessage = {
      id: tempId,
      channel: activeChannel.id,
      author: {
        id: user?.id ?? 0,
        username: user?.username || user?.displayName || 'You',
        display_name: user?.username || user?.displayName || 'You',
        is_creator: Boolean(user?.isPublicationManager),
      },
      body,
      reply_to: replyTarget?.id ?? null,
      reply_to_body: replyTarget?.body ?? null,
      pinned: false,
      is_pinned: false,
      deleted_at: null,
      reactions: [],
      is_own: true,
      created_at: new Date().toISOString(),
      pending: true,
    }
    updateMessages((current) => [...current, optimistic])
    setDraft('')
    const sentReply = replyTarget
    const sentMentions = mentionIds
    setReplyTarget(null)
    setMentionIds([])
    setMentionResults([])
    setEmojiPickerOpen(false)
    setSending(true)
    scrollToBottom()
    try {
      const saved = await communityApi.sendMessage(
        activeSlug,
        body,
        sentReply?.id,
        ...(sentMentions.length ? [sentMentions] : []),
      )
      updateMessages((current) => current.map((message) => (message.id === tempId ? saved : message)))
      void queryClient.invalidateQueries({ queryKey: communityQueryKeys.channels })
    } catch (sendError) {
      updateMessages((current) =>
        current.map((message) =>
          message.id === tempId ? { ...message, pending: false, failed: true } : message,
        ),
      )
      setComposerError(errorText(sendError, 'Your message could not be sent. Please try again.'))
    } finally {
      setSending(false)
    }
  }

  async function handleReact(message: CommunityMessage, emoji: string) {
    if (message.id <= 0) return
    setReactionPickerId(null)
    const existing = message.reactions.find((item) => item.emoji === emoji)
    const reacted = Boolean(existing?.reacted)
    updateMessages((current) =>
      current.map((item) => {
        if (item.id !== message.id) return item
        const reactions = item.reactions
          .map((reaction) =>
            reaction.emoji === emoji
              ? {
                  ...reaction,
                  reacted: !reacted,
                  count: Math.max(0, reaction.count + (reacted ? -1 : 1)),
                }
              : reaction,
          )
          .filter((reaction) => reaction.count > 0)
        if (!existing && !reacted) reactions.push({ emoji, count: 1, reacted: true })
        return { ...item, reactions }
      }),
    )
    try {
      await communityApi.toggleReaction(message.id, emoji)
    } catch (reactError) {
      setNotice(errorText(reactError, 'The reaction could not be saved.'))
    }
  }

  async function handleDelete(message: CommunityMessage) {
    if (message.id <= 0) return
    setOpenMenuId(null)
    if (!window.confirm('Remove this message? It will show as “message removed”.')) return
    try {
      if (status?.isManager && !message.is_own) await communityApi.moderate('delete', message.id)
      else await communityApi.deleteMessage(message.id)
      updateMessages((current) =>
        current.map((item) =>
          item.id === message.id
            ? { ...item, body: 'message removed', deleted_at: new Date().toISOString(), pinned: false }
            : item,
        ),
      )
    } catch (deleteError) {
      setNotice(errorText(deleteError, 'The message could not be removed.'))
    }
  }

  async function handleReport(message: CommunityMessage) {
    if (message.id <= 0) return
    setOpenMenuId(null)
    try {
      await communityApi.reportMessage(message.id, 'Reported from the community')
      setNotice('Thank you. The creator will review this message.')
    } catch (reportError) {
      setNotice(errorText(reportError, 'The report could not be sent.'))
    }
  }

  async function handleHighlight(message: CommunityMessage) {
    if (message.id <= 0) return
    setOpenMenuId(null)
    const nextPinned = !message.pinned
    try {
      await communityApi.moderate(nextPinned ? 'pin' : 'unpin', message.id)
      updateMessages((current) =>
        current.map((item) => (item.id === message.id ? { ...item, pinned: nextPinned, is_pinned: nextPinned } : item)),
      )
      setNotice(nextPinned ? 'Message highlighted at the top of this channel.' : 'Highlight removed.')
    } catch (pinError) {
      setNotice(errorText(pinError, 'The message could not be updated.'))
    }
  }

  const appearance = resolveAppearance(themeSettings?.appearance)
  const chatBackground =
    appearance.background_color || themeSettings?.theme.background || '#f6f2fb'
  const chatOverlay = overlayColor(chatBackground, appearance.overlay_opacity)
  const messagesBackdrop = appearance.background_image_url
    ? ({
        backgroundImage: `linear-gradient(${chatOverlay}, ${chatOverlay}), url("${appearance.background_image_url}")`,
        backgroundPosition: backgroundPositionCss(appearance.background_position),
        backgroundRepeat: 'no-repeat',
        backgroundSize: 'cover',
      } as CSSProperties)
    : ({ backgroundColor: chatBackground } as CSSProperties)

  const pageStyle = themeSettings
    ? ({
        '--community-accent': themeSettings.theme.accent,
        '--community-bg': chatBackground,
        '--community-surface': themeSettings.theme.surface,
        '--community-text': themeSettings.theme.text,
        '--community-keyboard-offset': `${keyboardOffset}px`,
      } as CSSProperties)
    : ({ '--community-keyboard-offset': `${keyboardOffset}px` } as CSSProperties)

  if (authLoading) {
    return (
      <section className="community-shell">
        <div className="community-skeleton" role="status">
          <span />
          <span />
          <span />
          <p>Loading the community…</p>
        </div>
      </section>
    )
  }

  if (!user) {
    return (
      <section className="community-page section-wrap" style={pageStyle}>
        <header className="community-hero">
          <span className="eyebrow">Members’ community</span>
          <h1>A quiet room for members.</h1>
          <p>Announcements, conversation and a direct line to the creator. Open to readers with an active membership pass.</p>
        </header>
        <section className="community-locked" aria-labelledby="community-locked-title">
          <span className="community-locked-icon" aria-hidden="true">
            <LockKeyhole size={22} />
          </span>
          <h2 id="community-locked-title">Log in to continue</h2>
          <p>The community is available to members with an active pass.</p>
          <div className="community-locked-actions">
            <Link
              className="button button-primary"
              onClick={() => rememberLoginIntent('/community', 'community')}
              to="/login?next=%2Fcommunity"
            >
              Log in <ArrowRight size={15} aria-hidden="true" />
            </Link>
            <Link className="button button-outline" to="/membership">See membership</Link>
          </div>
        </section>
      </section>
    )
  }

  return (
    <section className="community-page section-wrap" style={pageStyle}>
      {statusQuery.isPending && (
        <div className="community-skeleton" role="status">
          <span />
          <span />
          <span />
          <p>Checking your pass…</p>
        </div>
      )}

      {statusQuery.isError && (
        <div className="community-error" role="alert">
          <p>{errorText(statusQuery.error, 'The community is temporarily unavailable.')}</p>
          <button className="button button-outline" onClick={() => void statusQuery.refetch()} type="button">
            <RefreshCw size={15} aria-hidden="true" /> Try again
          </button>
        </div>
      )}

      {status && !isMember && (
        <LockedPanel reason={status.lockReason || 'no_pass'} passExpiresAt={status.passExpiresAt} />
      )}

      {status && isMember && (
        <div className="community-chat">
          <header className="community-chat-header">
            <div className="community-chat-title">
              <span className="community-chat-emoji" aria-hidden="true">{themeSettings?.emoji || '💬'}</span>
              <div>
                <h2>{themeSettings?.name || 'Community'}</h2>
                {themeSettings?.tagline && <p>{themeSettings.tagline}</p>}
              </div>
            </div>
            <div className="community-header-actions">
              <label className="community-channel-switcher">
                <span className="sr-only">Channel</span>
                <select
                  aria-label="Channel"
                  onChange={(event) => chooseChannel(event.target.value)}
                  value={activeSlug}
                >
                  {channels.map((channel) => (
                    <option key={channel.id} value={channel.slug}>
                      {channel.kind === 'direct'
                        ? (status.isManager ? channel.name : 'Message the creator')
                        : channel.name}
                      {channel.unreadCount > 0 ? ` (${channel.unreadCount})` : ''}
                    </option>
                  ))}
                </select>
                <ChevronDown size={15} aria-hidden="true" />
              </label>
              {status.isManager && (
                <button
                  aria-expanded={inboxOpen}
                  className="community-header-button community-inbox-button"
                  onClick={() => {
                    setInboxOpen((open) => !open)
                    setSelectedThread(null)
                    void loadInbox()
                  }}
                  type="button"
                >
                  <Inbox aria-hidden="true" size={16} />
                  <span>Inbox</span>
                  {inboxUnreadCount > 0 && (
                    <span className="community-inbox-badge">
                      {inboxUnreadCount}
                      <span className="sr-only"> unread</span>
                    </span>
                  )}
                </button>
              )}
              {status.isManager && (
                <button
                  aria-label="Community menu"
                  className="community-header-button community-icon-button"
                  onClick={() => setManageOpen(true)}
                  type="button"
                >
                  <MoreHorizontal size={17} aria-hidden="true" />
                  <span>Manage</span>
                </button>
              )}
            </div>
          </header>

          {inboxOpen && status.isManager && (
            <div className="community-inbox-overlay" role="presentation">
              <section
                aria-label="Inbox"
                aria-modal="true"
                className="community-inbox-shell"
                role="dialog"
              >
                <header className="community-inbox-head">
                  <div className="community-inbox-head-title">
                    <span aria-hidden="true" className="community-inbox-mark">
                      <Inbox size={18} />
                    </span>
                    <div>
                      <strong>
                        {selectedThread
                          ? `@${selectedThread.memberUsername || selectedThread.memberName}`
                          : 'Inbox'}
                      </strong>
                      <span>
                        {selectedThread
                          ? selectedThread.memberName
                          : `${inboxThreads.length} conversation${inboxThreads.length === 1 ? '' : 's'}`}
                      </span>
                    </div>
                  </div>
                  <div className="community-inbox-head-actions">
                    {selectedThread && (
                      <button
                        className="community-inbox-text-button community-inbox-all"
                        onClick={() => setSelectedThread(null)}
                        type="button"
                      >
                        All conversations
                      </button>
                    )}
                    <button
                      aria-label="Close inbox"
                      className="community-inbox-close"
                      onClick={() => {
                        setInboxOpen(false)
                        setSelectedThread(null)
                      }}
                      type="button"
                    >
                      <X aria-hidden="true" size={18} />
                      <span>Close</span>
                    </button>
                  </div>
                </header>

                {inboxError && (
                  <p className="community-inbox-error" role="alert">{inboxError}</p>
                )}

                <div className="community-inbox-body">
                  <div
                    className={`community-inbox-list-pane${selectedThread ? ' is-hidden-mobile' : ''}`}
                  >
                    <div className="community-inbox-filters">
                      <Input
                        aria-label="Search conversations"
                        onChange={(event) => setInboxSearch(event.target.value)}
                        placeholder="Search by username or message"
                        type="search"
                        value={inboxSearch}
                      />
                      <button
                        aria-pressed={inboxUnreadOnly}
                        className={`community-inbox-filter${inboxUnreadOnly ? ' is-active' : ''}`}
                        onClick={() => setInboxUnreadOnly((value) => !value)}
                        type="button"
                      >
                        Unread
                      </button>
                    </div>
                    <div className="community-inbox-thread-list">
                      {inboxLoading && inboxThreads.length === 0 && (
                        <p className="community-inbox-empty" role="status">
                          Loading conversations…
                        </p>
                      )}
                      {!inboxLoading &&
                        (() => {
                          const query = inboxSearch.trim().replace(/^@/, '').toLowerCase()
                          const visible = inboxThreads.filter((thread) => {
                            if (inboxUnreadOnly && thread.unreadCount === 0) return false
                            if (!query) return true
                            return [thread.memberUsername, thread.memberName, thread.lastMessage]
                              .filter(Boolean)
                              .some((value) => value.toLowerCase().includes(query))
                          })
                          if (visible.length === 0) {
                            return (
                              <p className="community-inbox-empty">
                                {inboxUnreadOnly ? 'No unread conversations.' : 'No private messages yet.'}
                              </p>
                            )
                          }
                          return visible.map((thread) => (
                            <button
                              aria-current={
                                selectedThread?.channelSlug === thread.channelSlug ? 'true' : undefined
                              }
                              className={`community-inbox-thread${thread.unreadCount > 0 ? ' is-unread' : ''}`}
                              key={thread.channelSlug}
                              onClick={() => void openInboxThread(thread)}
                              type="button"
                            >
                              <span aria-hidden="true" className="community-avatar">
                                {memberInitials(thread.memberUsername || thread.memberName)}
                              </span>
                              <span className="community-inbox-thread-copy">
                                <span className="community-inbox-thread-top">
                                  <strong>@{thread.memberUsername || thread.memberName}</strong>
                                  {thread.lastMessageAt && (
                                    <time dateTime={thread.lastMessageAt}>
                                      {nairobiDate(thread.lastMessageAt)}
                                    </time>
                                  )}
                                </span>
                                <span className="community-inbox-preview">
                                  {thread.lastMessage || 'No messages yet'}
                                </span>
                                {thread.resolved && (
                                  <span className="community-inbox-resolved">Resolved</span>
                                )}
                              </span>
                              {thread.unreadCount > 0 && (
                                <span
                                  aria-label={`${thread.unreadCount} unread`}
                                  className="community-inbox-dot"
                                />
                              )}
                            </button>
                          ))
                        })()}
                    </div>
                  </div>

                  <div
                    className={`community-inbox-thread-pane${selectedThread ? '' : ' is-hidden-mobile'}`}
                  >
                    {!selectedThread ? (
                      <div className="community-inbox-placeholder">
                        <Inbox aria-hidden="true" size={26} />
                        <p>Choose a conversation to read and reply.</p>
                      </div>
                    ) : (
                      <div className="community-inbox-thread-view">
                        <div className="community-inbox-thread-bar">
                          <button
                            aria-label="Back to conversations"
                            className="community-inbox-back"
                            onClick={() => setSelectedThread(null)}
                            type="button"
                          >
                            <ArrowLeft aria-hidden="true" size={16} />
                            <span>Conversations</span>
                          </button>
                          <div className="community-inbox-thread-actions">
                            <button
                              className="community-inbox-text-button"
                              onClick={() => void markThreadUnread(selectedThread)}
                              type="button"
                            >
                              Mark unread
                            </button>
                            <button
                              className="community-inbox-text-button"
                              onClick={() => void toggleThreadResolved(selectedThread)}
                              type="button"
                            >
                              {selectedThread.resolved ? 'Reopen' : 'Mark resolved'}
                            </button>
                            <button
                              className="community-inbox-text-button"
                              onClick={() => mentionThreadInGeneral(selectedThread)}
                              type="button"
                            >
                              Mention in General
                            </button>
                          </div>
                        </div>
                        <div
                          aria-label="Conversation messages"
                          className="community-inbox-messages"
                          ref={inboxMessagesRef}
                          role="log"
                        >
                          {threadLoading && (
                            <p className="community-inbox-empty" role="status">
                              Loading conversation…
                            </p>
                          )}
                          {!threadLoading && threadMessages.length === 0 && (
                            <p className="community-inbox-empty">
                              No messages in this conversation yet.
                            </p>
                          )}
                          {threadMessages.map((message, index) => {
                            const previous = threadMessages[index - 1]
                            const separator =
                              !previous ||
                              nairobiDayKey(previous.created_at) !== nairobiDayKey(message.created_at)
                            const author =
                              message.author?.username || message.author?.display_name || 'Member'
                            return (
                              <div key={message.id}>
                                {separator && (
                                  <div className="community-day-separator">
                                    <span>{dayLabel(message.created_at)}</span>
                                  </div>
                                )}
                                <div
                                  className={`community-inbox-message${message.is_own ? ' is-own' : ''}`}
                                >
                                  {!message.is_own && <strong>@{author}</strong>}
                                  <p>{message.deleted_at ? 'message removed' : message.body}</p>
                                  <time dateTime={message.created_at}>
                                    {nairobiTime(message.created_at)}
                                  </time>
                                </div>
                              </div>
                            )
                          })}
                        </div>
                        <form
                          className="community-inbox-composer"
                          onSubmit={(event) => void sendInboxReply(event)}
                        >
                          <label className="sr-only" htmlFor="community-inbox-reply">
                            Reply to {selectedThread.memberUsername || selectedThread.memberName}
                          </label>
                          <textarea
                            id="community-inbox-reply"
                            maxLength={1000}
                            onChange={(event) => setThreadReply(event.target.value)}
                            placeholder="Write a reply…"
                            rows={2}
                            value={threadReply}
                          />
                          <button
                            className="button button-primary"
                            disabled={threadSending || !threadReply.trim()}
                            type="submit"
                          >
                            {threadSending ? 'Sending…' : 'Send reply'}
                          </button>
                        </form>
                      </div>
                    )}
                  </div>
                </div>
              </section>
            </div>
          )}

          <div className="community-chat-body">
            <aside className="community-salon-rail">
              <span className="pr-eyebrow">The salon</span>
              <h1>Community</h1>
              <nav aria-label="Community channels" className="community-channel-list">
              {channels
                .filter((channel) => !(channel.kind === 'direct' && !status.isManager))
                .map((channel) => (
                <button
                  aria-current={channel.slug === activeSlug ? 'page' : undefined}
                  className={`community-channel-item${channel.slug === activeSlug ? ' is-active' : ''}`}
                  key={channel.id}
                  onClick={() => chooseChannel(channel.slug)}
                  type="button"
                >
                  <span>
                    {channel.kind === 'announcements' ? (
                      <Megaphone aria-hidden="true" size={14} />
                    ) : channel.kind === 'direct' ? (
                      <span aria-hidden="true">✉️</span>
                    ) : (
                      <span aria-hidden="true">{channel.emoji || '#'}</span>
                    )}{' '}
                    {channel.kind === 'direct'
                      ? (status.isManager ? channel.name : 'Message the creator')
                      : channel.name}
                  </span>
                  {channel.unreadCount > 0 && (
                    <span className="community-unread">
                      {channel.unreadCount}
                      <span className="sr-only"> unread</span>
                    </span>
                  )}
                </button>
              ))}
              {!status.isManager && directChannel && (
                <button
                  className="community-message-creator"
                  onClick={() => chooseChannel(directChannel.slug)}
                  type="button"
                >
                  <Inbox aria-hidden="true" size={15} /> Message the creator
                </button>
              )}
              </nav>
            </aside>

            <aside aria-label="Salon highlights and house rules" className="community-salon-panel">
              {pinned.length > 0 && (
                <section className="community-salon-block">
                  <h2>Highlighted</h2>
                  {pinned.map((message) => (
                    <p key={message.id}>
                      <strong>{message.author?.username || message.author?.display_name || 'Creator'}:</strong>{' '}
                      {message.body}
                    </p>
                  ))}
                </section>
              )}
              <section className="community-salon-block">
                <h2>House rules</h2>
                <ul>
                  <li>Be kind and read before you reply.</li>
                  <li>Stay close to the topic of the thread.</li>
                  <li>No spam, no personal attacks, no sharing private details.</li>
                </ul>
              </section>
              {status.isManager && (
                <p className="community-salon-note">
                  You can open {status.isManager ? 'the Inbox' : 'messages'} and the
                  moderation menu from the bar at the top of the chat.
                </p>
              )}
            </aside>

            <div className="community-panel" aria-live="polite">
              {status.muted && !status.isManager && (
                <p className="community-notice" role="status">
                  You are muted{status.mutedUntil ? ` until ${nairobiDate(status.mutedUntil)}` : ''}. You can read messages, but posting is paused.
                </p>
              )}
              {notice && <p className="community-notice" role="status">{notice}</p>}
              {showWelcome && (
                <aside className="community-welcome" aria-label="Welcome message">
                  <p>{welcomeText}</p>
                  <button aria-label="Dismiss welcome message" onClick={dismissWelcome} type="button">
                    <X size={15} aria-hidden="true" />
                  </button>
                </aside>
              )}

              <div
                aria-label="Messages"
                className={`community-messages${appearance.message_style === 'MINIMAL' ? ' is-minimal' : ''}`}
                onScroll={handleScroll}
                ref={listRef}
                role="log"
                style={messagesBackdrop}
              >
                {loading && (
                  <div className="community-skeleton" role="status">
                    <span />
                    <span />
                    <span />
                    <p>Loading messages…</p>
                  </div>
                )}
                {pollStalled && (
                  <div className="community-error" role="status">
                    <p>Reconnecting…</p>
                    <button className="button button-outline" onClick={retryPoll} type="button">
                      Retry
                    </button>
                  </div>
                )}
                {error && (
                  <div className="community-error" role="alert">
                    <p>{error}</p>
                    <button className="button button-outline" onClick={() => chooseChannel(activeSlug)} type="button">
                      Try again
                    </button>
                  </div>
                )}
                {!loading && !error && hasMore && (
                  <button className="community-load-earlier" onClick={() => void loadEarlier()} type="button">
                    Load earlier messages
                  </button>
                )}
                {!loading && !error && messages.length === 0 && (
                  <div className="community-empty">
                    <MessageCircle size={26} aria-hidden="true" />
                    <h2>Be the first to say hello.</h2>
                    <p>
                      {activeChannel?.ownerOnlyPost && !status.isManager
                        ? 'The creator will post announcements here.'
                        : 'Share a thought with the room.'}
                    </p>
                  </div>
                )}
                {orderedMessages.map((message, index) => {
                  const previous = orderedMessages[index - 1]
                  const separator = !previous || nairobiDayKey(previous.created_at) !== nairobiDayKey(message.created_at)
                  const grouped =
                    Boolean(previous) &&
                    !separator &&
                    previous?.author?.id === message.author?.id &&
                    previous?.reply_to_body === message.reply_to_body &&
                    Math.abs(new Date(message.created_at).getTime() - new Date(previous.created_at).getTime()) < 5 * 60 * 1000
                  return (
                    <div key={message.id}>
                      {separator && <div className="community-day-separator"><span>{dayLabel(message.created_at)}</span></div>}
                      <MessageBubble
                        grouped={grouped}
                        isManager={Boolean(status.isManager)}
                        menuOpen={openMenuId === message.id}
                        message={message}
                        onDelete={() => void handleDelete(message)}
                        onDoubleTap={() => void handleReact(message, '❤️')}
                        onHighlight={() => void handleHighlight(message)}
                        onReact={(emoji) => void handleReact(message, emoji)}
                        onReply={() => {
                          setOpenMenuId(null)
                          setReplyTarget({
                            id: message.id,
                            body: message.body.slice(0, 120),
                            author: message.author?.username || message.author?.display_name || 'Member',
                          })
                          textareaRef.current?.focus()
                        }}
                        onReport={() => void handleReport(message)}
                        onToggleMenu={() => {
                          setReactionPickerId(null)
                          setOpenMenuId(openMenuId === message.id ? null : message.id)
                        }}
                        onToggleReactionPicker={() => {
                          setOpenMenuId(null)
                          setReactionPickerId(reactionPickerId === message.id ? null : message.id)
                        }}
                        reactionPickerOpen={reactionPickerId === message.id}
                      />
                    </div>
                  )
                })}
              </div>

              {showNewButton && unseenCount > 0 && (
                <button className="community-new-button" onClick={scrollToBottom} type="button">
                  <ArrowDown size={14} aria-hidden="true" /> {unseenCount} new message{unseenCount === 1 ? '' : 's'}
                </button>
              )}

              <form className="community-composer" onSubmit={(event) => void handleSend(event)}>
                {replyTarget && (
                  <div className="community-reply-preview">
                    <span>Replying to {replyTarget.author}: {replyTarget.body}</span>
                    <button aria-label="Cancel reply" onClick={() => setReplyTarget(null)} type="button">
                      <X size={14} aria-hidden="true" />
                    </button>
                  </div>
                )}
                {composerError && <p className="community-composer-error" role="alert">{composerError}</p>}
                {status.muted && !status.isManager ? (
                  <p className="community-composer-locked">You are muted. You can read the conversation but cannot post right now.</p>
                ) : activeChannel?.ownerOnlyPost && !status.isManager ? (
                  <p className="community-composer-locked">Only the creator and moderators can post in this channel.</p>
                ) : (
                  <>
                    {mentionResults.length > 0 && (
                      <div aria-label="Mention suggestions" className="community-mentions" role="listbox">
                        {mentionResults.map((member) => (
                          <button
                            key={member.id}
                            onMouseDown={(event) => event.preventDefault()}
                            onClick={() => insertMention(member)}
                            role="option"
                            type="button"
                          >
                            @{member.username || member.display_name}
                          </button>
                        ))}
                      </div>
                    )}
                    {emojiPickerOpen && (
                      <div aria-label="Emoji" className="community-emoji-picker" role="menu">
                        {QUICK_EMOJIS.map((emoji) => (
                          <button key={emoji} onClick={() => insertEmoji(emoji)} role="menuitem" type="button">
                            {emoji}
                          </button>
                        ))}
                      </div>
                    )}
                    <div className="community-composer-row">
                      <button
                        aria-label="Add emoji"
                        aria-expanded={emojiPickerOpen}
                        className="community-emoji-button"
                        onClick={() => setEmojiPickerOpen((open) => !open)}
                        type="button"
                      >
                        <Smile size={19} aria-hidden="true" />
                      </button>
                      <label className="sr-only" htmlFor="community-composer-input">Write a message</label>
                      <textarea
                        id="community-composer-input"
                        maxLength={1000}
                        onChange={(event) => handleDraftChange(event.target.value)}
                        onKeyDown={(event) => {
                          if (event.key === 'Enter' && !event.shiftKey) {
                            event.preventDefault()
                            const form = event.currentTarget.form
                            if (form && !sending && draft.trim()) form.requestSubmit()
                          }
                        }}
                        placeholder="Write a message…"
                        ref={textareaRef}
                        rows={1}
                        value={draft}
                      />
                      <button
                        aria-label="Send message"
                        className="button button-primary community-send"
                        disabled={sending || !draft.trim()}
                        type="submit"
                      >
                        <Send size={17} aria-hidden="true" />
                      </button>
                    </div>
                  </>
                )}
                <p className="community-composer-hint">
                  Plain text and emoji only. {draft.length}/1000 · Times shown in Nairobi (EAT).
                </p>
              </form>
            </div>
          </div>
        </div>
      )}

      {status?.isManager && (
        <CommunityManageSheet isOwner={isOwner} onClose={() => setManageOpen(false)} open={manageOpen} />
      )}
    </section>
  )
}

export default CommunityPage