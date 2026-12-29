import type { ReactNode } from 'react'

interface StudioPageHeaderProps {
  eyebrow: ReactNode
  title: ReactNode
  description: ReactNode
  titleId?: string
  className?: string
  actions?: ReactNode
}

/**
 * Shared Studio page title block: eyebrow, title, one-line description,
 * and an optional actions slot (for buttons or back links).
 */
export function StudioPageHeader({
  eyebrow,
  title,
  description,
  titleId = 'studio-page-title',
  className = '',
  actions,
}: StudioPageHeaderProps) {
  const classes = className ? `studio-page-heading ${className}` : 'studio-page-heading'
  return (
    <header className={classes}>
      <div>
        <span className="studio-eyebrow">{eyebrow}</span>
        <h1 id={titleId}>{title}</h1>
        <p className="studio-page-description">{description}</p>
      </div>
      {actions ? <div className="studio-page-heading-actions">{actions}</div> : null}
    </header>
  )
}
