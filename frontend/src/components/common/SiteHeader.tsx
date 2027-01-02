import {
  ArrowRight,
  ChevronDown,
  LogOut,
  Menu,
  Search,
  ShoppingBag,
  UserRound,
  X,
} from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import type { FormEvent } from 'react'
import { Link, NavLink, useLocation, useNavigate } from 'react-router-dom'
import { ApiError } from '../../features/auth/apiClient'
import { useAuth } from '../../features/auth/useAuth'
import { communityApi } from '../../features/community/communityApi'
import type { AuthUser } from '../../features/auth/authTypes'
import { useSiteSettings } from '../../features/site/SiteSettingsContext'
import { membershipApi } from '../../features/memberships/membershipApi'
import { articleApi } from '../../features/articles/articleApi'
import { useCart } from '../../features/cart/CartContext'
import { NotificationBell } from './NotificationBell'
import ThemeToggle from './ThemeToggle'
import { prefetchRoute } from '../../lib/routePrefetch'

const navigation = [
  { label: 'Stories', to: '/articles', flag: null, dividerBefore: false },
  { label: 'Events', to: '/events', flag: 'events', dividerBefore: true },
  { label: 'Shop', to: '/products', flag: 'shop', dividerBefore: false },
  { label: 'Community', to: '/community', flag: null, dividerBefore: false },
  { label: 'About', to: '/about', flag: null, dividerBefore: false },
] as const

interface NavCategory {
  name: string
  slug: string
  count: number
}

function accountRoleLabel(user: AuthUser): string {
  if (user.isPlatformOwner) return 'Platform owner'
  if (user.isPrimaryOwner) return 'Publication owner'
  if (user.isPublicationManager) return 'Publication manager'
  return 'Reader account'
}

function nairobiDateline(): string {
  try {
    const date = new Intl.DateTimeFormat('en-GB', {
      timeZone: 'Africa/Nairobi',
      day: 'numeric',
      month: 'long',
      year: 'numeric',
    }).format(new Date())
    return `Nairobi · ${date}`
  } catch {
    return 'Nairobi'
  }
}

