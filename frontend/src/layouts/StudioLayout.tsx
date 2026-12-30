import {
  ArrowUpRight,
  CalendarDays,
  ChartNoAxesColumnIncreasing,
  ChevronDown,
  Cog,
  CreditCard,
  FileText,
  Gift,
  Inbox,
  LayoutDashboard,
  Mail,
  Menu,
  MessageCircle,
  ScanLine,
  ShieldAlert,
  ShieldCheck,
  ShoppingBag,
  UserCog,
  Users,
  X,
} from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import type { CSSProperties } from 'react'
import type { LucideIcon } from 'lucide-react'
import { Link, NavLink, Outlet, useLocation, useNavigate } from 'react-router-dom'
import { ApiError, getJson } from '../features/auth/apiClient'
import { useAuth } from '../features/auth/useAuth'
import { communityApi } from '../features/community/communityApi'
import { siteSettingsApi } from '../features/site/siteSettingsApi'
import { studioApi } from '../features/studio/studioApi'
import ThemeToggle from '../components/common/ThemeToggle'
import { usePageMeta } from '../hooks/usePageMeta'
import { installIdlePrefetch, prefetchRoute } from '../lib/routePrefetch'
import './StudioLayout.css'

type StudioBadgeKey = 'orders' | 'payments' | 'messages' | 'reports' | 'contact'

interface StudioNavigationItem {
  label: string
  path: string
  icon: LucideIcon
  badge?: StudioBadgeKey
  ownerOnly?: boolean
}

