import { Bell, CheckCheck, X } from 'lucide-react'
import { useCallback, useEffect, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import { useAuth } from '../../features/auth/useAuth'
import { notificationsApi } from '../../features/notifications/notificationsApi'
import type { AppNotification } from '../../features/notifications/notificationsApi'

export function NotificationBell() {
  const { user } = useAuth()
  const [unread, setUnread] = useState(0)
  const [open, setOpen] = useState(false)
  const [items, setItems] = useState<AppNotification[]>([])
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')
  const panelRef = useRef<HTMLDivElement | null>(null)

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
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setOpen(false)
    }
    const onClick = (event: MouseEvent) => {
      if (panelRef.current && !panelRef.current.contains(event.target as Node)) setOpen(false)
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
  }

  return (
    <div className="notification-bell-wrap" ref={panelRef}>
      <button
        aria-expanded={open}
        aria-label={unread > 0 ? `Notifications, ${unread} unread` : 'Notifications'}
        className="notification-bell-button"
        onClick={() => setOpen((value) => !value)}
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
        <div aria-label="Notifications" className="notification-panel" role="dialog">
          <div className="notification-panel-head">
            <strong>Notifications</strong>
            <div className="notification-panel-actions">
              <button disabled={unread === 0} onClick={() => void handleMarkAll()} type="button">
                <CheckCheck aria-hidden="true" size={14} /> Mark all read
              </button>
              <button aria-label="Close notifications" onClick={() => setOpen(false)} type="button">
                <X aria-hidden="true" size={16} />
              </button>
            </div>
          </div>
          {loading && <p className="notification-panel-note" role="status">Loading notifications…</p>}
          {error && <p className="notification-panel-note" role="alert">{error}</p>}
          {!loading && !error && items.length === 0 && (
            <p className="notification-panel-note">Nothing new right now.</p>
          )}
          {items.length > 0 && (
            <ul className="notification-list">
              {items.slice(0, 8).map((item) => (
                <li className={item.read ? '' : 'is-unread'} key={item.id}>
                  {item.link ? (
                    <Link onClick={() => void handleOpenItem(item)} to={item.link}>
                      {item.text}
                    </Link>
                  ) : (
                    <button className="notification-text-button" onClick={() => void handleOpenItem(item)} type="button">
                      {item.text}
                    </button>
                  )}
                </li>
              ))}
            </ul>
          )}
          <Link className="notification-view-all" onClick={() => setOpen(false)} to="/notifications">
            View all notifications
          </Link>
        </div>
      )}
    </div>
  )
}
