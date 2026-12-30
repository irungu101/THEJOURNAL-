import { BookOpen, Trash2 } from 'lucide-react'
import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { bookmarkApi } from '../bookmarkApi'
import type { Bookmark } from '../bookmarkApi'

function SavedArticles() {
  const [items, setItems] = useState<Bookmark[] | null>(null)
  const [error, setError] = useState('')
  const [pendingSlug, setPendingSlug] = useState('')

  useEffect(() => {
    let active = true
    bookmarkApi
      .list()
      .then((value) => {
        if (!active) return
        setItems(Array.isArray(value) ? value : value.results ?? [])
      })
      .catch(() => {
        if (active) setError('Your saved stories are temporarily unavailable.')
      })
    return () => {
      active = false
    }
  }, [])

  async function remove(slug: string) {
    setPendingSlug(slug)
    try {
      await bookmarkApi.remove(slug)
      setItems((current) => (current ?? []).filter((item) => item.article.slug !== slug))
    } catch {
      setError('That story could not be removed. Please try again.')
    } finally {
      setPendingSlug('')
    }
  }

  return (
    <section aria-labelledby="saved-stories-title" className="saved-stories">
      <h3 id="saved-stories-title">Saved stories</h3>
      {error && (
        <p className="reader-payment-help" role="alert">
          {error}
        </p>
      )}
      {items === null && !error && <p role="status">Loading saved stories…</p>}
      {items !== null && items.length === 0 && (
        <p className="reader-payment-help">
          Tap Save on any story to keep it here for later.
        </p>
      )}
      {items !== null && items.length > 0 && (
        <ul className="saved-stories-list">
          {items.map((item) => (
            <li className="saved-story" key={item.id}>
              <Link
                className="text-link saved-story-link"
                to={`/articles/${encodeURIComponent(item.article.slug)}`}
              >
                <BookOpen aria-hidden="true" size={16} />
                {item.article.title}
              </Link>
              <button
                aria-label={`Remove ${item.article.title} from saved`}
                className="button button-outline"
                disabled={pendingSlug === item.article.slug}
                onClick={() => void remove(item.article.slug)}
                type="button"
              >
                <Trash2 aria-hidden="true" size={15} /> Remove
              </button>
            </li>
          ))}
        </ul>
      )}
    </section>
  )
}

export default SavedArticles