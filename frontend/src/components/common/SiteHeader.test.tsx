import '@testing-library/jest-dom/vitest'
import { fireEvent, render, screen } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { describe, expect, it, vi } from 'vitest'
import { AuthContext } from '../../features/auth/auth-context'
import type { AuthContextValue } from '../../features/auth/authTypes'
import { ApiError } from '../../features/auth/apiClient'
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

    expect(screen.queryByRole('link', { name: /log in/i })).toBeNull()
    expect(screen.queryByRole('button', { name: /log out/i })).toBeNull()
    expect(screen.queryByRole('button', { name: /account/i })).toBeNull()
    expect(container.querySelector('.login-link-pending')).not.toBeNull()
  })

  it('shows the reader account and log out once authenticated in the account menu', () => {
    renderHeader(buildAuthValue({ isLoading: false, user: reader }))

    expect(screen.queryByRole('link', { name: /log in/i })).toBeNull()
    openAccountMenu()
    expect(screen.getByRole('link', { name: /reader account/i })).toHaveAttribute(
      'href',
      '/account',
    )
    expect(screen.getByRole('button', { name: /log out/i })).toBeInTheDocument()
    expect(screen.getByText('Reader account', { selector: 'small' })).toBeInTheDocument()
  })

  it('shows Studio navigation only to an authorized manager', () => {
    const { rerender } = renderHeader(buildAuthValue({ user: manager }))

    openAccountMenu()
    expect(screen.getByRole('link', { name: 'Studio' })).toHaveAttribute(
      'href',
      '/studio',
    )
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

  it('shows log in and Become a member for an anonymous reader', () => {
    renderHeader(buildAuthValue({ isLoading: false, user: null }))

    expect(screen.getByRole('link', { name: /log in/i })).toHaveAttribute(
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

    expect(screen.queryByRole('link', { name: /log in/i })).toBeNull()

    rerender(
      <AuthContext.Provider
        value={buildAuthValue({ isLoading: false, user: reader })}
      >
        <MemoryRouter>
          <SiteHeader />
        </MemoryRouter>
      </AuthContext.Provider>,
    )

    expect(screen.queryByRole('link', { name: /log in/i })).toBeNull()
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
    expect(screen.queryByRole('link', { name: /log in/i })).toBeNull()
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
    expect(screen.queryByRole('link', { name: /log in/i })).toBeNull()
  })

  it('closes the mobile menu with Escape and returns focus to the toggle', () => {
    renderHeader(buildAuthValue({ user: reader }))

    const toggle = screen.getByRole('button', { name: 'Open navigation menu' })
    openMobileMenu()
    expect(screen.getByRole('link', { name: 'Reader account' })).toBeInTheDocument()

    fireEvent.keyDown(window, { key: 'Escape' })
    expect(screen.queryByRole('link', { name: 'Reader account' })).toBeNull()
    expect(toggle).toHaveFocus()
  })
})
