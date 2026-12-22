import {
  Bell,
  CheckCheck,
  Gift,
  MessageCircle,
  ShieldCheck,
  ShoppingBag,
  X,
} from 'lucide-react'
import { useCallback, useEffect, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import { useAuth } from '../../features/auth/useAuth'
import { notificationsApi } from '../../features/notifications/notificationsApi'
import type { AppNotification } from '../../features/notifications/notificationsApi'
import '../../pages/NotificationsPage.css'

function timeAgo(value: string) {
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return ''
  const seconds = Math.max(0, Math.floor((Date.now() - date.getTime()) / 1000))
  if (seconds < 60) return 'just now'
  const minutes = Math.floor(seconds / 60)
  if (minutes < 60) return `${minutes}m ago`
  const hours = Math.floor(minutes / 60)
  if (hours < 24) return `${hours}h ago`
  const days = Math.floor(hours / 24)
  if (days < 7) return `${days}d ago`
  return `${Math.floor(days / 7)}w ago`
}

function NotificationIcon({ kind }: { kind: AppNotification['kind'] }) {
  if (kind === 'REWARD_RECEIVED') return <Gift aria-hidden="true" size={15} />
  if (kind === 'MENTIONED' || kind === 'REPLIED' || kind === 'PRIVATE_MESSAGE') {
    return <MessageCircle aria-hidden="true" size={15} />
  }
  if (kind === 'ORDER_READY' || kind === 'ORDER_PAID' || kind === 'ORDER_CONFIRMED') {
    return <ShoppingBag aria-hidden="true" size={15} />
  }
  if (kind === 'MODERATION') return <ShieldCheck aria-hidden="true" size={15} />
  return <Bell aria-hidden="true" size={15} />
}

export function NotificationBell() {
  const { user } = useAuth()
  const [unread, setUnread] = useState(0)
  const [open, setOpen] = useState(false)
  const [items, setItems] = useState<AppNotification[]>([])
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')
  const panelRef = useRef<HTMLDivElement | null>(null)
  const bellRef = useRef<HTMLButtonElement | null>(null)
  const closeRef = useRef<HTMLButtonElement | null>(null)

  const refreshCount = useCallback(async () => {
    if (!user) return
    if (typeof document !== 'undefined' && document.visibilityState !== 'visible') return
    try {
      setUnread(await notificationsApi.count())
    } catch {
      // Count refresh failures stay quiet; the next poll retries.
    }
  }, [user])

  useEffect(() => {
    if (!user) {
      setUnread(0)
      return
    }
    void refreshCount()
    const timer = window.setInterval(() => void refreshCount(), 60000)
    const onVisibility = () => {
      if (document.visibilityState === 'visible') void refreshCount()
    }
    document.addEventListener('visibilitychange', onVisibility)
    return () => {
      window.clearInterval(timer)
      document.removeEventListener('visibilitychange', onVisibility)
    }
  }, [user, refreshCount])

  useEffect(() => {
    if (!open) return
    let active = true
    setLoading(true)
    setError('')
    notificationsApi
      .list(1)
      .then((page) => {
        if (!active) return
        setItems(page.results)
        setUnread(page.unread_count)
      })
      .catch(() => {
        if (active) setError('Notifications could not be loaded right now.')
      })
      .finally(() => {
        if (active) setLoading(false)
      })
    return () => {
      active = false
    }
  }, [open])

  useEffect(() => {
    if (!open) return
    closeRef.current?.focus()
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setOpen(false)
        bellRef.current?.focus()
      }
    }
    const onClick = (event: MouseEvent) => {
      if (panelRef.current && !panelRef.current.contains(event.target as Node)) {
        setOpen(false)
      }
    }
    window.addEventListener('keydown', onKey)
    document.addEventListener('mousedown', onClick)
    return () => {
      window.removeEventListener('keydown', onKey)
      document.removeEventListener('mousedown', onClick)
    }
  }, [open])

  if (!user) return null

  async function handleMarkAll() {
    if (unread === 0) return
    try {
      await notificationsApi.markAllRead()
      setItems((current) => current.map((item) => ({ ...item, read: true })))
      setUnread(0)
    } catch {
      setError('Could not mark notifications as read. Please try again.')
    }
  }

  async function handleOpenItem(item: AppNotification) {
    if (!item.read) {
      try {
        await notificationsApi.markRead(item.id)
        setItems((current) => current.map((row) => (row.id === item.id ? { ...row, read: true } : row)))
        setUnread((current) => Math.max(0, current - 1))
      } catch {
        // The item still opens; the next refresh will retry.
      }
    }
    setOpen(false)
  }

  return (
    <div className="notification-bell-wrap" ref={panelRef}>
      <button
        aria-controls="notification-panel"
        aria-expanded={open}
        aria-haspopup="dialog"
        aria-label={unread > 0 ? `Notifications, ${unread} unread` : 'Notifications'}
        className="notification-bell-button"
        onClick={() => setOpen((value) => !value)}
        ref={bellRef}
        type="button"
      >
        <Bell aria-hidden="true" size={19} />
        {unread > 0 && (
          <span aria-hidden="true" className="notification-bell-count">
            {unread > 99 ? '99+' : unread}
          </span>
        )}
      </button>
      {open && (
        <>
          <div
            aria-hidden="true"
            className="notification-backdrop"
            onClick={() => setOpen(false)}
          />
          <div
            aria-label="Notifications"
            className="notification-panel"
            id="notification-panel"
            role="dialog"
          >
            <div className="notification-panel-head">
              <strong>Notifications</strong>
              <div className="notification-panel-actions">
                <button
                  className="notification-mark-all"
                  onClick={() => void handleMarkAll()}
                  type="button"
                >
                  <CheckCheck aria-hidden="true" size={14} /> Mark all read
                </button>
                <button
                  aria-label="Close notifications"
                  className="notification-close"
                  onClick={() => {
                    setOpen(false)
                    bellRef.current?.focus()
                  }}
                  ref={closeRef}
                  type="button"
                >
                  <X aria-hidden="true" size={16} />
                </button>
              </div>
            </div>
            <div className="notification-panel-body">
              {loading && <p className="notification-panel-note" role="status">Loading notifications…</p>}
              {error && <p className="notification-panel-note" role="alert">{error}</p>}
              {!loading && !error && items.length === 0 && (
                <p className="notification-panel-note">You're all caught up.</p>
              )}
              {items.length > 0 && (
                <ul className="notification-list">
                  {items.slice(0, 8).map((item) => {
                    const content = (
                      <>
                        <span className="notification-item-icon">
                          <NotificationIcon kind={item.kind} />
                        </span>
                        <span className="notification-item-copy">
                          <span className="notification-item-text">{item.text}</span>
                          <time dateTime={item.created_at}>{timeAgo(item.created_at)}</time>
                        </span>
                        {!item.read && (
                          <span aria-label="Unread" className="notification-unread-dot" />
                        )}
                      </>
                    )
                    return (
                      <li className={item.read ? '' : 'is-unread'} key={item.id}>
                        {item.link ? (
                          <Link onClick={() => void handleOpenItem(item)} to={item.link}>
                            {content}
                          </Link>
                        ) : (
                          <button
                            className="notification-text-button"
                            onClick={() => void handleOpenItem(item)}
                            type="button"
                          >
                            {content}
                          </button>
                        )}
                      </li>
                    )
                  })}
                </ul>
              )}
            </div>
            <Link className="notification-view-all" onClick={() => setOpen(false)} to="/notifications">
              View all
            </Link>
          </div>
        </>
      )}
    </div>
  )
}
