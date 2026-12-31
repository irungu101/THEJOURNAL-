import '@testing-library/jest-dom/vitest'
import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, describe, expect, it, vi } from 'vitest'
import SiteHeader from '../../components/common/SiteHeader'
import { membershipApi } from '../memberships/membershipApi'
import { notificationsApi } from '../notifications/notificationsApi'
import { ApiError, getJson } from './apiClient'
import { authApi } from './authApi'
import { AuthProvider } from './AuthContext'
import type { ReaderProfile } from './authTypes'
import { useAuth } from './useAuth'

const userPayload = {
  id: 8,
  email: 'reader@example.test',
  display_name: 'Reader',
  role: 'READER',
  created_at: '2025-01-01T00:00:00Z',
  is_platform_owner: false,
  is_publication_manager: false,
  is_primary_owner: false,
}

const readerProfile: ReaderProfile = {
  id: 8,
  email: 'reader@example.test',
  displayName: 'Reader',
  role: 'READER',
  createdAt: '2025-01-01T00:00:00Z',
  isPlatformOwner: false,
  isPublicationManager: false,
  isPrimaryOwner: false,
}

const secondReaderProfile: ReaderProfile = {
  ...readerProfile,
  id: 9,
  email: 'another-reader@example.test',
  displayName: 'Another reader',
}

interface MockResponse {
  status: number
  body: unknown
}

function mockFetchSequence(
  responses: Array<MockResponse | Error>,
): ReturnType<typeof vi.fn> {
  let index = 0
  const fetchMock = vi.fn(async () => {
    const next = responses[Math.min(index, responses.length - 1)]
    index += 1
    if (next instanceof Error) throw next
    return {
      ok: next.status >= 200 && next.status < 300,
      status: next.status,
      json: async () => next.body,
    } as Response
  })
  vi.stubGlobal('fetch', fetchMock)
  return fetchMock
}

function AuthProbe() {
  const {
    authError,
    isLoading,
    login,
    logout,
    register,
    retrySession,
    user,
  } = useAuth()
  return (
    <div>
      <span data-testid="status">{isLoading ? 'loading' : 'ready'}</span>
      <span data-testid="user">{user ? user.email : 'anonymous'}</span>
      <span data-testid="error">{authError ?? 'none'}</span>
      <button
        onClick={() => {
          void login({
            email: 'reader@example.test',
            password: 'test-password',
            rememberMe: false,
          }).catch(() => undefined)
        }}
        type="button"
      >
        Complete login
      </button>
      <button
        onClick={() => {
          void register({
            displayName: 'Reader',
            username: 'reader_one',
            email: 'reader@example.test',
            password: 'test-password',
            passwordConfirmation: 'test-password',
            termsAccepted: true,
          }).catch(() => undefined)
        }}
        type="button"
      >
        Complete registration
      </button>
      <button
        onClick={() => {
          void logout().catch(() => undefined)
        }}
        type="button"
      >
        Complete logout
      </button>
      <button onClick={() => void retrySession()} type="button">
        Retry session
      </button>
      <button
        onClick={() => {
          void getJson('/reader/protected/').catch(() => undefined)
        }}
        type="button"
      >
        Protected request
      </button>
    </div>
  )
}

function deferred<T>() {
  let resolve!: (value: T) => void
  const promise = new Promise<T>((resolvePromise) => {
    resolve = resolvePromise
  })
  return { promise, resolve }
}

function renderProvider() {
  return render(
    <AuthProvider>
      <AuthProbe />
    </AuthProvider>,
  )
}

function renderAuthJourney() {
  return render(
    <MemoryRouter>
      <AuthProvider>
        <SiteHeader />
        <AuthProbe />
      </AuthProvider>
    </MemoryRouter>,
  )
}

async function waitForResolved(): Promise<void> {
  await waitFor(() =>
    expect(screen.getByTestId('status')).toHaveTextContent('ready'),
  )
}

