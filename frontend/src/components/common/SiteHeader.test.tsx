import '@testing-library/jest-dom/vitest'
import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { describe, expect, it, vi } from 'vitest'
import { AuthContext } from '../../features/auth/auth-context'
import type { AuthContextValue } from '../../features/auth/authTypes'
import { ApiError } from '../../features/auth/apiClient'
import { membershipApi } from '../../features/memberships/membershipApi'
import { notificationsApi } from '../../features/notifications/notificationsApi'
import { articleApi } from '../../features/articles/articleApi'
import SiteHeader from './SiteHeader'

const reader: NonNullable<AuthContextValue['user']> = {
  id: 8,
  email: 'reader@example.test',
  displayName: 'Reader',
  role: 'READER',
  createdAt: '2025-01-01T00:00:00Z',
  isPlatformOwner: false,
  isPublicationManager: false,
  isPrimaryOwner: false,
}

const manager = {
  ...reader,
  email: 'manager@example.test',
  displayName: 'Manager',
  isPublicationManager: true,
}

const primaryOwner = {
  ...manager,
  isPrimaryOwner: true,
}

const platformOwner = {
  ...reader,
  email: 'owner@example.test',
  displayName: 'Owner',
  role: 'ADMIN' as const,
  isPlatformOwner: true,
  isPublicationManager: true,
}

function buildAuthValue(
  overrides: Partial<AuthContextValue> = {},
): AuthContextValue {
  return {
    user: null,
    isLoading: false,
    authError: null,
    login: vi.fn(),
    register: vi.fn(),
    logout: vi.fn(),
    retrySession: vi.fn(),
    ...overrides,
  }
}

function renderHeader(authValue: AuthContextValue, path = '/') {
  return render(
    <AuthContext.Provider value={authValue}>
      <MemoryRouter initialEntries={[path]}>
        <SiteHeader />
      </MemoryRouter>
    </AuthContext.Provider>,
  )
}

function openAccountMenu() {
  const menu = document.getElementById('header-account-menu')
  if (!menu) {
    fireEvent.click(screen.getByRole('button', { name: 'Account' }))
  }
  return document.getElementById('header-account-menu') as HTMLElement
}

function openMobileMenu() {
  fireEvent.click(screen.getByRole('button', { name: 'Open navigation menu' }))
}

describe('SiteHeader cart visibility', () => {
  it('shows the cart only on shop routes, not on the home page or other areas', () => {
    for (const path of ['/', '/articles', '/community', '/events', '/account', '/studio', '/membership']) {
      const view = renderHeader(buildAuthValue({ user: reader }), path)
      expect(screen.queryByRole('link', { name: /cart with/i })).toBeNull()
      view.unmount()
    }
    for (const path of ['/products', '/products/tote-bag', '/cart', '/checkout']) {
      const view = renderHeader(buildAuthValue({ user: reader }), path)
      expect(screen.getByRole('link', { name: /cart with/i })).toBeInTheDocument()
      view.unmount()
    }
  })
})

