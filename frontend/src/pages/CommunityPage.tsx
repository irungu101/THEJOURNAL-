import type { CSSProperties } from 'react'
import {
  ArrowDown,
  ArrowRight,
  Check,
  Flag,
  LockKeyhole,
  MessageCircle,
  Pin,
  RefreshCw,
  Send,
  Trash2,
  X,
} from 'lucide-react'
import { useCallback, useEffect, useRef, useState } from 'react'
import type { FormEvent } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { useQueryClient } from '@tanstack/react-query'
import { ApiError } from '../features/auth/apiClient'
import { useAuth } from '../features/auth/useAuth'
import {
  REACTION_EMOJIS,
  communityApi,
} from '../features/community/communityApi'
import type {
  CommunityChannel,
  CommunityMessage,
} from '../features/community/communityApi'
import {
  communityQueryKeys,
  useCommunityChannels,
  useCommunityStatus,
} from '../features/community/communityQueries'
import { usePageMeta } from '../hooks/usePageMeta'
import './CommunityPage.css'
import { communityExtras } from '../features/community/communityExtras'
import type { CommunityThemeSettings } from '../features/community/communityExtras'
import { CommunityPolls } from '../features/community/CommunityPolls'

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

function errorText(error: unknown, fallback: string): string {
  if (error instanceof ApiError && error.status > 0 && error.status < 500 && error.message) {
    return error.message
  }
  return fallback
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
  const visibleRef = useRef(typeof document === 'undefined' ? true : !document.hidden)
  const quietSinceRef = useRef(Date.now())
  const scrollToBottomRef = useRef<() => void>(() => undefined)

  const updateMessages = useCallback(
    (updater: (current: CommunityMessage[]) => CommunityMessage[]) => {
      setMessages((current) => {
        const next = updater(current)
        messagesRef.current = next
        return next
      })
    },
    [],
  )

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
        if (page.results.length > 0) {
          scrollToBottomRef.current()
        }
        const highest = page.results[page.results.length - 1]?.id
        if (highest) {
          void communityApi.markRead(slug, highest).catch(() => undefined)
        }
      } catch (loadError) {
        if (!cancelled) {
          setError(errorText(loadError, 'The community could not be loaded. Please try again.'))
        }
      } finally {
        if (!cancelled) setLoading(false)
      }
    }

    async function poll() {
      if (cancelled) return
      if (document.hidden) {
        schedule(5000)
        return
      }
      const after = lastRealId()
      if (after > 0) {
        try {
          const page = await communityApi.getMessages(slug, { after })
          if (cancelled) return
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
        } catch {
          // Polling failures stay quiet; the next poll retries.
        }
      }
      const quietFor = Date.now() - quietSinceRef.current
      schedule(quietFor > 2 * 60 * 1000 ? 15000 : 5000)
    }

    function schedule(delay: number) {
      if (cancelled) return
      if (timer) clearTimeout(timer)
      timer = setTimeout(() => void poll(), delay)
    }

    function handleVisibility() {
      visibleRef.current = !document.hidden
      if (visibleRef.current && !cancelled) {
        if (timer) clearTimeout(timer)
        void poll()
      }
    }

    void initialLoad()
    schedule(5000)
    document.addEventListener('visibilitychange', handleVisibility)
    return () => {
      cancelled = true
      if (timer) clearTimeout(timer)
      document.removeEventListener('visibilitychange', handleVisibility)
    }
  }, [slug, enabled, lastRealId, updateMessages])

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
  }
}

