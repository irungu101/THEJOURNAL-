import '@testing-library/jest-dom/vitest'
import { cleanup, render, screen } from '@testing-library/react'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { AuthContext } from '../features/auth/auth-context'
import type { AuthContextValue } from '../features/auth/authTypes'
import { defaultSiteSettings } from '../features/site/siteSettingsApi'
import { SiteSettingsContext } from '../features/site/SiteSettingsContext'
import AccountActionPage from './AccountActionPage'
import ChooseUsernamePage from './ChooseUsernamePage'
import ForgotPasswordPage from './ForgotPasswordPage'
import ReaderAuthPage from './ReaderAuthPage'

const RETURN_SENTENCE = /return to the page that brought you here/i

function authValue(overrides: Partial<AuthContextValue> = {}): AuthContextValue {
  return {
    user: null,
    isLoading: false,
    authError: null,
    login: vi.fn(),
    register: vi.fn(),
    chooseUsername: vi.fn(),
    logout: vi.fn(),
    retrySession: vi.fn(),
    ...overrides,
  }
}

function withSettings(children: React.ReactNode) {
  return (
    <SiteSettingsContext.Provider
      value={{ ...defaultSiteSettings, googleEnabled: false }}
    >
      {children}
    </SiteSettingsContext.Provider>
  )
}

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

describe('Auth screens keep copy short', () => {
  it('never shows the return-to-previous-page sentence, even with a next parameter', () => {
    render(
      <AuthContext.Provider value={authValue()}>
        {withSettings(
          <MemoryRouter initialEntries={['/login?next=%2Farticles']}>
            <ReaderAuthPage mode="login" />
          </MemoryRouter>,
        )}
      </AuthContext.Provider>,
    )
    expect(screen.queryByText(RETURN_SENTENCE)).not.toBeInTheDocument()
  })

  it('keeps the same absence on register, forgot, reset and choose-username', () => {
    const pages = [
      <AuthContext.Provider value={authValue()}>
        {withSettings(
          <MemoryRouter initialEntries={['/register?next=%2Farticles']}>
            <ReaderAuthPage mode="register" />
          </MemoryRouter>,
        )}
      </AuthContext.Provider>,
      <MemoryRouter initialEntries={['/forgot-password?next=%2Farticles']}>
        <ForgotPasswordPage />
      </MemoryRouter>,
      <MemoryRouter initialEntries={['/reset-password#token=test']}>
        <AccountActionPage action="reset" />
      </MemoryRouter>,
      <AuthContext.Provider
        value={authValue({
          user: {
            id: 1,
            email: 'reader@example.test',
            displayName: 'Reader',
            username: 'reader_name',
            role: 'READER',
            createdAt: '2026-01-01T00:00:00Z',
            isPlatformOwner: false,
            isPublicationManager: false,
            isPrimaryOwner: false,
          },
        })}
      >
        <MemoryRouter initialEntries={['/choose-username']}>
          <ChooseUsernamePage />
        </MemoryRouter>
      </AuthContext.Provider>,
    ]
    for (const page of pages) {
      const { unmount } = render(page)
      expect(screen.queryByText(RETURN_SENTENCE)).not.toBeInTheDocument()
      expect(document.querySelector('.auth-return-note')).toBeNull()
      unmount()
    }
  })

  it('removes the sentence from every auth screen source, including 2FA', () => {
    const files = [
      'ReaderAuthPage.tsx',
      'ForgotPasswordPage.tsx',
      'AccountActionPage.tsx',
      'ChooseUsernamePage.tsx',
      '../features/auth/TwoFactorGate.tsx',
    ]
    for (const file of files) {
      const source = readFileSync(resolve(__dirname, file), 'utf8')
      expect(source, file).not.toMatch(RETURN_SENTENCE)
    }
  })
})