describe('SiteHeader authentication state', () => {
  it('shows neither log in nor log out while the session is being checked', () => {
    const { container } = renderHeader(
      buildAuthValue({ isLoading: true, user: reader }),
    )

    expect(screen.queryByRole('link', { name: /sign in/i })).toBeNull()
    expect(screen.queryByRole('button', { name: /log out/i })).toBeNull()
    expect(screen.queryByRole('button', { name: /account/i })).toBeNull()
    expect(container.querySelector('.login-link-pending')).not.toBeNull()
  })

  it('shows the reader account links and log out once authenticated in the account menu', () => {
    renderHeader(buildAuthValue({ isLoading: false, user: reader }))

    expect(screen.queryByRole('link', { name: /sign in/i })).toBeNull()
    openAccountMenu()
    expect(screen.getByRole('link', { name: 'My library' })).toHaveAttribute(
      'href',
      '/account?tab=library',
    )
    expect(screen.getByRole('link', { name: 'My pass' })).toHaveAttribute('href', '/account?tab=pass')
    expect(screen.getByRole('link', { name: 'My orders and tickets' })).toHaveAttribute(
      'href',
      '/account?tab=orders',
    )
    expect(screen.getByRole('link', { name: 'My rewards' })).toHaveAttribute('href', '/account?tab=rewards')
    expect(screen.getByRole('link', { name: 'Account settings' })).toHaveAttribute(
      'href',
      '/account?tab=settings',
    )
    expect(screen.getByRole('button', { name: /log out/i })).toBeInTheDocument()
    expect(screen.getByText('Reader account', { selector: 'small' })).toBeInTheDocument()
  })

  it('shows Studio navigation only to an authorized manager', () => {
    const { rerender } = renderHeader(buildAuthValue({ user: manager }))

    expect(screen.getByRole('link', { name: /open studio/i })).toHaveAttribute(
      'href',
      '/studio',
    )
    openAccountMenu()
    expect(screen.getAllByText('Publication manager').length).toBeGreaterThan(0)

    openMobileMenu()
    expect(
      screen.getByRole('link', { name: 'Creator Studio' }),
    ).toHaveAttribute('href', '/studio')

    rerender(
      <AuthContext.Provider value={buildAuthValue({ user: reader })}>
        <MemoryRouter>
          <SiteHeader />
        </MemoryRouter>
      </AuthContext.Provider>,
    )
    expect(screen.queryByRole('link', { name: 'Studio' })).toBeNull()
    expect(screen.queryByRole('link', { name: 'Creator Studio' })).toBeNull()
  })

  it('distinguishes publication owner and platform owner labels', () => {
    const { rerender } = renderHeader(buildAuthValue({ user: primaryOwner }))

    openAccountMenu()
    expect(
      screen.getAllByText('Publication owner').length,
    ).toBeGreaterThan(0)

    rerender(
      <AuthContext.Provider value={buildAuthValue({ user: platformOwner })}>
        <MemoryRouter>
          <SiteHeader />
        </MemoryRouter>
      </AuthContext.Provider>,
    )
    openAccountMenu()
    expect(screen.getAllByText('Platform owner').length).toBeGreaterThan(0)
  })

  it('shows sign in and Become a member for an anonymous reader', () => {
    renderHeader(buildAuthValue({ isLoading: false, user: null }))

    expect(screen.getByRole('link', { name: /sign in/i })).toHaveAttribute(
      'href',
      '/login',
    )
    expect(screen.getByRole('link', { name: /become a member/i })).toHaveAttribute(
      'href',
      '/membership',
    )
    expect(screen.queryByRole('button', { name: /log out/i })).toBeNull()
    expect(screen.queryByRole('button', { name: /account/i })).toBeNull()
  })

  it('never flashes the anonymous state before the session resolves', () => {
    const { rerender } = renderHeader(
      buildAuthValue({ isLoading: true, user: null }),
    )

    expect(screen.queryByRole('link', { name: /sign in/i })).toBeNull()

    rerender(
      <AuthContext.Provider
        value={buildAuthValue({ isLoading: false, user: reader })}
      >
        <MemoryRouter>
          <SiteHeader />
        </MemoryRouter>
      </AuthContext.Provider>,
    )

    expect(screen.queryByRole('link', { name: /sign in/i })).toBeNull()
    openAccountMenu()
    expect(screen.getByRole('button', { name: /log out/i })).toBeInTheDocument()
  })

  it('surfaces an authentication error exactly once', () => {
    const retrySession = vi.fn().mockResolvedValue(undefined)
    renderHeader(
      buildAuthValue({
        isLoading: false,
        user: null,
        authError: 'Your reader session could not be verified.',
        retrySession,
      }),
    )

    expect(screen.getAllByRole('alert')).toHaveLength(1)
    expect(
      screen.getByText('Your reader session could not be verified.'),
    ).toBeInTheDocument()
    expect(screen.queryByRole('link', { name: /sign in/i })).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }))
    expect(retrySession).toHaveBeenCalledOnce()
  })

  it('keeps authenticated navigation and reports a failed logout', async () => {
    const logout = vi
      .fn()
      .mockRejectedValue(new ApiError('The session could not be ended.', 503))
    renderHeader(buildAuthValue({ user: reader, logout }))

    openAccountMenu()
    fireEvent.click(screen.getByRole('button', { name: /log out/i }))

    expect(
      await screen.findByText('The session could not be ended.'),
    ).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Account' })).toBeInTheDocument()
    expect(screen.queryByRole('link', { name: /sign in/i })).toBeNull()
  })

  it('closes the mobile menu with Escape and returns focus to the toggle', () => {
    renderHeader(buildAuthValue({ user: reader }))

    const toggle = screen.getByRole('button', { name: 'Open navigation menu' })
    openMobileMenu()
    expect(screen.getByRole('link', { name: 'Reader account' })).toBeInTheDocument()
    expect(screen.getAllByRole('link', { name: 'About' })).toHaveLength(2)

    fireEvent.keyDown(window, { key: 'Escape' })
    expect(screen.queryByRole('link', { name: 'Reader account' })).toBeNull()
    expect(toggle).toHaveFocus()
  })

  it('keeps Home, Membership and Offers out of the main navigation', () => {
    renderHeader(buildAuthValue({ user: null }))
    const mainNav = screen.getByRole('navigation', { name: 'Main navigation' })
    expect(mainNav).not.toHaveTextContent('Home')
    expect(mainNav).not.toHaveTextContent('Membership')
    expect(mainNav).not.toHaveTextContent('Offers')
    expect(mainNav).toHaveTextContent('Stories')
    expect(mainNav).toHaveTextContent('Community')
    expect(mainNav).toHaveTextContent('About')
  })
})