function LockedPanel({
  reason,
  passExpiresAt,
}: {
  reason: string
  passExpiresAt: string | null
}) {
  const title =
    reason === 'expired'
      ? 'Your pass has ended.'
      : reason === 'removed'
        ? 'Your community access is paused.'
        : 'The community is for members.'
  const body =
    reason === 'expired'
      ? 'Renew to rejoin the community. Your history is kept and returns when you renew.'
      : reason === 'removed'
        ? 'The creator has removed this account from the community. Contact the creator if you think this is a mistake.'
        : 'Get a membership pass to join the conversation, read announcements and message the creator.'

  return (
    <section className="community-locked" aria-labelledby="community-locked-title">
      <span className="community-locked-icon" aria-hidden="true">
        <LockKeyhole size={22} />
      </span>
      <h2 id="community-locked-title">{title}</h2>
      <p>{body}</p>
      {passExpiresAt && reason === 'expired' && (
        <p className="community-locked-note">
          Your last pass ended on {nairobiDate(passExpiresAt)}.
        </p>
      )}
      <div className="community-locked-actions">
        {reason !== 'removed' && (
          <Link className="button button-primary" to="/membership">
            {reason === 'expired' ? 'Renew your pass' : 'Get a membership pass'}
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

function GuidelinesCard({ onAccept, saving }: { onAccept: () => void; saving: boolean }) {
  return (
    <aside className="community-guidelines" aria-labelledby="community-guidelines-title">
      <h2 id="community-guidelines-title">A few simple guidelines</h2>
      <ul>
        <li>Be respectful. Disagree with ideas, not with people.</li>
        <li>No spam, and no repeated messages.</li>
        <li>Do not share paid content outside the publication.</li>
      </ul>
      <button
        className="button button-primary"
        disabled={saving}
        onClick={onAccept}
        type="button"
      >
        <Check size={15} aria-hidden="true" />
        {saving ? 'Saving…' : 'I agree. Let me in.'}
      </button>
    </aside>
  )
}

function MessageRow({
  message,
  isManager,
  onReply,
  onReact,
  onDelete,
  onReport,
  onPin,
}: {
  message: CommunityMessage
  isManager: boolean
  onReply: (message: CommunityMessage) => void
  onReact: (message: CommunityMessage, emoji: string) => void
  onDelete: (message: CommunityMessage) => void
  onReport: (message: CommunityMessage) => void
  onPin: (message: CommunityMessage, pin: boolean) => void
}) {
  const removed = Boolean(message.deleted_at)
  const authorName = message.author?.username || message.author?.display_name || 'Member'
  return (
    <article
      className={`community-message${message.is_own ? ' is-own' : ''}${removed ? ' is-removed' : ''}`}
      data-testid="community-message"
    >
      <span className="community-avatar" aria-hidden="true">
        {authorName.charAt(0).toUpperCase()}
      </span>
      <div className="community-message-main">
        <header className="community-message-meta">
          <strong>{authorName}</strong>
          {message.author?.is_creator && (
            <span className="community-creator-badge">Creator</span>
          )}
          <time dateTime={message.created_at}>{nairobiTime(message.created_at)}</time>
          {message.pending && <span className="community-pending">Sending…</span>}
        </header>
        {message.reply_to_body && (
          <p className="community-reply-quote">
            Replying to: {message.reply_to_body}
          </p>
        )}
        <p className="community-message-body">{message.body}</p>
        {!removed && message.id > 0 && (
          <footer className="community-message-actions">
            <div className="community-reactions" aria-label="Reactions">
              {REACTION_EMOJIS.map((emoji) => {
                const reaction = message.reactions.find((item) => item.emoji === emoji)
                return (
                  <button
                    aria-label={`React with ${emoji}`}
                    aria-pressed={Boolean(reaction?.reacted)}
                    className={`community-reaction${reaction?.reacted ? ' is-active' : ''}`}
                    key={emoji}
                    onClick={() => onReact(message, emoji)}
                    type="button"
                  >
                    <span aria-hidden="true">{emoji}</span>
                    {reaction && reaction.count > 0 && <span>{reaction.count}</span>}
                  </button>
                )
              })}
            </div>
            <div className="community-message-tools">
              <button onClick={() => onReply(message)} type="button">
                Reply
              </button>
              {message.is_own && (
                <button onClick={() => onDelete(message)} type="button">
                  <Trash2 size={13} aria-hidden="true" /> Delete
                </button>
              )}
              {!message.is_own && (
                <button onClick={() => onReport(message)} type="button">
                  <Flag size={13} aria-hidden="true" /> Report
                </button>
              )}
              {isManager && (
                <>
                  <button onClick={() => onPin(message, !message.pinned)} type="button">
                    <Pin size={13} aria-hidden="true" />
                    {message.pinned ? 'Unpin' : 'Pin'}
                  </button>
                  {!message.is_own && (
                    <button onClick={() => onDelete(message)} type="button">
                      <Trash2 size={13} aria-hidden="true" /> Remove
                    </button>
                  )}
                </>
              )}
            </div>
          </footer>
        )}
        {message.failed && (
          <p className="community-message-failed" role="alert">
            Message not sent.
          </p>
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
  const channelsQuery = useCommunityChannels(Boolean(user && isMember))
  const channels: CommunityChannel[] = channelsQuery.data ?? []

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

  const requestedSlug = searchParams.get('channel') || 'general'
  const activeSlug = channels.some((channel) => channel.slug === requestedSlug)
    ? requestedSlug
    : channels.find((channel) => channel.kind === 'general')?.slug ??
      channels[0]?.slug ??
      'general'
  const activeChannel = channels.find((channel) => channel.slug === activeSlug)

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
  } = useChannelMessages(activeSlug, Boolean(user && isMember && activeChannel))

  const [draft, setDraft] = useState('')
  const [replyTarget, setReplyTarget] = useState<ReplyTarget | null>(null)
  const [sending, setSending] = useState(false)
  const [composerError, setComposerError] = useState('')
  const [notice, setNotice] = useState('')
  const [accepting, setAccepting] = useState(false)
  const [showNewButton, setShowNewButton] = useState(false)
  const listRef = useRef<HTMLDivElement>(null)
  const nearBottomRef = useRef(true)
  const previousCountRef = useRef(0)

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
    const count = messages.filter((message) => message.id > 0).length
    if (count > previousCountRef.current && previousCountRef.current > 0) {
      if (nearBottomRef.current) {
        scrollToBottom()
      } else {
        setShowNewButton(true)
      }
    }
    previousCountRef.current = count
  }, [messages, scrollToBottom])

  useEffect(() => {
    setReplyTarget(null)
    setComposerError('')
    previousCountRef.current = 0
  }, [activeSlug])

  useEffect(() => {
    if (!notice) return
    const timer = setTimeout(() => setNotice(''), 3000)
    return () => clearTimeout(timer)
  }, [notice])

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

  async function acceptGuidelines() {
    setAccepting(true)
    try {
      await communityApi.acceptGuidelines()
      await statusQuery.refetch()
      setNotice('Welcome to the community.')
    } catch (acceptError) {
      setNotice(errorText(acceptError, 'Could not save your acceptance. Please try again.'))
    } finally {
      setAccepting(false)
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
          username: user?.username || user?.displayName || user?.email || 'You',
          display_name: user?.username || user?.displayName || user?.email || 'You',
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
    setSending(true)
    scrollToBottom()
    try {
      const saved = await communityApi.sendMessage(
        activeSlug,
        body,
        sentReply?.id,
        ...(sentMentions.length ? [sentMentions] : []),
      )
      updateMessages((current) =>
        current.map((message) => (message.id === tempId ? saved : message)),
      )
      void queryClient.invalidateQueries({ queryKey: communityQueryKeys.channels })
    } catch (sendError) {
      updateMessages((current) =>
        current.map((message) =>
          message.id === tempId ? { ...message, pending: false, failed: true } : message,
        ),
      )
      setComposerError(
        errorText(sendError, 'Your message could not be sent. Please try again.'),
      )
    } finally {
      setSending(false)
    }
  }

  async function handleReact(message: CommunityMessage, emoji: string) {
    if (message.id <= 0) return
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
        if (!existing && !reacted) {
          reactions.push({ emoji, count: 1, reacted: true })
        }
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
    if (!window.confirm('Remove this message? It will show as “message removed”.')) return
    try {
      if (message.is_own && !status?.isManager) {
        await communityApi.deleteMessage(message.id)
      } else if (status?.isManager && !message.is_own) {
        await communityApi.moderate('delete', message.id)
      } else {
        await communityApi.deleteMessage(message.id)
      }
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
    try {
      await communityApi.reportMessage(message.id, 'Reported from the community')
      setNotice('Thank you. The creator will review this message.')
    } catch (reportError) {
      setNotice(errorText(reportError, 'The report could not be sent.'))
    }
  }

  async function handlePin(message: CommunityMessage, pin: boolean) {
    if (message.id <= 0) return
    try {
      await communityApi.moderate(pin ? 'pin' : 'unpin', message.id)
      updateMessages((current) =>
        current.map((item) =>
          item.id === message.id ? { ...item, pinned: pin, is_pinned: pin } : item,
        ),
      )
      // Refresh pinned strip from server on next channel load.
    } catch (pinError) {
      setNotice(errorText(pinError, 'The message could not be updated.'))
    }
  }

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
      <section className="community-page section-wrap" style={themeSettings ? ({ '--community-accent': themeSettings.theme.accent, '--community-bg': themeSettings.theme.background, '--community-surface': themeSettings.theme.surface, '--community-text': themeSettings.theme.text } as CSSProperties) : undefined}>
        <header className="community-hero">
          <span className="eyebrow">Members’ community</span>
          <h1>A quiet room for members.</h1>
          <p>
            Announcements, conversation and a direct line to the creator. Open
            to readers with an active membership pass.
          </p>
        </header>
        <section className="community-locked" aria-labelledby="community-locked-title">
          <span className="community-locked-icon" aria-hidden="true">
            <LockKeyhole size={22} />
          </span>
          <h2 id="community-locked-title">Log in to continue</h2>
          <p>The community is available to members with an active pass.</p>
          <div className="community-locked-actions">
            <Link className="button button-primary" to="/login?next=%2Fcommunity">
              Log in <ArrowRight size={15} aria-hidden="true" />
            </Link>
            <Link className="button button-outline" to="/membership">
              See membership
            </Link>
          </div>
        </section>
      </section>
    )
  }

  return (
    <section className="community-page section-wrap" style={themeSettings ? ({ '--community-accent': themeSettings.theme.accent, '--community-bg': themeSettings.theme.background, '--community-surface': themeSettings.theme.surface, '--community-text': themeSettings.theme.text } as CSSProperties) : undefined}>
      <header className="community-hero">
        <span className="eyebrow">Members’ community</span>
        <h1>Welcome to the room.</h1>
        <p>
          Be respectful, keep it useful, and enjoy the conversation.
        </p>
      </header>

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
          <button
            className="button button-outline"
            onClick={() => void statusQuery.refetch()}
            type="button"
          >
            <RefreshCw size={15} aria-hidden="true" /> Try again
          </button>
        </div>
      )}

      {status && !isMember && (
        <LockedPanel reason={status.lockReason || 'no_pass'} passExpiresAt={status.passExpiresAt} />
      )}

      {status && isMember && (
        <>
          {!status.guidelinesAccepted && (
            <GuidelinesCard onAccept={() => void acceptGuidelines()} saving={accepting} />
          )}
          {status.muted && !status.isManager && (
            <p className="community-notice" role="status">
              You are muted{status.mutedUntil ? ` until ${nairobiDate(status.mutedUntil)}` : ''}.
              You can read messages, but posting is paused.
            </p>
          )}
          {notice && (
            <p className="community-notice" role="status">
              {notice}
            </p>
          )}

          <div className="community-layout">
            <nav aria-label="Community channels" className="community-tabs">
              {channels.map((channel) => (
                <button
                  aria-current={channel.slug === activeSlug ? 'page' : undefined}
                  className={`community-tab${channel.slug === activeSlug ? ' is-active' : ''}`}
                  key={channel.id}
                  onClick={() => chooseChannel(channel.slug)}
                  type="button"
                >
                  <span>{channel.name}</span>
                  {channel.unreadCount > 0 && (
                    <span className="community-unread">
                      {channel.unreadCount}
                      <span className="sr-only"> unread</span>
                    </span>
                  )}
                </button>
              ))}
            </nav>

            <div className="community-panel" aria-live="polite">
              {pinned.length > 0 && (
                <div className="community-pinned">
                  <h2>
                    <Pin size={14} aria-hidden="true" /> Pinned
                  </h2>
                  {pinned.map((message) => (
                    <p key={message.id}>
                      <strong>{message.author?.username || message.author?.display_name || 'Creator'}:</strong>{' '}
                      {message.body}
                    </p>
                  ))}
                </div>
              )}

              <div
                aria-label="Messages"
                className="community-messages"
                onScroll={handleScroll}
                ref={listRef}
                role="log"
              >
                {loading && (
                  <div className="community-skeleton" role="status">
                    <span />
                    <span />
                    <span />
                    <p>Loading messages…</p>
                  </div>
                )}
                {error && (
                  <div className="community-error" role="alert">
                    <p>{error}</p>
                    <button
                      className="button button-outline"
                      onClick={() => chooseChannel(activeSlug)}
                      type="button"
                    >
                      Try again
                    </button>
                  </div>
                )}
                {!loading && !error && hasMore && (
                  <button
                    className="community-load-earlier"
                    onClick={() => void loadEarlier()}
                    type="button"
                  >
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
                {messages.map((message) => (
                  <MessageRow
                    isManager={status.isManager}
                    key={message.id}
                    message={message}
                    onDelete={(item) => void handleDelete(item)}
                    onPin={(item, pin) => void handlePin(item, pin)}
                    onReact={(item, emoji) => void handleReact(item, emoji)}
                    onReply={(item) =>
                      setReplyTarget({
                        id: item.id,
                        body: item.body.slice(0, 120),
                        author: item.author?.username || item.author?.display_name || 'Member',
                      })
                    }
                    onReport={(item) => void handleReport(item)}
                  />
                ))}
              </div>

              {showNewButton && unseenCount > 0 && (
                <button
                  className="community-new-button"
                  onClick={scrollToBottom}
                  type="button"
                >
                  <ArrowDown size={14} aria-hidden="true" /> {unseenCount} new message
                  {unseenCount === 1 ? '' : 's'}
                </button>
              )}

              <CommunityPolls canCreate={Boolean(status.isManager)} slug={activeSlug} />
              <form className="community-composer" onSubmit={(event) => void handleSend(event)}>
                {replyTarget && (
                  <div className="community-reply-preview">
                    <span>
                      Replying to {replyTarget.author}: {replyTarget.body}
                    </span>
                    <button
                      aria-label="Cancel reply"
                      onClick={() => setReplyTarget(null)}
                      type="button"
                    >
                      <X size={14} aria-hidden="true" />
                    </button>
                  </div>
                )}
                {composerError && (
                  <p className="community-composer-error" role="alert">
                    {composerError}
                  </p>
                )}
                {status.muted && !status.isManager ? (
                  <p className="community-composer-locked">
                    You are muted. You can read the conversation but cannot post right now.
                  </p>
                ) : activeChannel?.ownerOnlyPost && !status.isManager ? (
                  <p className="community-composer-locked">
                    Only the creator can post in this channel.
                  </p>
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
                  <div className="community-composer-row">
                    <label className="sr-only" htmlFor="community-composer-input">
                      Write a message
                    </label>
                    <textarea
                      id="community-composer-input"
                      maxLength={1000}
                      onChange={(event) => handleDraftChange(event.target.value)}
                      onKeyDown={(event) => {
                        if (event.key === 'Enter' && !event.shiftKey) {
                          event.preventDefault()
                          const form = event.currentTarget.form
                          if (form && !sending && draft.trim()) {
                            form.requestSubmit()
                          }
                        }
                      }}
                      placeholder="Write a message…"
                      rows={1}
                      value={draft}
                    />
                    <button
                      aria-label="Send message"
                      className="button button-primary community-send"
                      disabled={sending || !draft.trim()}
                      type="submit"
                    >
                      <Send size={16} aria-hidden="true" />
                      <span>Send</span>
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
        </>
      )}
    </section>
  )
}

export default CommunityPage
