import { Bell, CheckCheck } from 'lucide-react'
import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { usePageMeta } from '../hooks/usePageMeta'
import { notificationsApi } from '../features/notifications/notificationsApi'
import type { AppNotification } from '../features/notifications/notificationsApi'
import './NotificationsPage.css'

function formatWhen(value: string) {
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return ''
  return new Intl.DateTimeFormat('en-KE', {
    dateStyle: 'medium',
    timeStyle: 'short',
    timeZone: 'Africa/Nairobi',
  }).format(date)
}

function NotificationsPage() {
  usePageMeta('Notifications — The Journal', 'Your mentions, rewards and order updates.')
  const [items, setItems] = useState<AppNotification[]>([])
  const [unread, setUnread] = useState(0)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [page, setPage] = useState(1)
  const [hasMore, setHasMore] = useState(false)

  async function load(pageNumber: number) {
    setLoading(true)
    setError('')
    try {
      const data = await notificationsApi.list(pageNumber)
      setItems((current) => (pageNumber === 1 ? data.results : [...current, ...data.results]))
      setUnread(data.unread_count)
      setHasMore(data.has_more)
      setPage(pageNumber)
    } catch {
      setError('Notifications could not be loaded right now.')
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    void load(1)
  }, [])

  async function markAll() {
    try {
      await notificationsApi.markAllRead()
      setItems((current) => current.map((item) => ({ ...item, read: true })))
      setUnread(0)
    } catch {
      setError('Could not mark notifications as read. Please try again.')
    }
  }

  async function openItem(item: AppNotification) {
    if (item.read) return
    try {
      await notificationsApi.markRead(item.id)
      setItems((current) => current.map((row) => (row.id === item.id ? { ...row, read: true } : row)))
      setUnread((current) => Math.max(0, current - 1))
    } catch {
      // Leave the item unread; the next load retries.
    }
  }

  return (
    <main className="notifications-page">
      <header className="notifications-header">
        <div>
          <span className="eyebrow">Account</span>
          <h1>Notifications</h1>
          <p>{unread > 0 ? `${unread} unread` : 'You are all caught up.'}</p>
        </div>
        <button className="button button-outline" disabled={unread === 0} onClick={() => void markAll()} type="button">
          <CheckCheck aria-hidden="true" size={15} /> Mark all read
        </button>
      </header>

      {loading && page === 1 && <p role="status">Loading notifications…</p>}
      {error && <p role="alert" className="notifications-error">{error}</p>}
      {!loading && !error && items.length === 0 && (
        <div className="notifications-empty">
          <Bell aria-hidden="true" size={26} />
          <h2>No notifications yet.</h2>
          <p>Mentions, rewards and order updates will appear here.</p>
          <Link className="button button-primary" to="/account">Go to my account</Link>
        </div>
      )}
      {items.length > 0 && (
        <ul className="notifications-list">
          {items.map((item) => (
            <li className={item.read ? '' : 'is-unread'} key={item.id}>
              <div>
                <p>{item.text}</p>
                <time dateTime={item.created_at}>{formatWhen(item.created_at)}</time>
              </div>
              {item.link && (
                <Link className="button button-outline" onClick={() => void openItem(item)} to={item.link}>
                  Open
                </Link>
              )}
            </li>
          ))}
        </ul>
      )}
      {hasMore && (
        <button className="button button-outline" disabled={loading} onClick={() => void load(page + 1)} type="button">
          {loading ? 'Loading…' : 'Load more'}
        </button>
      )}
    </main>
  )
}

export default NotificationsPage
