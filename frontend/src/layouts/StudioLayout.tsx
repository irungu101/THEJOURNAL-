import {
  ArrowUpRight,
  BookOpen,
  CalendarDays,
  ChartNoAxesColumnIncreasing,
  ChevronDown,
  Cog,
  CreditCard,
  FileText,
  Gift,
  Mail,
  Menu,
  MessageCircle,
  ScanLine,
  ShoppingBag,
  Users,
  X,
} from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import type { CSSProperties } from 'react'
import type { LucideIcon } from 'lucide-react'
import { Link, NavLink, Outlet, useLocation, useNavigate } from 'react-router-dom'
import { ApiError } from '../features/auth/apiClient'
import { useAuth } from '../features/auth/useAuth'
import { communityApi } from '../features/community/communityApi'
import { siteSettingsApi } from '../features/site/siteSettingsApi'
import ThemeToggle from '../components/common/ThemeToggle'
import { usePageMeta } from '../hooks/usePageMeta'
import { installIdlePrefetch, prefetchRoute } from '../lib/routePrefetch'
import './StudioLayout.css'

interface StudioNavigationItem {
  label: string
  path: string
  icon: LucideIcon
}

const DEFAULT_STUDIO_BACKDROP = '/images/owner-studio.jpg'

function safeBackdropUrl(value: string): string {
  const trimmed = value.trim()
  if (!trimmed) return DEFAULT_STUDIO_BACKDROP
  if (trimmed.startsWith('/') && !trimmed.startsWith('//')) return trimmed
  try {
    const parsed = new URL(trimmed)
    if (parsed.protocol === 'https:' || parsed.protocol === 'http:') return parsed.href
  } catch {
    // Fall back to the default image for malformed URLs.
  }
  return DEFAULT_STUDIO_BACKDROP
}

const navigation: StudioNavigationItem[] = [
  { label: 'Overview', path: '/studio', icon: BookOpen },
  { label: 'Scan', path: '/studio/scan', icon: ScanLine },
  { label: 'Articles', path: '/studio/articles', icon: FileText },
  { label: 'Memberships', path: '/studio/memberships', icon: Users },
  { label: 'Transactions', path: '/studio/transactions', icon: CreditCard },
  { label: 'Finances', path: '/studio/finance', icon: ChartNoAxesColumnIncreasing },
  { label: 'Readers', path: '/studio/readers', icon: Users },
  { label: 'Demo checklist', path: '/studio/demo', icon: BookOpen },
  {
    label: 'Community',
    path: '/studio/community',
    icon: MessageCircle,
  },
  {
    label: 'Events',
    path: '/studio/events',
    icon: CalendarDays,
  },
  { label: 'Rewards', path: '/studio/rewards', icon: Gift },
  { label: 'Shop', path: '/studio/shop', icon: ShoppingBag },
  { label: 'Products', path: '/studio/products', icon: Gift },
  {
    label: 'Promotions',
    path: '/studio/promotions',
    icon: Gift,
  },
  { label: 'Newsletter', path: '/studio/newsletter', icon: Mail },
  { label: 'Settings', path: '/studio/settings', icon: Cog },
]

