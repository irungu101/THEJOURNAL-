import '@testing-library/jest-dom/vitest'
import { render, screen } from '@testing-library/react'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { describe, expect, it, vi } from 'vitest'
import { AuthContext } from '../features/auth/auth-context'
import type { AuthContextValue } from '../features/auth/authTypes'
import ReaderAuthPage from './ReaderAuthPage'

const manager = {
  id: 1,
  email: 'manager@example.test',
  displayName: 'Manager',
  role: 'CREATOR' as const,
  createdAt: '2025-01-01T00:00:00Z',
  isPlatformOwner: false,
  isPublicationManager: true,
  isPrimaryOwner: false,
}

const reader = {
  ...manager,
  id: 2,
  email: 'reader@example.test',
  displayName: 'Reader',
  role: 'READER' as const,
  isPublicationManager: false,
}

function buildAuthValue(user: NonNullable<AuthContextValue['user']>): AuthContextValue {
  return {
    user,
    isLoading: false,
    authError: null,
    login: vi.fn(),
    register: vi.fn(),
    logout: vi.fn(),
    retrySession: vi.fn(),
  }
}

function renderLogin(user: NonNullable<AuthContextValue['user']>) {
  return render(
    <AuthContext.Provider value={buildAuthValue(user)}>
      <MemoryRouter initialEntries={['/login']}>
        <Routes>
          <Route element={<ReaderAuthPage mode="login" />} path="/login" />
          <Route element={<p>Studio destination</p>} path="/studio" />
          <Route element={<p>Reader account destination</p>} path="/account" />
        </Routes>
      </MemoryRouter>
    </AuthContext.Provider>,
  )
}

describe('ReaderAuthPage authenticated redirects', () => {
  it('routes an authenticated manager to Studio by default', async () => {
    renderLogin(manager)
    expect(await screen.findByText('Studio destination')).toBeInTheDocument()
  })

  it('keeps an ordinary reader out of Studio after login', async () => {
    renderLogin(reader)
    expect(await screen.findByText('Reader account destination')).toBeInTheDocument()
    expect(screen.queryByText('Studio destination')).toBeNull()
  })
})
