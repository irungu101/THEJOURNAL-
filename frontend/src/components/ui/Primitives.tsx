import type { HTMLAttributes, ReactNode } from 'react'

type DivProps = HTMLAttributes<HTMLDivElement>

function cx(base: string, extra?: string) {
  return extra ? `${base} ${extra}` : base
}

export function Container({
  children,
  className = '',
  variant = 'app',
  ...rest
}: DivProps & { variant?: 'app' | 'home' | 'narrow' }) {
  const variantClass =
    variant === 'home'
      ? 'pr-container--home'
      : variant === 'narrow'
        ? 'pr-container--narrow'
        : ''
  return (
    <div className={cx('pr-container', cx(variantClass, className))} {...rest}>
      {children}
    </div>
  )
}

export function ReadingColumn({ children, className = '', ...rest }: DivProps) {
  return (
    <div className={cx('pr-reading-column', className)} {...rest}>
      {children}
    </div>
  )
}

export function Grid12({ children, className = '', ...rest }: DivProps) {
  return (
    <div className={cx('pr-grid-12', className)} {...rest}>
      {children}
    </div>
  )
}

export function Rule({ className = '', ...rest }: HTMLAttributes<HTMLHRElement>) {
  return <hr className={cx('pr-rule', className)} {...rest} />
}

export function Band({
  children,
  className = '',
  tone = 'surface',
  ...rest
}: DivProps & { tone?: 'surface' | 'low' }) {
  return (
    <section
      className={cx('pr-band', cx(tone === 'low' ? 'pr-band--low' : '', className))}
      {...rest}
    >
      {children}
    </section>
  )
}

export function Section({
  children,
  className = '',
  as: Tag = 'section',
  ...rest
}: DivProps & { as?: 'section' | 'div' }) {
  return (
    <Tag className={cx('pr-section', className)} {...rest}>
      {children}
    </Tag>
  )
}

export function Chip({
  children,
  tone = 'neutral',
  className = '',
  ...rest
}: HTMLAttributes<HTMLSpanElement> & { tone?: 'neutral' | 'accent' | 'positive' }) {
  const toneClass =
    tone === 'accent' ? 'pr-chip--accent' : tone === 'positive' ? 'pr-chip--positive' : ''
  return (
    <span className={cx('pr-chip', cx(toneClass, className))} {...rest}>
      {children}
    </span>
  )
}

export function Panel({
  children,
  className = '',
  tone = 'lowest',
  ...rest
}: DivProps & { tone?: 'lowest' | 'container' | 'low' | 'plum' }) {
  const toneClass =
    tone === 'container'
      ? 'pr-panel--container'
      : tone === 'low'
        ? 'pr-panel--low'
        : tone === 'plum'
          ? 'pr-panel--plum'
          : ''
  return (
    <div className={cx('pr-panel', cx(toneClass, className))} {...rest}>
      {children}
    </div>
  )
}

export function StatCard({
  label,
  value,
  hint,
  className = '',
}: {
  label: string
  value: ReactNode
  hint?: ReactNode
  className?: string
}) {
  return (
    <div className={cx('pr-stat', className)}>
      <p className="pr-stat-label">{label}</p>
      <p className="pr-stat-value">{value}</p>
      {hint ? <p className="pr-stat-label">{hint}</p> : null}
    </div>
  )
}

export function Avatar({ name, className = '' }: { name: string; className?: string }) {
  const initials = name
    .replace(/^@/, '')
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part[0]?.toUpperCase() ?? '')
    .join('') || '?'
  return (
    <span aria-hidden="true" className={cx('pr-avatar', className)}>
      {initials}
    </span>
  )
}

export function EmptyState({
  title,
  children,
  actions,
  className = '',
}: {
  title: string
  children?: ReactNode
  actions?: ReactNode
  className?: string
}) {
  return (
    <div className={cx('pr-empty', className)}>
      <h2>{title}</h2>
      {children ? <p>{children}</p> : null}
      {actions}
    </div>
  )
}

export function Skeleton({
  className = '',
  height = 16,
}: {
  className?: string
  height?: number
}) {
  return (
    <span
      aria-hidden="true"
      className={cx('pr-skeleton', className)}
      style={{ height }}
    />
  )
}

export function DataTable({
  children,
  className = '',
  label,
  stackOnPhone = true,
}: {
  children: ReactNode
  className?: string
  label?: string
  stackOnPhone?: boolean
}) {
  return (
    <div className="pr-table-wrap">
      <table
        aria-label={label}
        className={cx('pr-table', cx(stackOnPhone ? 'pr-table--stack' : '', className))}
      >
        {children}
      </table>
    </div>
  )
}

export { cx }