describe('SiteHeader membership state', () => {
  it('shows Become a member only to readers without an active pass', async () => {
    vi.spyOn(membershipApi, 'getReaderMemberships').mockResolvedValue({
      count: 0,
      next: null,
      previous: null,
      results: [],
    })
    renderHeader(buildAuthValue({ user: reader }))
    expect(
      await screen.findByRole('link', { name: /become a member/i }),
    ).toBeInTheDocument()
  })

  it('shows My pass with days left to an active member', async () => {
    const periodEnd = new Date(Date.now() + 10 * 86_400_000).toISOString()
    vi.spyOn(membershipApi, 'getReaderMemberships').mockResolvedValue({
      count: 1,
      next: null,
      previous: null,
      results: [
        {
          id: 1,
          plan: {
            id: 1,
            name: 'Monthly',
            slug: 'monthly',
            description: '',
            price: '500.00',
            currency: 'KES',
            durationDays: 30,
            billingInterval: 'MONTHLY',
            benefits: [],
            isActive: true,
            createdAt: '2026-01-01T00:00:00Z',
            updatedAt: '2026-01-01T00:00:00Z',
          },
          status: 'ACTIVE',
          startDate: '2026-12-01T00:00:00Z',
          periodStart: '2026-12-01T00:00:00Z',
          periodEnd,
          cancelledAt: null,
          isCurrentlyActive: true,
          isComplimentary: false,
          grantedAt: null,
          createdAt: '2026-12-01T00:00:00Z',
          updatedAt: '2026-12-01T00:00:00Z',
        },
      ],
    })
    renderHeader(buildAuthValue({ user: reader }))
    const pass = await screen.findByRole('link', { name: /my pass/i })
    expect(pass).toHaveAttribute('href', '/account?tab=pass')
    expect(pass).toHaveTextContent(/days left/i)
    expect(screen.queryByRole('link', { name: /become a member/i })).toBeNull()
  })
})

