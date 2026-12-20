import { X } from 'lucide-react'
import { useState } from 'react'
import { Link } from 'react-router-dom'
import { useSiteSettings } from '../../features/site/SiteSettingsContext'

const DISMISS_KEY = 'journal-announcement-dismissed'

export function isAnnouncementDismissed(text: string): boolean {
  try {
    return window.localStorage.getItem(DISMISS_KEY) === text
  } catch {
    return false
  }
}

function AnnouncementBanner() {
  const { announcement } = useSiteSettings()
  const [dismissedText, setDismissedText] = useState<string | null>(() => null)
  const [closed, setClosed] = useState(false)

  if (!announcement.active || !announcement.text || closed) return null
  if (dismissedText === announcement.text || isAnnouncementDismissed(announcement.text)) {
    return null
  }

  function dismiss() {
    setDismissedText(announcement.text)
    setClosed(true)
    try {
      window.localStorage.setItem(DISMISS_KEY, announcement.text)
    } catch {
      // Storage may be unavailable; dismissal still works for this page view.
    }
  }

  const link = announcement.link.trim()
  const isExternal = link.startsWith('http://') || link.startsWith('https://')

  return (
    <div className="announcement-banner" role="region" aria-label="Site announcement">
      <p>
        <span>{announcement.text}</span>
        {link && (isExternal ? (
          <a href={link} rel="noopener noreferrer" target="_blank">
            Learn more
          </a>
        ) : link.startsWith('/') ? (
          <Link to={link}>Learn more</Link>
        ) : null)}
      </p>
      <button
        aria-label="Dismiss announcement"
        className="announcement-close"
        onClick={dismiss}
        type="button"
      >
        <X aria-hidden="true" size={17} />
      </button>
    </div>
  )
}

export default AnnouncementBanner
