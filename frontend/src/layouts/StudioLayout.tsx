import {
  ArrowUpRight,
  BookOpen,
  CalendarDays,
  ChartNoAxesColumnIncreasing,
  ChevronDown,
  CreditCard,
  FileText,
  Gift,
  Mail,
  Menu,
  MessageCircle,
  Settings,
  Users,
  X,
} from 'lucide-react'
import { useState } from 'react'
import type { LucideIcon } from 'lucide-react'
import { Link, NavLink, Outlet, useNavigate } from 'react-router-dom'
import { ApiError } from '../features/auth/apiClient'
import { useAuth } from '../features/auth/useAuth'
import './StudioLayout.css'

interface StudioNavigationItem {
  label: string
  path: string
  icon: LucideIcon
  isComingSoon?: boolean
}

const navigation: StudioNavigationItem[] = [
  { label: 'Overview', path: '/studio', icon: BookOpen },
  { label: 'Articles', path: '/studio/articles', icon: FileText },
  { label: 'Memberships', path: '/studio/memberships', icon: Users },
  { label: 'Transactions', path: '/studio/transactions', icon: CreditCard },
  { label: 'Finances', path: '/studio/finance', icon: ChartNoAxesColumnIncreasing },
  { label: 'Readers', path: '/studio/readers', icon: Users },
  {
    label: 'Community',
    path: '/studio/community',
    icon: MessageCircle,
  },
  { label: 'Newsletter', path: '/studio/newsletter', icon: Mail },
  {
    label: 'Events',
    path: '/studio/events',
    icon: CalendarDays,
  },
  { label: 'Products', path: '/studio/products', icon: Gift },
  {
    label: 'Promotions',
    path: '/studio/promotions',
    icon: Gift,
  },
  {
    label: 'Sponsorships',
    path: '/studio/sponsorships',
    icon: Users,
    isComingSoon: true,
  },
  {
    label: 'Analytics',
    path: '/studio/analytics',
    icon: ChartNoAxesColumnIncreasing,
    isComingSoon: true,
  },
  {
    label: 'Publication Settings',
    path: '/studio/settings',
    icon: Settings,
    isComingSoon: true,
  },
]

function StudioLayout() {
  const { logout, user } = useAuth()
  const navigate = useNavigate()
  const [isNavigationOpen, setIsNavigationOpen] = useState(false)
  const [logoutError, setLogoutError] = useState('')

  async function handleLogout() {
    setLogoutError('')
    try {
      await logout(() => navigate('/', { replace: true, flushSync: true }))
    } catch (error) {
      if (error instanceof ApiError) setLogoutError(error.message)
      else throw error
    }
  }

  return (
    <div className="studio-shell">
      <header className="studio-mobile-header">
        <Link aria-label="Creator Studio overview" className="studio-brand" to="/studio">
          <span className="studio-brand-mark" aria-hidden="true">C</span>
          <span>Creator Studio</span>
        </Link>
        <button
          aria-controls="studio-navigation"
          aria-expanded={isNavigationOpen}
          aria-label={isNavigationOpen ? 'Close navigation' : 'Open navigation'}
          className="studio-menu-toggle"
          onClick={() => setIsNavigationOpen((isOpen) => !isOpen)}
          type="button"
        >
          {isNavigationOpen ? <X size={20} /> : <Menu size={20} />}
        </button>
      </header>

      <aside
        aria-label="Creator Studio"
        className={`studio-sidebar${isNavigationOpen ? ' is-open' : ''}`}
        id="studio-navigation"
      >
        <Link aria-label="Creator Studio overview" className="studio-brand" to="/studio">
          <span className="studio-brand-mark" aria-hidden="true">C</span>
          <span>
            <strong>Creator Studio</strong>
            <small>Publication workspace</small>
          </span>
        </Link>

        <nav aria-label="Studio sections" className="studio-navigation">
          {navigation.map(({ icon: Icon, isComingSoon, label, path }) => (
            <NavLink
              className={({ isActive }) =>
                `studio-nav-link${isActive ? ' is-active' : ''}`
              }
              end={path === '/studio'}
              key={path}
              onClick={() => setIsNavigationOpen(false)}
              to={path}
            >
              <Icon aria-hidden="true" size={17} strokeWidth={1.8} />
              <span>{label}</span>
              {isComingSoon && (
                <span className="studio-nav-soon">Soon</span>
              )}
            </NavLink>
          ))}
        </nav>

        <div className="studio-sidebar-footer">
          <Link className="studio-public-link" onClick={() => setIsNavigationOpen(false)} to="/">
            <ArrowUpRight aria-hidden="true" size={16} />
            View publication
          </Link>
          <div className="studio-account">
            <span aria-hidden="true" className="studio-account-avatar">
              {(user?.displayName.trim()[0] || 'A').toUpperCase()}
            </span>
            <span className="studio-account-name">
              <strong>{user?.displayName.trim() || user?.email || 'Account'}</strong>
              <small>{user?.email || 'Studio manager'}</small>
            </span>
            <ChevronDown aria-hidden="true" className="studio-account-chevron" size={15} />
          </div>
          <button
            className="studio-logout"
            onClick={() => { void handleLogout() }}
            type="button"
          >
            Log out
          </button>
          {logoutError && <p className="studio-logout-error" role="alert">{logoutError}</p>}
        </div>
      </aside>

      {isNavigationOpen && (
        <button
          aria-label="Close navigation"
          className="studio-nav-backdrop"
          onClick={() => setIsNavigationOpen(false)}
          type="button"
        />
      )}

      <div className="studio-main-column">
        <header className="studio-topbar">
          <div>
            <span className="studio-workspace-label">PRIVATE WORKSPACE</span>
            <p>For your publication, away from the public site.</p>
          </div>
          <Link className="studio-topbar-public-link" to="/">Visit publication ↗</Link>
        </header>
        <main className="studio-content">
          <Outlet />
        </main>
        <footer className="studio-footer">
          <span>Creator Studio</span>
          <span>Editorial workspace</span>
        </footer>
      </div>
    </div>
  )
}

export default StudioLayout
