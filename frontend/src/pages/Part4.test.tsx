import '@testing-library/jest-dom/vitest'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { useState } from 'react'
import { fireEvent, render, screen } from '@testing-library/react'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { describe, expect, it, vi } from 'vitest'
import AuthLayout from '../components/auth/AuthLayout'
import { AuthContext } from '../features/auth/auth-context'
import type { AuthContextValue } from '../features/auth/authTypes'
import { defaultSiteSettings } from '../features/site/siteSettingsApi'
import { SiteSettingsContext } from '../features/site/SiteSettingsContext'
import ChooseUsernamePage from './ChooseUsernamePage'
import ReaderAuthPage from './ReaderAuthPage'

const googleUser = {
  id: 9,
  email: 'google@example.test',
  displayName: 'Google Reader',
  username: 'google_reader',
  needsUsernameConfirmation: true,
  role: 'READER' as const,
  createdAt: '2026-01-01T00:00:00Z',
  isPlatformOwner: false,
  isPublicationManager: false,
  isPrimaryOwner: false,
}

function authValue(overrides: Partial<AuthContextValue> = {}): AuthContextValue {
  return {
    user: null,
    isLoading: false,
    authError: null,
    login: vi.fn(),
    register: vi.fn(),
    logout: vi.fn(),
    retrySession: vi.fn(),
    chooseUsername: vi.fn(),
    ...overrides,
  }
}