interface StudioNavigationGroup {
  label: string
  items: StudioNavigationItem[]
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

const navigationGroups: StudioNavigationGroup[] = [
  {
    label: 'Overview',
    items: [{ label: 'Overview', path: '/studio', icon: LayoutDashboard }],
  },
  {
    label: 'Writing',
    items: [
      { label: 'Articles', path: '/studio/articles', icon: FileText },
      { label: 'Organise', path: '/studio/articles/organise', icon: FileText, ownerOnly: true },
    ],
  },
  {
    label: 'Shop',
    items: [
      { label: 'Orders', path: '/studio/shop/orders', icon: ShoppingBag, badge: 'orders' },
      { label: 'Products', path: '/studio/products', icon: Gift },
      { label: 'Pickup and delivery', path: '/studio/shop/settings', icon: Cog },
      { label: 'Scan', path: '/studio/scan', icon: ScanLine },
    ],
  },
  {
    label: 'Events',
    items: [
      { label: 'Events', path: '/studio/events', icon: CalendarDays },
      { label: 'Scan', path: '/studio/scan', icon: ScanLine },
    ],
  },
  {
    label: 'Community',
    items: [
      { label: 'Chat', path: '/studio/community', icon: MessageCircle, badge: 'messages' },
      { label: 'Inbox', path: '/studio/community?view=inbox', icon: Inbox },
      { label: 'Members', path: '/studio/community?view=members', icon: Users },
      { label: 'Reports', path: '/studio/community?view=reports', icon: ShieldAlert, badge: 'reports' },
      { label: 'Newsletter', path: '/studio/newsletter', icon: Mail },
      { label: 'Contact messages', path: '/studio/messages', icon: Inbox, badge: 'contact', ownerOnly: true },
    ],
  },
  {
    label: 'People',
    items: [
      { label: 'Accounts', path: '/studio/readers', icon: Users, ownerOnly: true },
      { label: 'Memberships', path: '/studio/memberships', icon: Gift },
      { label: 'Rewards', path: '/studio/rewards', icon: Gift },
    ],
  },
  {
    label: 'Money',
    items: [
      { label: 'Finance', path: '/studio/finance', icon: ChartNoAxesColumnIncreasing },
      { label: 'Payments', path: '/studio/transactions', icon: CreditCard, badge: 'payments' },
    ],
  },
  {
    label: 'Settings',
    items: [
      { label: 'Site', path: '/studio/settings', icon: Cog },
      { label: 'Homepage', path: '/studio/homepage', icon: LayoutDashboard, ownerOnly: true },
      { label: 'Security', path: '/studio/security', icon: ShieldCheck, ownerOnly: true },
      { label: 'Team', path: '/studio/team', icon: UserCog },
    ],
  },
]


function groupId(label: string) {
  return `studio-group-${label.toLowerCase().replace(/[^a-z0-9]+/g, '-')}`
}

function StudioLayout() {
  const { logout, user } = useAuth()
  const navigate = useNavigate()
  const isOwner = Boolean(user && (user.isPlatformOwner || user.isPrimaryOwner))
  const location = useLocation()
  const current = `${location.pathname}${location.search}`
  const visibleNavigationGroups = navigationGroups
    .map((group) => ({
      ...group,
      items: group.items.filter((item) => !item.ownerOnly || isOwner),
    }))
    .filter((group) => group.items.length > 0)
  const visibleNavigation = visibleNavigationGroups.flatMap((group) => group.items)
  const visibleMobileNavigation = visibleNavigation.filter(
    (item, index, all) =>
      all.findIndex((other) => other.path.split('?')[0] === item.path.split('?')[0]) === index,
  )
  const activeStudioItem = [...visibleNavigation]
    .sort((a, b) => b.path.length - a.path.length)
    .find((item) => {
      const [itemPath] = item.path.split('?')
      if (item.path.includes('?')) return current === item.path
      return location.pathname === itemPath || location.pathname.startsWith(`${itemPath}/`)
    })
  usePageMeta(
    activeStudioItem ? `${activeStudioItem.label} — Studio — The Journal` : 'Studio — The Journal',
    'Manage stories, payments and readers for The Journal.',
  )
  const [isNavigationOpen, setIsNavigationOpen] = useState(false)
  const [logoutError, setLogoutError] = useState('')
  const [communityUnread, setCommunityUnread] = useState(0)
  const [attentionBadges, setAttentionBadges] = useState({ orders: 0, payments: 0, reports: 0, contact: 0 })
  const [collapsedGroups, setCollapsedGroups] = useState<Record<string, boolean>>({})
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

  // Combined unread badge for the Community chat link: channel and inbox unread messages.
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

  // Attention badges for the owner: orders to do, payments waiting, open reports.
  useEffect(() => {
    if (!isOwner) return
    let cancelled = false
    async function loadBadges() {
      if (document.hidden) return
      try {
        const dashboard = await studioApi.getDashboard()
        if (cancelled) return
        setAttentionBadges({
          orders: dashboard.summaryExtra?.ordersToPrepare ?? 0,
          payments: dashboard.summaryExtra?.pendingPayments ?? 0,
          reports: dashboard.summaryExtra?.openCommunityReports ?? 0,
          contact: 0,
        })
        try {
          const contactCount = await getJson<{ unread_count: number }>(
            '/studio/messages/count/',
          )
          if (!cancelled) {
            setAttentionBadges((current) => ({
              ...current,
              contact: contactCount.unread_count ?? 0,
            }))
          }
        } catch {
          // The contact badge is optional and never blocks the other badges.
        }
      } catch {
        // Badges are a quiet hint; the pages still load normally.
      }
    }
    void loadBadges()
    const timer = window.setInterval(() => void loadBadges(), 30000)
    return () => {
      cancelled = true
      window.clearInterval(timer)
    }
  }, [isOwner])

  useEffect(() => {
    return installIdlePrefetch([
      '/studio/articles',
      '/studio/events',
      '/studio/shop/orders',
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
    for (const item of visibleMobileNavigation) {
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

  function badgeValue(key: StudioBadgeKey) {
    if (key === 'messages') return communityUnread
    return attentionBadges[key]
  }

  function badgeLabel(key: StudioBadgeKey, value: number) {
    if (key === 'messages') return `${value} unread community messages`
    if (key === 'orders') return `${value} orders to do`
    if (key === 'payments') return `${value} payments needing attention`
    if (key === 'contact') return `${value} unread contact messages`
    return `${value} open reports`
  }

  function toggleGroup(label: string) {
    setCollapsedGroups((currentState) => ({
      ...currentState,
      [label]: !currentState[label],
    }))
  }

  function groupHasActiveItem(group: StudioNavigationGroup) {
    return Boolean(activeStudioItem && group.items.some((item) => item === activeStudioItem))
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
          {visibleNavigationGroups.map((group) => {
            const collapsed = Boolean(collapsedGroups[group.label])
            const itemsId = groupId(group.label)
            return (
              <div
                className={`studio-nav-group${groupHasActiveItem(group) ? ' has-active' : ''}`}
                key={group.label}
              >
                <button
                  aria-controls={itemsId}
                  aria-expanded={!collapsed}
                  className="studio-nav-group-toggle"
                  onClick={() => toggleGroup(group.label)}
                  type="button"
                >
                  <span>{group.label}</span>
                  <ChevronDown aria-hidden="true" size={15} />
                </button>
                <div hidden={collapsed} id={itemsId} className="studio-nav-group-items">
                  {group.items.map(({ badge, icon: Icon, label, path }) => {
                    const value = badge ? badgeValue(badge) : 0
                    return (
                      <NavLink
                        className={({ isActive }) =>
                          `studio-nav-link${isActive ? ' is-active' : ''}`
                        }
                        end={path === '/studio'}
                        key={`${group.label}-${path}`}
                        onClick={() => setIsNavigationOpen(false)}
                        onMouseEnter={() => prefetchRoute(path.split('?')[0])}
                        onTouchStart={() => prefetchRoute(path.split('?')[0])}
                        to={path}
                      >
                        <Icon aria-hidden="true" size={17} strokeWidth={1.8} />
                        <span>{label}</span>
                        {badge && value > 0 && (
                          <span
                            aria-label={badgeLabel(badge, value)}
                            className="studio-nav-badge"
                          >
                            {value > 99 ? '99+' : value}
                          </span>
                        )}
                      </NavLink>
                    )
                  })}
                </div>
              </div>
            )
          })}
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
          {visibleMobileNavigation.map(({ label, path }) => (
            <NavLink
              className={({ isActive }) =>
                `studio-tab${isActive ? ' is-active' : ''}`
              }
              end={path === '/studio'}
              key={path}
              onClick={() => setIsNavigationOpen(false)}
              onMouseEnter={() => prefetchRoute(path.split('?')[0])}
              onTouchStart={() => prefetchRoute(path.split('?')[0])}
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
