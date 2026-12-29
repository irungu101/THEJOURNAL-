import { X } from 'lucide-react'
import {
  useCallback,
  useEffect,
  useRef,
  useState,
} from 'react'
import type { MouseEvent, PropsWithChildren } from 'react'
import { Link, useLocation } from 'react-router-dom'
import { useAuth } from './useAuth'
import { ParticipationGateContext } from './ParticipationGateContext'
import { getAuthPath, getSafeReturnPath } from './returnPath'
import { rememberLoginIntent } from './postLoginRedirect'

export function ParticipationGateProvider({
  children,
}: PropsWithChildren) {
  const location = useLocation()
  const { user } = useAuth()
  const dialogRef = useRef<HTMLDialogElement>(null)
  const [dialogOpen, setDialogOpen] = useState(false)
  const [returnTo, setReturnTo] = useState('/')

  useEffect(() => {
    const dialog = dialogRef.current
    if (!dialog) return

    if (dialogOpen && !dialog.open) {
      dialog.showModal()
    } else if (!dialogOpen && dialog.open) {
      dialog.close()
    }
  }, [dialogOpen])

  const requireLogin = useCallback(
    (destination?: string) => {
      const currentPath = `${location.pathname}${location.search}${location.hash}`
      const safeDestination = getSafeReturnPath(destination ?? currentPath) ?? '/'
      rememberLoginIntent(safeDestination, 'action')
      setReturnTo(safeDestination)
      setDialogOpen(true)
    },
    [location.hash, location.pathname, location.search],
  )

  function closeDialog() {
    setDialogOpen(false)
  }

  function closeOnBackdrop(event: MouseEvent<HTMLDialogElement>) {
    if (event.target === event.currentTarget) closeDialog()
  }

  return (
    <ParticipationGateContext.Provider value={{ requireLogin }}>
      {children}
      <dialog
        aria-describedby="participation-gate-description"
        aria-labelledby="participation-gate-title"
        aria-modal="true"
        className="participation-dialog"
        onClick={closeOnBackdrop}
        onKeyDown={(event) => {
          if (event.key === 'Escape') {
            event.preventDefault()
            closeDialog()
          }
        }}
        onCancel={(event) => {
          event.preventDefault()
          setDialogOpen(false)
        }}
        onClose={() => setDialogOpen(false)}
        ref={dialogRef}
      >
        <button
          aria-label="Close sign-in prompt"
          className="participation-dialog-close"
          onClick={closeDialog}
          type="button"
        >
          <X size={20} aria-hidden="true" />
        </button>
        <span className="eyebrow">
          Readers’ conversation
        </span>
        <h2 id="participation-gate-title">Join the conversation</h2>
        <p id="participation-gate-description">
          {user
            ? 'Open the article page to read the discussion and share your response.'
            : 'Create an account or log in to share your thoughts, respond to others and become part of the community.'}
        </p>
        {!user && (
          <div className="participation-dialog-actions">
            <Link
              className="button button-primary"
              onClick={closeDialog}
              to={getAuthPath('/login', returnTo)}
            >
              Log in
            </Link>
            <Link
              className="button button-outline"
              onClick={closeDialog}
              to={getAuthPath('/register', returnTo)}
            >
              Create an account
            </Link>
          </div>
        )}
        <button
          className="participation-dialog-dismiss"
          onClick={closeDialog}
          type="button"
        >
          Continue reading
        </button>
      </dialog>
    </ParticipationGateContext.Provider>
  )
}
