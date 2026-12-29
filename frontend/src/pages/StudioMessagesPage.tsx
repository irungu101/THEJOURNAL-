import { Archive, Check, Mail, RefreshCw, Trash2 } from 'lucide-react'
import { useEffect, useState } from 'react'
import { ApiError, deleteJson, getJson, patchJson } from '../features/auth/apiClient'
import { StudioSuccessNotice } from '../components/ui/StudioSuccessNotice'
import './StudioArticles.css'

interface ContactMessage {
  id: number
  name: string
  email: string
  subject: string
  message: string
  status: 'PENDING' | 'READ' | 'ARCHIVED'
  owner_note: string
  created_at: string
}

interface MessagesResponse {
  results: ContactMessage[]
  unread_count: number
}

function formatDate(value: string) {
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return ''
  return new Intl.DateTimeFormat(undefined, {
    dateStyle: 'medium',
    timeStyle: 'short',
    timeZone: 'Africa/Nairobi',
  }).format(date)
}

function StudioMessagesPage() {
  const [messages, setMessages] = useState<ContactMessage[]>([])
  const [unread, setUnread] = useState(0)
  const [search, setSearch] = useState('')
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [notes, setNotes] = useState<Record<number, string>>({})
  const [busyId, setBusyId] = useState<number | null>(null)

  async function load(query = '') {
    setLoading(true)
    setError('')
    try {
      const queryString = query.trim() ? `?search=${encodeURIComponent(query.trim())}` : ''
      const data = await getJson<MessagesResponse>(`/studio/messages/${queryString}`)
      setMessages(data.results)
      setUnread(data.unread_count)
      setNotes(
        Object.fromEntries(data.results.map((message) => [message.id, message.owner_note])),
      )
    } catch (caught) {
      setError(
        caught instanceof ApiError
          ? caught.message
          : 'Messages could not be loaded right now.',
      )
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    void load()
  }, [])

  async function updateMessage(id: number, payload: Record<string, unknown>, success: string) {
    setBusyId(id)
    setError('')
    setNotice('')
    try {
      const updated = await patchJson<ContactMessage>(`/studio/messages/${id}/`, payload)
      setMessages((current) =>
        payload.status === 'ARCHIVED'
          ? current.filter((item) => item.id !== id)
          : current.map((item) => (item.id === id ? updated : item)),
      )
      if (payload.status === 'READ' && updated.status === 'READ') {
        setUnread((current) => Math.max(0, current - 1))
      }
      setNotice(success)
    } catch (caught) {
      setError(caught instanceof ApiError ? caught.message : 'The message could not be updated.')
    } finally {
      setBusyId(null)
    }
  }

  async function removeMessage(id: number) {
    if (!window.confirm('Delete this message permanently?')) return
    setBusyId(id)
    setError('')
    try {
      await deleteJson(`/studio/messages/${id}/`)
      setMessages((current) => current.filter((item) => item.id !== id))
      setNotice('Message deleted.')
    } catch (caught) {
      setError(caught instanceof ApiError ? caught.message : 'The message could not be deleted.')
    } finally {
      setBusyId(null)
    }
  }

  return (
    <section aria-labelledby="studio-page-title" className="studio-section-page">
      <header className="studio-page-heading">
        <div>
          <span className="studio-eyebrow">Audience</span>
          <h1 id="studio-page-title">Messages</h1>
          <p>Messages sent from the public contact page.</p>
        </div>
        <span className="studio-article-status is-published">{unread} unread</span>
      </header>

      <StudioSuccessNotice notice={notice ? { message: notice } : null} onDismiss={() => setNotice('')} />
      {error && (
        <p className="studio-form-error" role="alert">
          {error}
        </p>
      )}

      <form
        className="studio-article-toolbar"
        onSubmit={(event) => {
          event.preventDefault()
          void load(search)
        }}
      >
        <label className="studio-article-search">
          <span>Search messages</span>
          <input
            onChange={(event) => setSearch(event.target.value)}
            placeholder="Name, email or message"
            type="search"
            value={search}
          />
        </label>
        <button className="studio-secondary-action" type="submit">
          Search
        </button>
      </form>

      {loading ? (
        <p role="status">Loading messages…</p>
      ) : messages.length === 0 ? (
        <div className="studio-article-empty">
          <Mail aria-hidden="true" size={22} />
          <h2>No messages yet.</h2>
          <p>Messages from the contact page will appear here.</p>
        </div>
      ) : (
        <div className="studio-message-list">
          {messages.map((message) => (
            <article
              className={`studio-message-card${message.status === 'PENDING' ? ' is-unread' : ''}`}
              key={message.id}
            >
              <header className="studio-message-head">
                <div>
                  <h2>{message.subject || '(No subject)'}</h2>
                  <p>
                    From {message.name} · {message.email} · {formatDate(message.created_at)}
                  </p>
                </div>
                <span className="studio-article-status">
                  {message.status === 'PENDING' ? 'New' : 'Read'}
                </span>
              </header>
              <p className="studio-message-body">{message.message}</p>
              <label className="studio-message-note">
                <span>Private note</span>
                <textarea
                  onChange={(event) =>
                    setNotes((current) => ({ ...current, [message.id]: event.target.value }))
                  }
                  rows={2}
                  value={notes[message.id] ?? ''}
                />
              </label>
              <div className="studio-message-actions">
                <a
                  className="studio-secondary-action"
                  href={`mailto:${encodeURIComponent(message.email)}?subject=${encodeURIComponent(`Re: ${message.subject || 'Your message'}`)}`}
                >
                  <Mail aria-hidden="true" size={15} /> Reply by email
                </a>
                {message.status === 'PENDING' && (
                  <button
                    className="studio-secondary-action"
                    disabled={busyId === message.id}
                    onClick={() => void updateMessage(message.id, { status: 'READ' }, 'Marked as read.')}
                    type="button"
                  >
                    <Check aria-hidden="true" size={15} /> Mark read
                  </button>
                )}
                <button
                  className="studio-secondary-action"
                  disabled={busyId === message.id}
                  onClick={() =>
                    void updateMessage(
                      message.id,
                      { status: message.status, owner_note: notes[message.id] ?? '' },
                      'Note saved.',
                    )
                  }
                  type="button"
                >
                  Save note
                </button>
                <button
                  className="studio-secondary-action"
                  disabled={busyId === message.id}
                  onClick={() => void updateMessage(message.id, { status: 'ARCHIVED' }, 'Message archived.')}
                  type="button"
                >
                  <Archive aria-hidden="true" size={15} /> Archive
                </button>
                <button
                  className="studio-secondary-action"
                  disabled={busyId === message.id}
                  onClick={() => void removeMessage(message.id)}
                  type="button"
                >
                  <Trash2 aria-hidden="true" size={15} /> Delete
                </button>
              </div>
            </article>
          ))}
        </div>
      )}
      <p className="studio-form-hint">
        <button className="studio-secondary-action" onClick={() => void load(search)} type="button">
          <RefreshCw aria-hidden="true" size={15} /> Refresh
        </button>
      </p>
    </section>
  )
}

export default StudioMessagesPage
