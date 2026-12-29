import { Bookmark as BookmarkIcon } from 'lucide-react'
import { useEffect, useState } from 'react'
import { useAuth } from '../../auth/useAuth'
import { bookmarkApi } from '../bookmarkApi'

export function ArticleBookmarkButton({ slug }: { slug: string }) {
  const { user } = useAuth()
  const [saved, setSaved] = useState(false)
  const [pending, setPending] = useState(false)
  const [loaded, setLoaded] = useState(false)

  useEffect(() => {
    if (!user) return
    let active = true
    bookmarkApi
      .list()
      .then((value) => {
        if (!active) return
        const list = Array.isArray(value) ? value : value.results ?? []
        setSaved(list.some((item) => item.article?.slug === slug))
        setLoaded(true)
      })
      .catch(() => {
        if (active) setLoaded(true)
      })
    return () => {
      active = false
    }
  }, [user, slug])

  if (!user) return null

  async function toggle() {
    if (pending) return
    setPending(true)
    try {
      if (saved) {
        await bookmarkApi.remove(slug)
        setSaved(false)
      } else {
        await bookmarkApi.add(slug)
        setSaved(true)
      }
    } catch {
      // keep current state; next toggle retries
    } finally {
      setPending(false)
    }
  }

  return (
    <button
      aria-pressed={saved}
      className="button button-outline"
      disabled={pending || !loaded}
      onClick={() => void toggle()}
      type="button"
    >
      <BookmarkIcon aria-hidden="true" size={16} />
      {saved ? 'Saved' : 'Save'}
    </button>
  )
}