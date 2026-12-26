import '@testing-library/jest-dom/vitest'
import { fireEvent, render, screen } from '@testing-library/react'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { describe, expect, it, vi } from 'vitest'
import { AuthContext } from '../features/auth/auth-context'
import type { AuthContextValue } from '../features/auth/authTypes'
import { SiteSettingsContext } from '../features/site/SiteSettingsContext'
import { defaultSiteSettings } from '../features/site/siteSettingsApi'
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

  it('returns to the page the reader came from', async () => {
    render(
      <AuthContext.Provider value={buildAuthValue(reader)}>
        <MemoryRouter initialEntries={['/login?next=%2Farticles%2Fstory']}>
          <Routes>
            <Route element={<ReaderAuthPage mode="login" />} path="/login" />
            <Route element={<p>Story destination</p>} path="/articles/story" />
          </Routes>
        </MemoryRouter>
      </AuthContext.Provider>,
    )
    expect(await screen.findByText('Story destination')).toBeInTheDocument()
  })

  it('shows the sign-up form with name, username, email, password, strength meter and terms', async () => {
    const register = vi.fn()
    render(
      <AuthContext.Provider value={{ ...buildAuthValue(reader), user: null, register }}>
        <SiteSettingsContext.Provider value={{ ...defaultSiteSettings, googleEnabled: true }}>
          <MemoryRouter initialEntries={['/register']}>
            <Routes>
              <Route element={<ReaderAuthPage mode="register" />} path="/register" />
            </Routes>
          </MemoryRouter>
        </SiteSettingsContext.Provider>
      </AuthContext.Provider>,
    )
    expect(screen.getByLabelText('Name')).toBeInTheDocument()
    expect(screen.getByLabelText('Username')).toBeInTheDocument()
    expect(screen.getByLabelText('Email address')).toBeInTheDocument()
    expect(screen.getByLabelText('Password')).toBeInTheDocument()
    expect(screen.queryByLabelText('Display name')).not.toBeInTheDocument()
    expect(screen.queryByLabelText('Confirm password')).not.toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Continue with Google' })).toBeInTheDocument()
    expect(screen.getByRole('checkbox')).not.toBeChecked()
    const create = screen.getByRole('button', { name: /Create account/i })
    expect(create).toBeDisabled()

    fireEvent.change(screen.getByLabelText('Name'), { target: { value: 'New Reader' } })
    fireEvent.change(screen.getByLabelText('Username'), { target: { value: 'new_reader' } })
    fireEvent.change(screen.getByLabelText('Email address'), { target: { value: 'new@example.test' } })
    fireEvent.change(screen.getByLabelText('Password'), { target: { value: 'Reader-pass-123!' } })
    expect(screen.getByRole('progressbar', { name: 'Password strength' })).toBeInTheDocument()
    expect(screen.getByText('At least 10 characters')).toBeInTheDocument()
    expect(create).toBeDisabled()

    fireEvent.click(screen.getByRole('checkbox'))
    expect(create).toBeEnabled()
    const links = screen.getAllByRole('link')
    const termsLink = links.find((link) => link.textContent === 'Terms of Service')
    const privacyLink = links.find((link) => link.textContent === 'Privacy Policy')
    expect(termsLink).toHaveAttribute('href', '/terms-of-service')
    expect(termsLink).toHaveAttribute('target', '_blank')
    expect(privacyLink).toHaveAttribute('href', '/privacy-policy')
    expect(privacyLink).toHaveAttribute('target', '_blank')

    fireEvent.click(create)
    await vi.waitFor(() => expect(register).toHaveBeenCalledTimes(1))
    expect(register).toHaveBeenCalledWith(
      expect.objectContaining({
        displayName: 'New Reader',
        username: 'new_reader',
        email: 'new@example.test',
        termsAccepted: true,
      }),
    )
  })

  it('hides Continue with Google when Google sign-in is not configured', () => {
    render(
      <AuthContext.Provider value={{ ...buildAuthValue(reader), user: null }}>
        <SiteSettingsContext.Provider value={{ ...defaultSiteSettings, googleEnabled: false }}>
          <MemoryRouter initialEntries={['/login']}>
            <Routes>
              <Route element={<ReaderAuthPage mode="login" />} path="/login" />
            </Routes>
          </MemoryRouter>
        </SiteSettingsContext.Provider>
      </AuthContext.Provider>,
    )
    expect(screen.queryByRole('button', { name: 'Continue with Google' })).toBeNull()
    expect(screen.getByRole('button', { name: /Log in/i })).toBeInTheDocument()
  })

  it('shows a friendly message when Google consent is cancelled', () => {
    render(
      <AuthContext.Provider value={{ ...buildAuthValue(reader), user: null }}>
        <SiteSettingsContext.Provider value={{ ...defaultSiteSettings, googleEnabled: true }}>
          <MemoryRouter initialEntries={['/login?oauth_error=access_denied']}>
            <Routes>
              <Route element={<ReaderAuthPage mode="login" />} path="/login" />
            </Routes>
          </MemoryRouter>
        </SiteSettingsContext.Provider>
      </AuthContext.Provider>,
    )
    expect(
      screen.getByText(/Google sign-in was cancelled/i),
    ).toBeInTheDocument()
  })
})