afterEach(() => {
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

describe('authApi.getCurrentUser', () => {
  it('retries once after a network failure and returns the reader', async () => {
    const fetchMock = mockFetchSequence([
      new TypeError('Failed to fetch'),
      { status: 200, body: { user: userPayload } },
    ])

    await expect(authApi.getCurrentUser()).resolves.toMatchObject({
      email: 'reader@example.test',
    })
    expect(fetchMock).toHaveBeenCalledTimes(2)
  })

  it('retries once after a server error and returns the reader', async () => {
    const fetchMock = mockFetchSequence([
      { status: 503, body: { detail: 'Service unavailable.' } },
      { status: 200, body: { user: userPayload } },
    ])

    await expect(authApi.getCurrentUser()).resolves.toMatchObject({
      email: 'reader@example.test',
    })
    expect(fetchMock).toHaveBeenCalledTimes(2)
  })

  it('gives up after one retry and reports the server error', async () => {
    const fetchMock = mockFetchSequence([
      { status: 500, body: { detail: 'Server error.' } },
      { status: 500, body: { detail: 'Server error.' } },
    ])

    await expect(authApi.getCurrentUser()).rejects.toBeInstanceOf(ApiError)
    expect(fetchMock).toHaveBeenCalledTimes(2)
  })

  it('treats a 401 as anonymous without retrying', async () => {
    const fetchMock = mockFetchSequence([
      { status: 401, body: { detail: 'Authentication credentials were not provided.' } },
    ])

    await expect(authApi.getCurrentUser()).resolves.toBeNull()
    expect(fetchMock).toHaveBeenCalledTimes(1)
  })
})

describe('authApi.getCurrentUser concurrency', () => {
  it('shares one in-flight session check between concurrent callers', async () => {
    const fetchMock = mockFetchSequence([
      { status: 200, body: { user: userPayload } },
    ])

    const [first, second] = await Promise.all([
      authApi.getCurrentUser(),
      authApi.getCurrentUser(),
    ])

    expect(first?.email).toBe('reader@example.test')
    expect(second?.email).toBe('reader@example.test')
    expect(fetchMock).toHaveBeenCalledTimes(1)
  })
})

describe('AuthProvider initial session check', () => {
  it('keeps an authenticated reader signed in after a transient failure', async () => {
    mockFetchSequence([
      new TypeError('Failed to fetch'),
      { status: 200, body: { user: userPayload } },
    ])

    renderProvider()
    await waitForResolved()

    expect(screen.getByTestId('user')).toHaveTextContent('reader@example.test')
    expect(screen.getByTestId('error')).toHaveTextContent('none')
  })

  it('lands on the anonymous state for a genuine 401 without an error', async () => {
    mockFetchSequence([
      { status: 401, body: { detail: 'Authentication credentials were not provided.' } },
    ])

    renderProvider()
    await waitForResolved()

    expect(screen.getByTestId('user')).toHaveTextContent('anonymous')
    expect(screen.getByTestId('error')).toHaveTextContent('none')
  })

  it('reports an error when both the check and its retry fail', async () => {
    mockFetchSequence([
      { status: 500, body: { detail: 'Server error.' } },
      { status: 500, body: { detail: 'Server error.' } },
    ])

    renderProvider()
    await waitForResolved()

    expect(screen.getByTestId('user')).toHaveTextContent('anonymous')
    expect(screen.getByTestId('error')).not.toHaveTextContent('none')
  })
})

describe('AuthProvider authentication lifecycle', () => {
  it('updates the visible navigation on login, logout, and a subsequent login', async () => {
    vi.spyOn(authApi, 'getCurrentUser').mockResolvedValue(null)
    vi.spyOn(authApi, 'login')
      .mockResolvedValueOnce(readerProfile)
      .mockResolvedValueOnce(secondReaderProfile)
    vi.spyOn(authApi, 'logout').mockResolvedValue()

    renderAuthJourney()
    await waitForResolved()
    expect(screen.getByRole('link', { name: /sign in/i })).toBeInTheDocument()

    fireEvent.click(screen.getByRole('button', { name: 'Complete login' }))
    fireEvent.click(
      await screen.findByRole('button', { name: 'Account' }),
    )
    expect(
      await screen.findByRole('link', { name: /account settings/i }),
    ).toBeInTheDocument()
    expect(screen.getByRole('button', { name: /log out/i })).toBeInTheDocument()

    fireEvent.click(screen.getByRole('button', { name: /log out/i }))
    expect(await screen.findByRole('link', { name: /sign in/i })).toBeInTheDocument()

    fireEvent.click(screen.getByRole('button', { name: 'Complete login' }))
    await waitFor(() =>
      expect(screen.getByTestId('user')).toHaveTextContent(
        'another-reader@example.test',
      ),
    )
    fireEvent.click(screen.getByRole('button', { name: 'Account' }))
    expect(
      screen.getByRole('link', { name: /account settings/i }),
    ).toBeInTheDocument()
  })

  it('updates the global user state after successful reader registration', async () => {
    vi.spyOn(authApi, 'getCurrentUser').mockResolvedValue(null)
    vi.spyOn(authApi, 'register').mockResolvedValue(readerProfile)

    renderProvider()
    await waitForResolved()
    fireEvent.click(screen.getByRole('button', { name: 'Complete registration' }))

    await waitFor(() =>
      expect(screen.getByTestId('user')).toHaveTextContent(
        'reader@example.test',
      ),
    )
  })

  it('does not create authenticated state when login fails', async () => {
    vi.spyOn(authApi, 'getCurrentUser').mockResolvedValue(null)
    vi.spyOn(authApi, 'login').mockRejectedValue(
      new ApiError('Email or password is incorrect.', 400),
    )

    renderProvider()
    await waitForResolved()
    fireEvent.click(screen.getByRole('button', { name: 'Complete login' }))
    await waitFor(() =>
      expect(screen.getByTestId('user')).toHaveTextContent('anonymous'),
    )

    expect(screen.getByTestId('error')).toHaveTextContent('none')
  })

  it('ignores a delayed anonymous session response after login succeeds', async () => {
    const pendingSession = deferred<ReaderProfile | null>()
    vi.spyOn(authApi, 'getCurrentUser').mockReturnValue(pendingSession.promise)
    vi.spyOn(authApi, 'login').mockResolvedValue(readerProfile)

    renderProvider()
    fireEvent.click(screen.getByRole('button', { name: 'Complete login' }))

    await waitFor(() =>
      expect(screen.getByTestId('user')).toHaveTextContent(
        'reader@example.test',
      ),
    )
    pendingSession.resolve(null)
    await waitForResolved()

    expect(screen.getByTestId('user')).toHaveTextContent('reader@example.test')
  })

  it('ignores a delayed authenticated session response after logout succeeds', async () => {
    const pendingSession = deferred<ReaderProfile | null>()
    vi.spyOn(authApi, 'getCurrentUser')
      .mockResolvedValueOnce(readerProfile)
      .mockReturnValueOnce(pendingSession.promise)
    vi.spyOn(authApi, 'logout').mockResolvedValue()

    renderProvider()
    await waitFor(() =>
      expect(screen.getByTestId('user')).toHaveTextContent(
        'reader@example.test',
      ),
    )
    fireEvent.click(screen.getByRole('button', { name: 'Retry session' }))
    fireEvent.click(screen.getByRole('button', { name: 'Complete logout' }))

    await waitFor(() =>
      expect(screen.getByTestId('user')).toHaveTextContent('anonymous'),
    )
    pendingSession.resolve(readerProfile)
    await waitForResolved()

    expect(screen.getByTestId('user')).toHaveTextContent('anonymous')
  })

  it('does not let a delayed logout response overwrite a newer login', async () => {
    const pendingLogout = deferred<void>()
    vi.spyOn(authApi, 'getCurrentUser').mockResolvedValue(readerProfile)
    vi.spyOn(authApi, 'logout').mockReturnValue(pendingLogout.promise)
    const login = vi.spyOn(authApi, 'login').mockResolvedValue(secondReaderProfile)

    renderProvider()
    await waitFor(() =>
      expect(screen.getByTestId('user')).toHaveTextContent(
        'reader@example.test',
      ),
    )
    fireEvent.click(screen.getByRole('button', { name: 'Complete logout' }))
    fireEvent.click(screen.getByRole('button', { name: 'Complete login' }))
    expect(login).not.toHaveBeenCalled()

    pendingLogout.resolve()
    await waitForResolved()

    await waitFor(() =>
      expect(screen.getByTestId('user')).toHaveTextContent(
        'another-reader@example.test',
      ),
    )
    expect(screen.getByTestId('user')).toHaveTextContent(
      'another-reader@example.test',
    )
  })

  it('retains the current reader when session verification has a transient error', async () => {
    vi.spyOn(authApi, 'getCurrentUser')
      .mockResolvedValueOnce(readerProfile)
      .mockRejectedValueOnce(new ApiError('Service unavailable.', 503))

    renderProvider()
    await waitFor(() =>
      expect(screen.getByTestId('user')).toHaveTextContent(
        'reader@example.test',
      ),
    )
    fireEvent.click(screen.getByRole('button', { name: 'Retry session' }))
    await waitForResolved()

    expect(screen.getByTestId('user')).toHaveTextContent('reader@example.test')
    expect(screen.getByTestId('error')).toHaveTextContent('Service unavailable.')
  })

  it('keeps the reader signed in when the logout request fails', async () => {
    vi.spyOn(authApi, 'getCurrentUser').mockResolvedValue(readerProfile)
    vi.spyOn(authApi, 'logout').mockRejectedValue(
      new ApiError('Service unavailable.', 503),
    )

    renderProvider()
    await waitFor(() =>
      expect(screen.getByTestId('user')).toHaveTextContent(
        'reader@example.test',
      ),
    )
    fireEvent.click(screen.getByRole('button', { name: 'Complete logout' }))

    await waitFor(() =>
      expect(screen.getByTestId('user')).toHaveTextContent(
        'reader@example.test',
      ),
    )
  })

  it('clears an expired session when a protected request returns 401', async () => {
    vi.spyOn(authApi, 'getCurrentUser').mockResolvedValue(readerProfile)
    vi.spyOn(notificationsApi, 'count').mockResolvedValue(0)
    vi.spyOn(membershipApi, 'getReaderMemberships').mockResolvedValue({
      results: [],
      count: 0,
      next: null,
      previous: null,
    })
    mockFetchSequence([
      { status: 401, body: { detail: 'Authentication credentials were not provided.' } },
    ])

    renderAuthJourney()
    await waitFor(() =>
      expect(screen.getByTestId('user')).toHaveTextContent(
        'reader@example.test',
      ),
    )
    await waitFor(() =>
      expect(screen.getByRole('button', { name: 'Account' })).toBeInTheDocument(),
    )

    fireEvent.click(screen.getByRole('button', { name: 'Protected request' }))

    await waitFor(() =>
      expect(screen.getByTestId('user')).toHaveTextContent('anonymous'),
    )
    expect(screen.getByRole('link', { name: /sign in/i })).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Account' })).toBeNull()
  })

  it('revalidates the session when the page is restored from the back-forward cache', async () => {
    const getCurrentUser = vi.spyOn(authApi, 'getCurrentUser')
      .mockResolvedValueOnce(readerProfile)
      .mockResolvedValueOnce(null)

    renderAuthJourney()
    await waitFor(() =>
      expect(screen.getByTestId('user')).toHaveTextContent(
        'reader@example.test',
      ),
    )

    const pageShow = new Event('pageshow')
    Object.defineProperty(pageShow, 'persisted', { value: true })
    window.dispatchEvent(pageShow)

    await waitFor(() =>
      expect(screen.getByTestId('user')).toHaveTextContent('anonymous'),
    )
    expect(getCurrentUser).toHaveBeenCalledTimes(2)
    expect(screen.getByRole('link', { name: /sign in/i })).toBeInTheDocument()
  })
})
