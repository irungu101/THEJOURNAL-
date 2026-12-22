import '@testing-library/jest-dom/vitest'
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { AuthContext } from '../features/auth/auth-context'
import type { AuthContextValue } from '../features/auth/authTypes'
import { ApiError } from '../features/auth/apiClient'
import { defaultSiteSettings } from '../features/site/siteSettingsApi'
import { SiteSettingsContext } from '../features/site/SiteSettingsContext'
import AccountActionPage from './AccountActionPage'
import ChooseUsernamePage from './ChooseUsernamePage'
import ForgotPasswordPage from './ForgotPasswordPage'
import ReaderAuthPage from './ReaderAuthPage'

const user = {
  id: 7,
  email: 'reader@example.test',
  displayName: 'Reader',
  username: 'suggested_name',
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
    chooseUsername: vi.fn(),
    logout: vi.fn(),
    retrySession: vi.fn(),
    ...overrides,
  }
}

function jsonResponse(body: unknown): Response {
  return { ok: true, status: 200, json: async () => body } as Response
}

function renderChooseUsername(value: AuthContextValue) {
  return render(
    <AuthContext.Provider value={value}>
      <MemoryRouter initialEntries={['/choose-username']}>
        <Routes>
          <Route path="/choose-username" element={<ChooseUsernamePage />} />
          <Route path="/account" element={<p>Account destination</p>} />
        </Routes>
      </MemoryRouter>
    </AuthContext.Provider>,
  )
}

afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

describe('ChooseUsernamePage input', () => {
  it('lets the user delete every character and does not re-apply the suggestion', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => jsonResponse({ available: true, detail: '' })))
    const chooseUsername = vi.fn(async (_username: string) => {})
    renderChooseUsername(authValue({ user, chooseUsername }))
    const input = screen.getByLabelText('Username') as HTMLInputElement
    expect(input.value).toBe('suggested_name')

    fireEvent.change(input, { target: { value: '' } })
    expect(input.value).toBe('')
    await act(async () => {
      await Promise.resolve()
    })
    expect(input.value).toBe('')

    fireEvent.change(input, { target: { value: 'ab' } })
    expect(input.value).toBe('ab')
    expect(screen.getByText('Use at least 3 characters.')).toBeInTheDocument()
    const save = screen.getByRole('button', { name: 'Save and continue' })
    expect(save).toBeDisabled()
  })

  it('checks availability only for valid names and enables Save when available', async () => {
    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      expect(String(input)).toContain('username=new_name')
      return jsonResponse({ available: true, detail: '' })
    })
    vi.stubGlobal('fetch', fetchMock)
    const navigateChoose = vi.fn(async (_username: string) => {})
    renderChooseUsername(authValue({ user, chooseUsername: navigateChoose }))
    const input = screen.getByLabelText('Username')

    fireEvent.change(input, { target: { value: '1ab' } })
    expect(screen.getByText('Start with a letter.')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Save and continue' })).toBeDisabled()
    expect(fetchMock).not.toHaveBeenCalled()

    fireEvent.change(input, { target: { value: '@new_name' } })
    expect(input).toHaveValue('@new_name')
    await waitFor(() =>
      expect(screen.getByText('That username is available.')).toBeInTheDocument(),
    )
    const save = screen.getByRole('button', { name: 'Save and continue' })
    expect(save).toBeEnabled()
    fireEvent.click(save)
    await waitFor(() => expect(navigateChoose).toHaveBeenCalledWith('new_name'))
    expect(await screen.findByText('Account destination')).toBeInTheDocument()
  })

  it('keeps Save disabled when the name is taken', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () =>
        jsonResponse({ available: false, detail: 'That username is already taken.' }),
      ),
    )
    renderChooseUsername(authValue({ user }))
    fireEvent.change(screen.getByLabelText('Username'), { target: { value: 'taken_name' } })
    expect(
      await screen.findByText('That username is already taken.'),
    ).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Save and continue' })).toBeDisabled()
  })
})

