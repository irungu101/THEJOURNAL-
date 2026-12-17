import '@testing-library/jest-dom/vitest'
import { fireEvent, render, screen } from '@testing-library/react'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { describe, expect, it, vi } from 'vitest'
import { AuthContext } from './auth-context'
import type { AuthContextValue } from './authTypes'
import RequireAuth from './RequireAuth'
import RequireStudioManager from './RequireStudioManager'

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

const creatorWithoutManagerAccess = {
  ...reader,
  role: 'CREATOR' as const,
}

const publicationManager = {
  ...creatorWithoutManagerAccess,
  isPublicationManager: true,
  isPrimaryOwner: true,
}

function authValue(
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

describe('authentication route guards', () => {
  it('waits for the initial session check before redirecting a protected reader route', () => {
    render(
      <MemoryRouter initialEntries={['/account']}>
        <AuthContext.Provider
          value={authValue({ isLoading: true })}
        >
          <Routes>
            <Route element={<RequireAuth />}>
              <Route path="/account" element={<p>Reader account</p>} />
            </Route>
            <Route path="/login" element={<p>Login page</p>} />
          </Routes>
        </AuthContext.Provider>
      </MemoryRouter>,
    )

    expect(screen.getByText('Checking your reader session…')).toBeInTheDocument()
    expect(screen.queryByText('Login page')).toBeNull()
  })

  it('offers session verification retry instead of redirecting an unknown reader', () => {
    const retrySession = vi.fn().mockResolvedValue(undefined)
    render(
      <MemoryRouter initialEntries={['/account']}>
        <AuthContext.Provider
          value={authValue({
            authError: 'The reader session could not be verified.',
            retrySession,
          })}
        >
          <Routes>
            <Route element={<RequireAuth />}>
              <Route path="/account" element={<p>Reader account</p>} />
            </Route>
            <Route path="/login" element={<p>Login page</p>} />
          </Routes>
        </AuthContext.Provider>
      </MemoryRouter>,
    )

    expect(
      screen.getByText('The reader session could not be verified.'),
    ).toBeInTheDocument()
    expect(screen.queryByText('Reader account')).toBeNull()
    expect(screen.queryByText('Login page')).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }))
    expect(retrySession).toHaveBeenCalledOnce()
  })

  it('offers session verification retry instead of redirecting unknown Studio access', () => {
    const retrySession = vi.fn().mockResolvedValue(undefined)
    render(
      <MemoryRouter initialEntries={['/studio']}>
        <AuthContext.Provider
          value={authValue({
            authError: 'The reader session could not be verified.',
            retrySession,
          })}
        >
          <Routes>
            <Route element={<RequireStudioManager />}>
              <Route path="/studio" element={<p>Studio dashboard</p>} />
            </Route>
            <Route path="/login" element={<p>Login page</p>} />
          </Routes>
        </AuthContext.Provider>
      </MemoryRouter>,
    )

    expect(
      screen.getByText('The reader session could not be verified.'),
    ).toBeInTheDocument()
    expect(screen.queryByText('Studio dashboard')).toBeNull()
    expect(screen.queryByText('Login page')).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }))
    expect(retrySession).toHaveBeenCalledOnce()
  })

  it('continues to require explicit publication-manager metadata', () => {
    render(
      <MemoryRouter initialEntries={['/studio']}>
        <AuthContext.Provider
          value={authValue({ user: creatorWithoutManagerAccess })}
        >
          <Routes>
            <Route element={<RequireStudioManager />}>
              <Route path="/studio" element={<p>Studio dashboard</p>} />
            </Route>
            <Route path="/" element={<p>Public home</p>} />
          </Routes>
        </AuthContext.Provider>
      </MemoryRouter>,
    )

    expect(screen.getByText('Public home')).toBeInTheDocument()
    expect(screen.queryByText('Studio dashboard')).toBeNull()
  })

  it('allows an explicit publication manager into Studio', () => {
    render(
      <MemoryRouter initialEntries={['/studio']}>
        <AuthContext.Provider value={authValue({ user: publicationManager })}>
          <Routes>
            <Route element={<RequireStudioManager />}>
              <Route path="/studio" element={<p>Studio dashboard</p>} />
            </Route>
            <Route path="/" element={<p>Public home</p>} />
          </Routes>
        </AuthContext.Provider>
      </MemoryRouter>,
    )

    expect(screen.getByText('Studio dashboard')).toBeInTheDocument()
  })
})
