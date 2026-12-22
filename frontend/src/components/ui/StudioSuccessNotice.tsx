import { CheckCircle2, X } from 'lucide-react'
import { useEffect, useRef } from 'react'
import { Link } from 'react-router-dom'

export interface StudioSuccessAction {
  label: string
  to?: string
  onClick?: () => void
}

export interface StudioSuccessValue {
  message: string
  detail?: string
  actions?: StudioSuccessAction[]
}

interface StudioSuccessNoticeProps {
  notice: StudioSuccessValue | null
  onDismiss: () => void
}

function scrollToTopSmooth() {
  const reduceMotion =
    typeof window.matchMedia === 'function' &&
    window.matchMedia('(prefers-reduced-motion: reduce)').matches
  try {
    window.scrollTo({ top: 0, behavior: reduceMotion ? 'auto' : 'smooth' })
  } catch {
    // Some test environments do not implement window.scrollTo.
  }
}

export function StudioSuccessNotice({ notice, onDismiss }: StudioSuccessNoticeProps) {
  const bannerRef = useRef<HTMLDivElement>(null)
  const dismissRef = useRef(onDismiss)
  dismissRef.current = onDismiss

  useEffect(() => {
    if (!notice) return
    scrollToTopSmooth()
    const frame = window.requestAnimationFrame(() => {
      bannerRef.current?.focus({ preventScroll: true })
    })
    const timer = window.setTimeout(() => dismissRef.current(), 8000)
    return () => {
      window.cancelAnimationFrame(frame)
      window.clearTimeout(timer)
    }
  }, [notice])

  if (!notice) return null

  return (
    <div
      aria-live="polite"
      className="studio-success-banner"
      ref={bannerRef}
      role="status"
      tabIndex={-1}
    >
      <CheckCircle2 aria-hidden="true" className="studio-success-icon" size={20} />
      <div className="studio-success-copy">
        <strong>{notice.message}</strong>
        {notice.detail && <span>{notice.detail}</span>}
      </div>
      {notice.actions && notice.actions.length > 0 && (
        <div className="studio-success-actions">
          {notice.actions.map((action) =>
            action.to ? (
              <Link className="studio-success-action" key={action.label} to={action.to}>
                {action.label}
              </Link>
            ) : (
              <button
                className="studio-success-action"
                key={action.label}
                onClick={action.onClick}
                type="button"
              >
                {action.label}
              </button>
            ),
          )}
        </div>
      )}
      <button
        aria-label="Dismiss notice"
        className="studio-success-dismiss"
        onClick={onDismiss}
        type="button"
      >
        <X aria-hidden="true" size={16} />
      </button>
    </div>
  )
}

export function focusFirstFormError() {
  window.requestAnimationFrame(() => {
    const target = document.querySelector<HTMLElement>(
      '.studio-form-error, .studio-form-validation-summary, [aria-invalid="true"], .studio-product-field-error, .studio-event-field-error',
    )
    if (!target) return
    target.scrollIntoView({ behavior: 'smooth', block: 'center' })
    if (typeof target.focus === 'function') target.focus({ preventScroll: true })
  })
}