describe('ReaderAuthPage loading state', () => {
  it('resets the button when login fails and shows the friendly error', async () => {
    const login = vi.fn(async () => {
      throw new ApiError('That email and password do not match.', 401)
    })
    render(
      <AuthContext.Provider value={authValue({ login })}>
        <SiteSettingsContext.Provider value={{ ...defaultSiteSettings, googleEnabled: false }}>
          <MemoryRouter initialEntries={['/login']}>
            <ReaderAuthPage mode="login" />
          </MemoryRouter>
        </SiteSettingsContext.Provider>
      </AuthContext.Provider>,
    )
    fireEvent.change(screen.getByLabelText('Email address'), {
      target: { value: 'reader@example.test' },
    })
    fireEvent.change(screen.getByLabelText('Password'), {
      target: { value: 'Password-123!' },
    })
    fireEvent.click(screen.getByRole('button', { name: /Log in/ }))
    expect(await screen.findByText('That email and password do not match.')).toBeInTheDocument()
    const button = await screen.findByRole('button', { name: /^Log in$/ })
    expect(button).toBeEnabled()
  })

  it('shows a calm message after 20 seconds and stops waiting', () => {
    vi.useFakeTimers()
    const login = vi.fn(() => new Promise<void>(() => {}))
    render(
      <AuthContext.Provider value={authValue({ login })}>
        <SiteSettingsContext.Provider value={{ ...defaultSiteSettings, googleEnabled: false }}>
          <MemoryRouter initialEntries={['/login']}>
            <ReaderAuthPage mode="login" />
          </MemoryRouter>
        </SiteSettingsContext.Provider>
      </AuthContext.Provider>,
    )
    fireEvent.change(screen.getByLabelText('Email address'), {
      target: { value: 'reader@example.test' },
    })
    fireEvent.change(screen.getByLabelText('Password'), {
      target: { value: 'Password-123!' },
    })
    fireEvent.click(screen.getByRole('button', { name: /Log in/ }))
    expect(screen.getByRole('button', { name: /Please wait/ })).toBeDisabled()
    act(() => {
      vi.advanceTimersByTime(20_000)
    })
    expect(
      screen.getByText(
        'This is taking longer than usual. The server may be waking up. Please try again.',
      ),
    ).toBeInTheDocument()
    expect(screen.getByRole('button', { name: /^Log in$/ })).toBeEnabled()
  })
})

describe('AuthLayout shared centered card', () => {
  it('wraps login, sign-up, forgot, reset and choose-username in the centered card', () => {
    const pages = [
      <AuthContext.Provider value={authValue()}>
        <SiteSettingsContext.Provider value={{ ...defaultSiteSettings, googleEnabled: false }}>
          <MemoryRouter initialEntries={['/login']}>
            <ReaderAuthPage mode="login" />
          </MemoryRouter>
        </SiteSettingsContext.Provider>
      </AuthContext.Provider>,
      <AuthContext.Provider value={authValue()}>
        <SiteSettingsContext.Provider value={{ ...defaultSiteSettings, googleEnabled: true }}>
          <MemoryRouter initialEntries={['/register']}>
            <ReaderAuthPage mode="register" />
          </MemoryRouter>
        </SiteSettingsContext.Provider>
      </AuthContext.Provider>,
      <MemoryRouter initialEntries={['/forgot-password']}>
        <ForgotPasswordPage />
      </MemoryRouter>,
      <MemoryRouter initialEntries={['/reset-password#token=test']}>
        <AccountActionPage action="reset" />
      </MemoryRouter>,
      <AuthContext.Provider value={authValue({ user })}>
        <MemoryRouter initialEntries={['/choose-username']}>
          <ChooseUsernamePage />
        </MemoryRouter>
      </AuthContext.Provider>,
    ]
    for (const page of pages) {
      const { container, unmount } = render(page)
      const card = container.querySelector('.auth-screen .auth-card')
      expect(card).not.toBeNull()
      expect(card?.querySelector('h1')).not.toBeNull()
      unmount()
    }
  })

  it('shows the Google divider only when Google is configured', () => {
    const renderPage = (googleEnabled: boolean) =>
      render(
        <AuthContext.Provider value={authValue()}>
          <SiteSettingsContext.Provider value={{ ...defaultSiteSettings, googleEnabled }}>
            <MemoryRouter initialEntries={['/login']}>
              <ReaderAuthPage mode="login" />
            </MemoryRouter>
          </SiteSettingsContext.Provider>
        </AuthContext.Provider>,
      )
    const configured = renderPage(true)
    expect(configured.container.querySelector('.auth-divider')).not.toBeNull()
    expect(screen.getByRole('button', { name: 'Continue with Google' })).toBeInTheDocument()
    configured.unmount()
    const plain = renderPage(false)
    expect(plain.container.querySelector('.auth-divider')).toBeNull()
    expect(screen.queryByRole('button', { name: 'Continue with Google' })).toBeNull()
  })
})