function StudioLayout() {
  const { logout, user } = useAuth()
  const navigate = useNavigate()
  const location = useLocation()
  const activeStudioItem = [...navigation]
    .sort((a, b) => b.path.length - a.path.length)
    .find(
      (item) =>
        location.pathname === item.path || location.pathname.startsWith(`${item.path}/`),
    )
  usePageMeta(
    activeStudioItem ? `${activeStudioItem.label} — Studio — The Journal` : 'Studio — The Journal',
    'Manage stories, payments and readers for The Journal.',
  )
  const [isNavigationOpen, setIsNavigationOpen] = useState(false)
  const [logoutError, setLogoutError] = useState('')
  const [communityUnread, setCommunityUnread] = useState(0)
  const [studioBackdrop, setStudioBackdrop] = useState(DEFAULT_STUDIO_BACKDROP)
  const stripRef = useRef<HTMLElement>(null)
  const stripItemsRef = useRef<Map<string, HTMLAnchorElement>>(new Map())
  const canManageCommunity = Boolean(
    user && (user.isPublicationManager || user.isPlatformOwner || user.isPrimaryOwner),
  )

  // Use the Studio banner image as the backdrop of the whole Studio area.
  useEffect(() => {
    let active = true
    siteSettingsApi
      .getStudio()
      .then((value) => {
        if (active) setStudioBackdrop(safeBackdropUrl(value.studio_banner_url || ''))
      })
      .catch(() => undefined)
    return () => {
      active = false
    }
  }, [])

  // Combined unread badge for the Community sidebar link: channel and inbox unread messages.
  useEffect(() => {
    if (!canManageCommunity) return
    let cancelled = false
    async function loadUnread() {
      if (document.hidden) return
      try {
        const [inbox, channels] = await Promise.all([
          communityApi.getOwnerInbox(),
          communityApi.getChannels(),
        ])
        if (cancelled) return
        const total =
          inbox.reduce((sum, item) => sum + item.unreadCount, 0) +
          channels.reduce((sum, channel) => sum + channel.unreadCount, 0)
        setCommunityUnread(total)
      } catch {
        // A failed badge refresh stays quiet; the next poll retries.
      }
    }
    void loadUnread()
    const timer = window.setInterval(() => void loadUnread(), 15000)
    return () => {
      cancelled = true
      window.clearInterval(timer)
    }
  }, [canManageCommunity])

  useEffect(() => {
    return installIdlePrefetch([
      '/studio/articles',
      '/studio/events',
      '/studio/shop',
      '/studio/products',
      '/studio/finance',
      '/studio/readers',
      '/studio/community',
    ])
  }, [])

  useEffect(() => {
    const container = stripRef.current
    if (!container) return
    let activePath = '/studio'
    for (const item of navigation) {
      if (location.pathname === item.path || location.pathname.startsWith(`${item.path}/`)) {
        if (activePath === '/studio' || item.path !== '/studio') activePath = item.path
      }
    }
    const activeEl = stripItemsRef.current.get(activePath)
    const reduceMotion = window.matchMedia?.('(prefers-reduced-motion: reduce)')?.matches ?? false
    activeEl?.scrollIntoView?.({
      behavior: reduceMotion ? 'auto' : 'smooth',
      inline: 'center',
      block: 'nearest',
    })
  }, [location.pathname])

  async function handleLogout() {
    setLogoutError('')
    try {
      await logout(() => navigate('/', { replace: true, flushSync: true }))
    } catch (error) {
      if (error instanceof ApiError) setLogoutError(error.message)
      else throw error
    }
  }

  const shellStyle = {
    '--studio-backdrop-image': `url("${studioBackdrop.replace(/["\\\n\r]/g, '')}")`,
  } as CSSProperties

  return (
    <div className="studio-shell" style={shellStyle}>
      <a className="skip-link" href="#main-content">
        Skip to main content
      </a>
      <header className="studio-mobile-header">
        <Link aria-label="Creator Studio overview" className="studio-brand" to="/studio">
          <span className="studio-brand-mark" aria-hidden="true">C</span>
          <span>Creator Studio</span>
        </Link>
        <div className="studio-mobile-actions">
          <ThemeToggle />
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
        </div>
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
          {navigation.map(({ icon: Icon, label, path }) => (
            <NavLink
              className={({ isActive }) =>
                `studio-nav-link${isActive ? ' is-active' : ''}`
              }
              end={path === '/studio'}
              key={path}
              onClick={() => setIsNavigationOpen(false)}
              onMouseEnter={() => prefetchRoute(path)}
              onTouchStart={() => prefetchRoute(path)}
              to={path}
            >
              <Icon aria-hidden="true" size={17} strokeWidth={1.8} />
              <span>{label}</span>
              {path === '/studio/community' && communityUnread > 0 && (
                <span
                  aria-label={`${communityUnread} unread community messages`}
                  className="studio-nav-badge"
                >
                  {communityUnread > 99 ? '99+' : communityUnread}
                </span>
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
        <nav aria-label="Studio tabs" className="studio-tab-strip" ref={stripRef}>
          {navigation.map(({ label, path }) => (
            <NavLink
              className={({ isActive }) =>
                `studio-tab${isActive ? ' is-active' : ''}`
              }
              end={path === '/studio'}
              key={path}
              onClick={() => setIsNavigationOpen(false)}
              onMouseEnter={() => prefetchRoute(path)}
              onTouchStart={() => prefetchRoute(path)}
              ref={(node) => {
                if (node) stripItemsRef.current.set(path, node)
                else stripItemsRef.current.delete(path)
              }}
              to={path}
            >
              {label}
            </NavLink>
          ))}
        </nav>
        <header className="studio-topbar">
          <div>
            <span className="studio-workspace-label">PRIVATE WORKSPACE</span>
            <p>For your publication, away from the public site.</p>
          </div>
          <div className="studio-topbar-actions">
            <ThemeToggle />
            <Link className="studio-topbar-public-link" onMouseEnter={() => prefetchRoute('/')} onTouchStart={() => prefetchRoute('/')} to="/">View site ↗</Link>
          </div>
        </header>
        <main className="studio-content" id="main-content" tabIndex={-1}>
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