describe('Part 4 sign-up page and terms', () => {
  it('uses the shared centred AuthLayout card with a 440px max width', () => {
    const css = readFileSync(
      resolve(__dirname, '../components/auth/AuthLayout.css'),
      'utf8',
    )
    expect(css).toMatch(/\.auth-card\s*\{[^}]*max-width:\s*440px/s)
    expect(css).toMatch(/\.auth-screen\s*\{[^}]*place-items:\s*center/s)
    const { container } = render(
      <AuthLayout eyebrow="Reader accounts" title="Join the journal.">
        <p>Body</p>
      </AuthLayout>,
    )
    expect(container.querySelector('.auth-screen .auth-card h1')).toHaveTextContent(
      'Join the journal.',
    )
  })

  it('keeps Create account disabled until the form is valid and terms are ticked', () => {
    const register = vi.fn()
    render(
      <AuthContext.Provider value={authValue({ register })}>
        <SiteSettingsContext.Provider value={{ ...defaultSiteSettings, googleEnabled: false }}>
          <MemoryRouter initialEntries={['/register?next=%2Farticles%2Fstory']}>
            <Routes>
              <Route element={<ReaderAuthPage mode="register" />} path="/register" />
            </Routes>
          </MemoryRouter>
        </SiteSettingsContext.Provider>
      </AuthContext.Provider>,
    )
    const create = screen.getByRole('button', { name: /Create account/i })
    expect(create).toBeDisabled()
    expect(screen.queryByRole('button', { name: 'Continue with Google' })).toBeNull()
    expect(document.querySelector('.auth-divider')).toBeNull()

    fireEvent.change(screen.getByLabelText('Name'), { target: { value: 'Amina' } })
    fireEvent.change(screen.getByLabelText('Username'), { target: { value: 'amina' } })
    fireEvent.change(screen.getByLabelText('Email address'), { target: { value: 'amina@example.test' } })
    fireEvent.change(screen.getByLabelText('Password'), { target: { value: 'short' } })
    fireEvent.click(screen.getByRole('checkbox'))
    expect(create).toBeDisabled()
    expect(screen.getByText('Weak')).toBeInTheDocument()

    fireEvent.change(screen.getByLabelText('Password'), {
      target: { value: 'A-longer-password-123!' },
    })
    expect(screen.getByRole('progressbar', { name: 'Password strength' })).toHaveAttribute(
      'aria-valuenow',
      '5',
    )
    expect(create).toBeEnabled()
  })

  it('toggles password visibility and shows Google above the or divider when configured', () => {
    render(
      <AuthContext.Provider value={authValue()}>
        <SiteSettingsContext.Provider value={{ ...defaultSiteSettings, googleEnabled: true }}>
          <MemoryRouter initialEntries={['/register']}>
            <Routes>
              <Route element={<ReaderAuthPage mode="register" />} path="/register" />
            </Routes>
          </MemoryRouter>
        </SiteSettingsContext.Provider>
      </AuthContext.Provider>,
    )
    const google = screen.getByRole('button', { name: 'Continue with Google' })
    const divider = document.querySelector('.auth-divider')!
    expect(divider).not.toBeNull()
    expect(
      google.compareDocumentPosition(divider) & Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy()
    const password = screen.getByLabelText('Password')
    expect(password).toHaveAttribute('type', 'password')
    fireEvent.click(screen.getByRole('button', { name: 'Show password' }))
    expect(password).toHaveAttribute('type', 'text')
    fireEvent.click(screen.getByRole('button', { name: 'Hide password' }))
    expect(password).toHaveAttribute('type', 'password')
  })

  it('returns the reader to the page they came from after sign-up', async () => {
    const register = vi.fn(async (_details: unknown) => {})
    function Harness() {
      const [user, setUser] = useState<AuthContextValue['user']>(null)
      return (
        <AuthContext.Provider
          value={authValue({
            user,
            register: async (details) => {
              await register(details)
              setUser({
                id: 12,
                email: 'amina@example.test',
                displayName: 'Amina',
                username: 'amina',
                role: 'READER',
                createdAt: '2026-01-01T00:00:00Z',
                isPlatformOwner: false,
                isPublicationManager: false,
                isPrimaryOwner: false,
              })
            },
          })}
        >
          <SiteSettingsContext.Provider value={{ ...defaultSiteSettings, googleEnabled: false }}>
            <MemoryRouter initialEntries={['/register?next=%2Farticles%2Fstory']}>
              <Routes>
                <Route
                  element={<ReaderAuthPage mode="register" />}
                  path="/register"
                />
                <Route element={<p>Story destination</p>} path="/articles/story" />
              </Routes>
            </MemoryRouter>
          </SiteSettingsContext.Provider>
        </AuthContext.Provider>
      )
    }
    render(<Harness />)
    fireEvent.change(screen.getByLabelText('Name'), { target: { value: 'Amina' } })
    fireEvent.change(screen.getByLabelText('Username'), { target: { value: 'amina' } })
    fireEvent.change(screen.getByLabelText('Email address'), { target: { value: 'amina@example.test' } })
    fireEvent.change(screen.getByLabelText('Password'), { target: { value: 'A-long-password-123!' } })
    fireEvent.click(screen.getByRole('checkbox'))
    fireEvent.click(screen.getByRole('button', { name: /Create account/i }))
    expect(await screen.findByText('Story destination')).toBeInTheDocument()
    expect(register).toHaveBeenCalledWith(
      expect.objectContaining({ termsAccepted: true, displayName: 'Amina' }),
    )
  })

  it('requires the agreement checkbox on the Google username step', async () => {
    const chooseUsername = vi.fn(async () => {})
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => ({
        ok: true,
        json: async () => ({ available: true, detail: '' }),
      })),
    )
    render(
      <AuthContext.Provider
        value={authValue({ user: googleUser, chooseUsername })}
      >
        <MemoryRouter initialEntries={['/choose-username']}>
          <Routes>
            <Route element={<ChooseUsernamePage />} path="/choose-username" />
          </Routes>
        </MemoryRouter>
      </AuthContext.Provider>,
    )
    const checkbox = screen.getByRole('checkbox')
    expect(checkbox).not.toBeChecked()
    await screen.findByText('That username is available.')
    const save = screen.getByRole('button', { name: 'Save and continue' })
    expect(save).toBeDisabled()
    fireEvent.click(checkbox)
    expect(save).toBeEnabled()
    fireEvent.click(save)
    await vi.waitFor(() =>
      expect(chooseUsername).toHaveBeenCalledWith('google_reader', true),
    )
    vi.unstubAllGlobals()
  })
})
