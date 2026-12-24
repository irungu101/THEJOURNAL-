import type { ReactNode } from 'react'
import { Link } from 'react-router-dom'
import ThemeToggle from '../common/ThemeToggle'
import './AuthLayout.css'

export interface AuthFooterLink {
  label: string
  to: string
}

export function AuthLayout({
  eyebrow,
  title,
  intro,
  titleId = 'auth-heading',
  footerLinks = [],
  children,
}: {
  eyebrow: ReactNode
  title: ReactNode
  intro?: ReactNode
  titleId?: string
  footerLinks?: AuthFooterLink[]
  children: ReactNode
}) {
  return (
    <section className="auth-screen" aria-labelledby={titleId}>
      <div className="auth-theme-toggle">
        <ThemeToggle showLabel />
      </div>
      <div className="auth-card">
        <header className="auth-card-head">
          <span className="eyebrow auth-eyebrow">{eyebrow}</span>
          <h1 id={titleId}>{title}</h1>
          {intro && <p className="auth-intro">{intro}</p>}
        </header>
        <div className="auth-card-body">{children}</div>
        {footerLinks.length > 0 && (
          <nav aria-label="Account links" className="auth-footer-links">
            {footerLinks.map((link) => (
              <Link key={`${link.to}-${link.label}`} to={link.to}>
                {link.label}
              </Link>
            ))}
          </nav>
        )}
      </div>
    </section>
  )
}

export default AuthLayout