describe('NotificationBell popover', () => {
  it('renders the panel as a dialog outside the navigation flow and closes on Escape', async () => {
    vi.spyOn(membershipApi, 'getReaderMemberships').mockResolvedValue({
      count: 0,
      next: null,
      previous: null,
      results: [],
    })
    vi.spyOn(notificationsApi, 'count').mockResolvedValue(2)
    vi.spyOn(notificationsApi, 'list').mockResolvedValue({
      results: [
        {
          id: 1,
          kind: 'MENTIONED',
          text: 'Ada mentioned you in General',
          link: '/community',
          read: false,
          created_at: new Date(Date.now() - 2 * 3600 * 1000).toISOString(),
        },
      ],
      unread_count: 2,
      has_more: false,
      page: 1,
    })
    renderHeader(buildAuthValue({ user: reader }))

    const bell = await screen.findByRole('button', { name: /Notifications, 2 unread/i })
    fireEvent.click(bell)
    const panel = await screen.findByRole('dialog', { name: 'Notifications' })
    expect(panel).toBeInTheDocument()
    expect(panel.closest('nav')).toBeNull()
    expect(panel.parentElement).not.toBe(bell.parentElement?.closest('nav'))
    expect(await screen.findByText('Ada mentioned you in General')).toBeInTheDocument()
    expect(screen.getByText('2h ago')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: /Mark all read/i })).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'View all' })).toHaveAttribute('href', '/notifications')

    fireEvent.keyDown(window, { key: 'Escape' })
    expect(screen.queryByRole('dialog', { name: 'Notifications' })).toBeNull()
  })

  it('shows the empty state when there are no notifications', async () => {
    vi.spyOn(membershipApi, 'getReaderMemberships').mockResolvedValue({
      count: 0,
      next: null,
      previous: null,
      results: [],
    })
    vi.spyOn(notificationsApi, 'count').mockResolvedValue(0)
    vi.spyOn(notificationsApi, 'list').mockResolvedValue({
      results: [],
      unread_count: 0,
      has_more: false,
      page: 1,
    })
    renderHeader(buildAuthValue({ user: reader }))
    fireEvent.click(await screen.findByRole('button', { name: 'Notifications' }))
    expect(await screen.findByText("You're all caught up.")).toBeInTheDocument()
  })
})

describe('SiteHeader photo-editorial masthead', () => {
  it('shows the Nairobi dateline and the tagline from settings', () => {
    renderHeader(buildAuthValue({ user: null }))
    expect(screen.getByText(/^Nairobi · /)).toBeInTheDocument()
  })

  it('adds top categories with published stories to the main navigation', async () => {
    vi.spyOn(articleApi, 'getCategories').mockResolvedValue([
      { id: 1, name: 'Politics', slug: 'politics', description: '', article_count: 9 },
      { id: 2, name: 'Culture', slug: 'culture', description: '', article_count: 7 },
      { id: 3, name: 'Ideas', slug: 'ideas', description: '', article_count: 5 },
      { id: 4, name: 'Womanhood', slug: 'womanhood', description: '', article_count: 3 },
      { id: 5, name: 'Fifth', slug: 'fifth', description: '', article_count: 2 },
      { id: 6, name: 'Empty', slug: 'empty', description: '', article_count: 0 },
    ])
    renderHeader(buildAuthValue({ user: null }))
    const mainNav = screen.getByRole('navigation', { name: 'Main navigation' })
    await waitFor(() => expect(mainNav).toHaveTextContent('Politics'))
    expect(mainNav).toHaveTextContent('Culture')
    expect(mainNav).toHaveTextContent('Ideas')
    expect(mainNav).toHaveTextContent('Womanhood')
    expect(mainNav).not.toHaveTextContent('Fifth')
    expect(mainNav).not.toHaveTextContent('Empty')
  })

  it('collapses the masthead to the compact bar on scroll', () => {
    const { container } = renderHeader(buildAuthValue({ user: null }))
    const header = container.querySelector('.site-header') as HTMLElement
    expect(header).not.toHaveClass('is-collapsed')
    Object.defineProperty(window, 'scrollY', { value: 120, configurable: true })
    fireEvent.scroll(window)
    expect(header).toHaveClass('is-collapsed')
    expect(header).toHaveAttribute('data-scrolled', 'true')
    Object.defineProperty(window, 'scrollY', { value: 0, configurable: true })
    fireEvent.scroll(window)
    expect(header).not.toHaveClass('is-collapsed')
  })

  it('opens the full-height mobile menu with all navigation links', () => {
    renderHeader(buildAuthValue({ user: null }))
    openMobileMenu()
    const menu = screen.getByRole('navigation', { name: 'Mobile navigation' })
    expect(menu).toHaveClass('pe-mobile-nav')
    expect(menu).toHaveTextContent('Stories')
    expect(menu).toHaveTextContent('Community')
    expect(menu).toHaveTextContent('About')
  })
})