function SiteHeader() {
  const [menuOpenPath, setMenuOpenPath] = useState<string | null>(null)
  const [searchOpenPath, setSearchOpenPath] = useState<string | null>(null)
  const [accountOpenUserId, setAccountOpenUserId] = useState<number | null>(null)
  const [scrolled, setScrolled] = useState(false)
  const [categories, setCategories] = useState<NavCategory[]>([])
  const headerRef = useRef<HTMLElement>(null)
  const accountMenuRef = useRef<HTMLDivElement>(null)
  const searchInputRef = useRef<HTMLInputElement>(null)
  const searchToggleRef = useRef<HTMLButtonElement>(null)
  const menuToggleRef = useRef<HTMLButtonElement>(null)
  const mobileNavRef = useRef<HTMLElement>(null)
  const accountToggleRef = useRef<HTMLButtonElement>(null)
  const navigate = useNavigate()
  const { authError, isLoading, logout, retrySession, user } = useAuth()
  const siteSettings = useSiteSettings()
  const { itemCount } = useCart()
  const visibleNavigation = navigation.filter((item) => {
    if (item.flag === 'events') return siteSettings.eventsEnabled
    if (item.flag === 'shop') return siteSettings.shopEnabled
    return true
  })
  const [communityUnread, setCommunityUnread] = useState(0)
  const [passDaysLeft, setPassDaysLeft] = useState<number | null>(null)
  const { pathname } = useLocation()
  const isShopRoute = /^\/(products|product|category|cart|checkout)(\/|$)/.test(pathname)
  const [logoutError, setLogoutError] = useState('')
  const isReaderProtectedRoute = [
    '/account',
    '/article-payment/return',
    '/event-payment/return',
    '/membership/payment/return',
    '/product-payment/return',
  ].includes(pathname)
  const menuOpen = menuOpenPath === pathname
  const searchOpen = searchOpenPath === pathname
  const accountOpen = Boolean(user && accountOpenUserId === user.id)
  const dateline = nairobiDateline()

  function closeOverlays() {
    setMenuOpenPath(null)
    setSearchOpenPath(null)
    setAccountOpenUserId(null)
  }

  function closeMenu() {
    setMenuOpenPath(null)
  }

  function closeSearch() {
    setSearchOpenPath(null)
  }

  function closeAccount() {
    setAccountOpenUserId(null)
  }

  useEffect(() => {
    if (searchOpen) searchInputRef.current?.focus()
  }, [searchOpen])

  useEffect(() => {
    if (!menuOpen) return
    const firstLink = mobileNavRef.current?.querySelector<HTMLElement>(
      'a[href], button:not([disabled])',
    )
    firstLink?.focus()
  }, [menuOpen])

  useEffect(() => {
    if (!menuOpen && !searchOpen && !accountOpen) return

    function handleKeyDown(event: KeyboardEvent) {
      if (event.key !== 'Escape') return
      if (accountOpen) {
        closeAccount()
        accountToggleRef.current?.focus()
        return
      }
      if (searchOpen) {
        closeSearch()
        searchToggleRef.current?.focus()
        return
      }
      closeMenu()
      menuToggleRef.current?.focus()
    }

    function handlePointerDown(event: MouseEvent) {
      const target = event.target as Node
      if (accountOpen && !accountMenuRef.current?.contains(target)) {
        closeAccount()
      }
      if (menuOpen && !headerRef.current?.contains(target)) {
        closeMenu()
      }
    }

    window.addEventListener('keydown', handleKeyDown)
    document.addEventListener('mousedown', handlePointerDown)
    return () => {
      window.removeEventListener('keydown', handleKeyDown)
      document.removeEventListener('mousedown', handlePointerDown)
    }
  }, [accountOpen, menuOpen, searchOpen])

  useEffect(() => {
    function updateScrolledState() {
      setScrolled(window.scrollY > 16)
    }

    updateScrolledState()
    window.addEventListener('scroll', updateScrolledState, { passive: true })
    return () => window.removeEventListener('scroll', updateScrolledState)
  }, [])

  useEffect(() => {
    document.body.dataset.peScrolled = scrolled ? 'true' : 'false'
    return () => {
      delete document.body.dataset.peScrolled
    }
  }, [scrolled])

  useEffect(() => {
    let active = true
    try {
      articleApi
        .getCategories()
        .then((list) => {
          if (!active) return
          const top = (list ?? [])
            .map((category) => ({
              name: category.name,
              slug: category.slug,
              count: category.article_count ?? category.articleCount ?? 0,
            }))
            .filter((category) => category.count > 0)
            .slice(0, 4)
          setCategories(top)
        })
        .catch(() => {
          if (active) setCategories([])
        })
    } catch {
      setCategories([])
    }
    return () => {
      active = false
    }
  }, [])

  useEffect(() => {
    let active = true
    if (!user || user.role !== 'READER' || import.meta.env.MODE === 'test') {
      setCommunityUnread(0)
      return
    }
    communityApi
      .getChannels()
      .then((channels) => {
        if (active) {
          setCommunityUnread(channels.reduce((sum, channel) => sum + channel.unreadCount, 0))
        }
      })
      .catch(() => {
        if (active) setCommunityUnread(0)
      })
    return () => {
      active = false
    }
  }, [user, pathname])

  useEffect(() => {
    if (!user || user.role !== 'READER') {
      setPassDaysLeft(null)
      return
    }
    let active = true
    membershipApi
      .getReaderMemberships(1)
      .then((page) => {
        if (!active) return
        const now = Date.now()
        const activePass = page.results
          .filter(
            (item) =>
              item.isCurrentlyActive &&
              item.periodEnd &&
              new Date(item.periodEnd).getTime() > now,
          )
          .sort(
            (a, b) =>
              new Date(b.periodEnd ?? 0).getTime() -
              new Date(a.periodEnd ?? 0).getTime(),
          )[0]
        if (!activePass?.periodEnd) {
          setPassDaysLeft(null)
          return
        }
        const remainingMs = new Date(activePass.periodEnd).getTime() - now
        setPassDaysLeft(Math.max(1, Math.ceil(remainingMs / 86_400_000)))
      })
      .catch(() => {
        if (active) setPassDaysLeft(null)
      })
    return () => {
      active = false
    }
  }, [user, pathname])

  function submitSearch(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const formData = new FormData(event.currentTarget)
    const query = String(formData.get('search') ?? '').trim()
    closeSearch()
    navigate(query ? `/articles?search=${encodeURIComponent(query)}` : '/articles')
  }

  async function handleLogout() {
    setLogoutError('')
    try {
      await logout(() => {
        closeOverlays()
        navigate('/', { replace: true })
      })
    } catch (error) {
      if (error instanceof ApiError) {
        setLogoutError(error.message)
      } else {
        throw error
      }
    }
  }

  const roleLabel = user ? accountRoleLabel(user) : ''
  const headerClasses = ['site-header', 'pe-header', scrolled ? 'is-collapsed' : '']
    .filter(Boolean)
    .join(' ')
  const categoryLinks = categories.map((category) => (
    <NavLink
      className="nav-link pe-category-link"
      key={category.slug}
      onClick={closeOverlays}
      to={`/articles?category=${encodeURIComponent(category.slug)}`}
    >
      {category.name}
    </NavLink>
  ))

  return (
    <header className={headerClasses} data-scrolled={scrolled} ref={headerRef}>
      <div className="pe-utility">
        <div className="ed-container pe-utility-inner">
          <span className="pe-dateline">{dateline}</span>
          <div className="pe-actions header-actions">
            <ThemeToggle className="header-theme-toggle pe-hide-compact" />
            {siteSettings.shopEnabled && isShopRoute && (
              <Link
                aria-label={`Cart with ${itemCount} item${itemCount === 1 ? '' : 's'}`}
                className="header-cart-link pe-hide-compact"
                onMouseEnter={() => prefetchRoute('/cart')}
                onTouchStart={() => prefetchRoute('/cart')}
                to="/cart"
              >
                <ShoppingBag aria-hidden="true" size={18} />
                {itemCount > 0 && (
                  <span aria-hidden="true" className="header-cart-count">
                    {itemCount > 99 ? '99+' : itemCount}
                  </span>
                )}
              </Link>
            )}
            <button
              className="search-toggle pe-action-link"
              type="button"
              aria-label={searchOpen ? 'Close search' : 'Search articles'}
              aria-expanded={searchOpen}
              aria-controls={searchOpen ? 'header-search-panel' : undefined}
              onClick={() => {
                setMenuOpenPath(null)
                setAccountOpenUserId(null)
                setSearchOpenPath((open) => (open === pathname ? null : pathname))
              }}
              ref={searchToggleRef}
            >
              {searchOpen ? (
                <X size={16} aria-hidden="true" />
              ) : (
                <Search size={15} aria-hidden="true" />
              )}
              <span className="search-label">Search</span>
            </button>
            <span className="pe-hide-compact">
              <NotificationBell />
            </span>
            {isLoading || (!user && authError) ? (
              <span aria-hidden="true" className="login-link login-link-pending" />
            ) : user ? (
              <div className="account-menu-wrap" ref={accountMenuRef}>
                <button
                  aria-controls="header-account-menu"
                  aria-expanded={accountOpen}
                  className="account-toggle pe-action-link"
                  onClick={() => {
                    setMenuOpenPath(null)
                    setSearchOpenPath(null)
                    setAccountOpenUserId((open) =>
                      user && open === user.id ? null : (user?.id ?? null),
                    )
                  }}
                  ref={accountToggleRef}
                  type="button"
                >
                  <UserRound aria-hidden="true" size={15} />
                  <span className="account-toggle-label">Account</span>
                  <ChevronDown aria-hidden="true" size={13} />
                </button>
                {accountOpen && (
                  <div
                    aria-label="Account menu"
                    className="account-menu"
                    id="header-account-menu"
                  >
                    <div className="account-menu-identity">
                      <strong>{user.displayName.trim() || user.email}</strong>
                      <span>{user.email}</span>
                      <small>{roleLabel}</small>
                    </div>
                    <Link onClick={closeOverlays} to="/account?tab=library">
                      My library
                    </Link>
                    <Link onClick={closeOverlays} to="/account?tab=pass">
                      My pass
                    </Link>
                    {(siteSettings.shopEnabled || siteSettings.eventsEnabled) && (
                      <Link onClick={closeOverlays} to="/account?tab=orders">
                        {siteSettings.shopEnabled && siteSettings.eventsEnabled
                          ? 'My orders and tickets'
                          : siteSettings.shopEnabled
                            ? 'My orders'
                            : 'My tickets'}
                      </Link>
                    )}
                    <Link onClick={closeOverlays} to="/account?tab=rewards">
                      My rewards
                    </Link>
                    <Link onClick={closeOverlays} to="/account?tab=settings">
                      Account settings
                    </Link>
                    <button
                      onClick={() => {
                        void handleLogout()
                      }}
                      type="button"
                    >
                      <LogOut aria-hidden="true" size={15} />
                      Log out
                    </button>
                  </div>
                )}
              </div>
            ) : (
              <Link className="login-link pe-action-link" onClick={closeOverlays} to="/login">
                Sign in
              </Link>
            )}
            {user?.isPublicationManager && (
              <Link
                aria-label="Open Studio"
                className="studio-switch pe-hide-compact"
                onClick={closeOverlays}
                onMouseEnter={() => prefetchRoute('/studio')}
                onTouchStart={() => prefetchRoute('/studio')}
                to="/studio"
              >
                Studio
              </Link>
            )}
            {passDaysLeft !== null ? (
              <Link
                className="header-pass-link pe-pass pe-hide-compact"
                onClick={closeOverlays}
                to="/account?tab=pass"
              >
                My pass <span>· {passDaysLeft} day{passDaysLeft === 1 ? '' : 's'} left</span>
              </Link>
            ) : (
              <Link
                className="button button-primary header-join pe-join pe-hide-compact"
                onClick={closeOverlays}
                to="/membership"
              >
                Become a member
              </Link>
            )}
          </div>
        </div>
      </div>

      <div className="pe-masthead ed-container">
        <Link className="wordmark pe-wordmark" to="/" aria-label="The Journal home">
          <span className="wordmark-name">{siteSettings.siteName}</span>
        </Link>
        <span className="pe-tagline">{siteSettings.tagline}</span>
      </div>

      <div className="pe-navbar">
        <div className="ed-container pe-navbar-inner">
          <button
            className="menu-toggle pe-menu-toggle"
            type="button"
            aria-label={menuOpen ? 'Close navigation menu' : 'Open navigation menu'}
            aria-expanded={menuOpen}
            aria-controls="mobile-navigation"
            onClick={() => {
              setSearchOpenPath(null)
              setAccountOpenUserId(null)
              setMenuOpenPath((open) => (open === pathname ? null : pathname))
            }}
            ref={menuToggleRef}
          >
            {menuOpen ? <X size={22} aria-hidden="true" /> : <Menu size={22} aria-hidden="true" />}
          </button>
          <Link className="pe-compact-wordmark" to="/" aria-label="The Journal home">
            {siteSettings.siteName}
          </Link>
          <nav className="desktop-nav pe-nav" aria-label="Main navigation">
            {visibleNavigation.slice(0, 1).map((item) => (
              <NavLink
                className="nav-link"
                key={item.to}
                onClick={closeOverlays}
                onMouseEnter={() => prefetchRoute(item.to)}
                onTouchStart={() => prefetchRoute(item.to)}
                to={item.to}
              >
                {item.label}
              </NavLink>
            ))}
            {categoryLinks}
            {visibleNavigation.length > 1 && (
              <span className="pe-nav-divider" aria-hidden="true" />
            )}
            {visibleNavigation.slice(1).map((item) => (
              <NavLink
                className="nav-link"
                key={item.to}
                onClick={closeOverlays}
                onMouseEnter={() => prefetchRoute(item.to)}
                onTouchStart={() => prefetchRoute(item.to)}
                to={item.to}
              >
                {item.label}
                {item.to === '/community' && communityUnread > 0 && (
                  <span aria-hidden="true" className="nav-unread-badge">
                    {communityUnread > 99 ? '99+' : communityUnread}
                  </span>
                )}
              </NavLink>
            ))}
            <Link
              aria-label="Search stories"
              className="search-toggle pe-mobile-search-button"
              to="/articles"
            >
              <Search size={19} aria-hidden="true" />
            </Link>
          </nav>
        </div>
      </div>

      {(authError || logoutError) && (
        <p className="header-auth-error" role="alert">
          {logoutError || authError}
          {authError && !logoutError && !user && !isReaderProtectedRoute && (
            <button
              className="header-auth-retry"
              onClick={() => void retrySession()}
              type="button"
            >
              Try again
            </button>
          )}
        </p>
      )}

      {searchOpen && (
        <div className="header-search pe-search-panel" id="header-search-panel">
          <form className="ed-container" onSubmit={submitSearch} role="search">
            <label className="sr-only" htmlFor="header-search-input">
              Search the writing
            </label>
            <input
              id="header-search-input"
              name="search"
              placeholder="What are you thinking about?"
              ref={searchInputRef}
              type="search"
            />
            <button className="button button-primary" type="submit">
              Search
            </button>
          </form>
        </div>
      )}

      {menuOpen && (
        <nav
          aria-label="Mobile navigation"
          className="mobile-nav pe-mobile-nav"
          data-open="true"
          id="mobile-navigation"
          ref={mobileNavRef}
        >
          <span className="mobile-nav-heading">Explore the journal</span>
          <form className="mobile-nav-search" onSubmit={submitSearch} role="search">
            <label className="sr-only" htmlFor="mobile-nav-search-input">
              Search the writing
            </label>
            <input
              id="mobile-nav-search-input"
              name="search"
              placeholder="Search articles"
              type="search"
            />
            <button className="button button-primary" type="submit">
              Search
            </button>
          </form>
          {visibleNavigation.map((item) => (
            <NavLink key={item.to} onClick={closeOverlays} to={item.to}>
              {item.label}
              {item.to === '/community' && communityUnread > 0 && (
                <span aria-hidden="true" className="nav-unread-badge">
                  {communityUnread > 99 ? '99+' : communityUnread}
                </span>
              )}
            </NavLink>
          ))}
          <div className="mobile-nav-settings">
            <ThemeToggle className="mobile-nav-theme-toggle" showLabel />
          </div>
          {isLoading || (!user && authError) ? (
            <span aria-hidden="true" className="mobile-nav-placeholder" />
          ) : user ? (
            <>
              <div className="mobile-nav-account">
                <span>{roleLabel}</span>
                <strong>{user.displayName.trim() || user.email}</strong>
                <small>{user.email}</small>
              </div>
              {user.isPublicationManager && (
                <Link className="button button-mobile" onClick={closeOverlays} to="/studio">
                  Creator Studio
                </Link>
              )}
              <Link className="button button-mobile" onClick={closeOverlays} to="/account">
                Reader account
              </Link>
              <button
                className="button button-mobile mobile-nav-signout"
                onClick={() => {
                  void handleLogout()
                }}
                type="button"
              >
                Log out
              </button>
            </>
          ) : (
            <Link className="button button-mobile" onClick={closeOverlays} to="/login">
              Log in
            </Link>
          )}
          {passDaysLeft !== null ? (
            <Link
              className="button button-mobile button-mobile-primary"
              onClick={closeOverlays}
              to="/account?tab=pass"
            >
              My pass · {passDaysLeft} day{passDaysLeft === 1 ? '' : 's'} left
            </Link>
          ) : (
            <Link
              className="button button-mobile button-mobile-primary"
              onClick={closeOverlays}
              to="/membership"
            >
              Become a member <ArrowRight size={14} aria-hidden="true" />
            </Link>
          )}
        </nav>
      )}
    </header>
  )
}

export default SiteHeader
