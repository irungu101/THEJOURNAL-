import { render, screen, waitFor } from '@testing-library/react'
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { ReactNode } from 'react'
import { AuthContext } from './auth-context'
import type { AuthUser } from './authTypes'
import {
  LOGIN_INTENT_KEY,
  LOGIN_INTENT_TTL_MS,
  clearLoginIntent,
  postLoginDestination,
  readLoginIntent,
  rememberLoginIntent,
  roleHome,
} from './postLoginRedirect'
import RequireAuth from './RequireAuth'
import ReaderAuthPage from '../../pages/ReaderAuthPage'

const reader: AuthUser = {
  id: 1,
  email: 'reader@example.com',
  displayName: 'Reader',
  username: 'reader',
  role: 'READER',
  createdAt: '2026-01-01T00:00:00Z',
  isPrimaryOwner: false,
  isPlatformOwner: false,
  isPublicationManager: false,
  needsUsernameConfirmation: false,
}

const owner: AuthUser = {
  ...reader,
  id: 2,
  email: 'owner@example.com',
  displayName: 'Owner',
  username: 'owner',
  role: 'CREATOR',
  isPlatformOwner: true,
  isPublicationManager: true,
}

function LocationProbe() {
  const location = useLocation()
  return <div data-testid="location">{`${location.pathname}${location.search}${location.hash}`}</div>
}

function authValue(user: AuthUser | null, overrides: Partial<React.ContextType<typeof AuthContext>> = {}) {
  return {
    user,
    isLoading: false,
    authError: null,
    login: vi.fn(),
    register: vi.fn(),
    chooseUsername: vi.fn(),
    logout: vi.fn(),
    retrySession: vi.fn(),
    ...overrides,
  } as React.ContextType<typeof AuthContext>
}

function renderWithAuth(user: AuthUser | null, initialPath: string, element: ReactNode) {
  return render(
    <AuthContext.Provider value={authValue(user)}>
      <MemoryRouter initialEntries={[initialPath]}>
        <Routes>
          <Route path="/login" element={element} />
          <Route path="/register" element={element} />
          <Route path="/account" element={<LocationProbe />} />
          <Route path="/studio/*" element={<LocationProbe />} />
          <Route path="/checkout" element={<LocationProbe />} />
          <Route path="/membership/payment/return" element={<LocationProbe />} />
          <Route path="/choose-username" element={<LocationProbe />} />
          <Route element={<RequireAuth />}>
            <Route path="/protected" element={<LocationProbe />} />
          </Route>
        </Routes>
      </MemoryRouter>
    </AuthContext.Provider>,
  )
}

describe('post-login routing', () => {
  beforeEach(() => {
    window.sessionStorage.clear()
  })

  it('sends a plain login to /account for readers and /studio for the owner and staff', () => {
    expect(postLoginDestination(reader, null)).toBe('/account')
    expect(postLoginDestination(owner, null)).toBe('/studio')
    expect(postLoginDestination({ ...reader, isPublicationManager: true }, null)).toBe('/studio')
    expect(roleHome(reader)).toBe('/account')
    expect(roleHome(owner)).toBe('/studio')
    expect(readLoginIntent()).toBeNull()
  })

  it('returns to checkout after login when checkout stored an intent', () => {
    rememberLoginIntent('/checkout', 'checkout')
    const stored = readLoginIntent()
    expect(stored?.path).toBe('/checkout')
    expect(stored?.reason).toBe('checkout')
    expect(stored!.expiresAt).toBeGreaterThan(Date.now() + LOGIN_INTENT_TTL_MS - 5000)
    expect(postLoginDestination(reader)).toBe('/checkout')
    expect(readLoginIntent()).toBeNull()
  })

  it('falls back to the role home when the intent has expired', () => {
    const now = 1_000_000
    rememberLoginIntent('/checkout', 'checkout', now)
    expect(readLoginIntent(now + LOGIN_INTENT_TTL_MS + 1)).toBeNull()
    expect(postLoginDestination(reader, null, now + LOGIN_INTENT_TTL_MS + 1)).toBe('/account')
    expect(postLoginDestination(owner, null, now + LOGIN_INTENT_TTL_MS + 1)).toBe('/studio')
  })

  it('rejects unsafe stored paths and unsafe explicit next values', () => {
    for (const unsafe of ['https://evil.example/steal', '//evil.example/x', '/\\evil', 'javascript:alert(1)']) {
      rememberLoginIntent(unsafe, 'checkout')
      expect(window.sessionStorage.getItem(LOGIN_INTENT_KEY)).toBeNull()
      expect(readLoginIntent()).toBeNull()
      expect(postLoginDestination(reader, unsafe)).toBe('/account')
    }
    window.sessionStorage.setItem(
      LOGIN_INTENT_KEY,
      JSON.stringify({ path: '//evil.example', reason: 'x', expiresAt: Date.now() + 60_000 }),
    )
    expect(readLoginIntent()).toBeNull()
    expect(window.sessionStorage.getItem(LOGIN_INTENT_KEY)).toBeNull()
  })

  it('preserves the destination through the username step', () => {
    rememberLoginIntent('/checkout', 'checkout')
    // ReaderAuthPage sends a user who still needs a username to /choose-username.
    renderWithAuth(
      { ...reader, needsUsernameConfirmation: true },
      '/login',
      <ReaderAuthPage mode="login" />,
    )
    expect(screen.getByTestId('location')).toHaveTextContent('/choose-username')
    expect(readLoginIntent()?.path).toBe('/checkout')
    // The username step consumes the intent once the username is saved.
    const pending = { ...reader, needsUsernameConfirmation: false }
    expect(postLoginDestination(pending, null)).toBe('/checkout')
  })

  it('redirects an already logged-in user from /login or /signup to their home', async () => {
    renderWithAuth(reader, '/login', <ReaderAuthPage mode="login" />)
    await waitFor(() => expect(screen.getByTestId('location')).toHaveTextContent('/account'))
  })

  it('redirects an already logged-in owner from /login to /studio', async () => {
    renderWithAuth(owner, '/login', <ReaderAuthPage mode="login" />)
    await waitFor(() => expect(screen.getByTestId('location')).toHaveTextContent('/studio'))
  })

  it('remembers a protected page so login returns there', async () => {
    renderWithAuth(null, '/protected?tab=1', <ReaderAuthPage mode="login" />)
    await waitFor(() => expect(readLoginIntent()?.path).toBe('/protected?tab=1'))
    expect(window.sessionStorage.getItem(LOGIN_INTENT_KEY)).toContain('protected')
    clearLoginIntent()
  })

  it('keeps the payment-return reference intact through login', () => {
    const referencePath = '/membership/payment/return?reference=ref_123&trxref=ref_123'
    rememberLoginIntent(referencePath, 'payment-return')
    expect(postLoginDestination(reader, null)).toBe(referencePath)
    expect(postLoginDestination(reader, referencePath)).toBe(referencePath)
  })

  it('stores an intent for a plain login link without changing the default destination', () => {
    rememberLoginIntent('/community', 'community')
    expect(readLoginIntent()?.path).toBe('/community')
    clearLoginIntent()
    expect(postLoginDestination(reader)).toBe('/account')
  })
})
