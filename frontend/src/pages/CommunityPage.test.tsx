import '@testing-library/jest-dom/vitest'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { AuthContext } from '../features/auth/auth-context'
import type { AuthContextValue, ReaderProfile } from '../features/auth/authTypes'
import type { CommunityStatus } from '../features/community/communityApi'
import CommunityPage from './CommunityPage'

const mocks = vi.hoisted(() => ({
  status: vi.fn(),
  channels: vi.fn(),
  getMessages: vi.fn(),
  sendMessage: vi.fn(),
  markRead: vi.fn(),
  moderate: vi.fn(),
}))

vi.mock('../features/community/communityQueries', async () => {
  const actual = await vi.importActual<typeof import('../features/community/communityQueries')>(
    '../features/community/communityQueries',
  )
  return {
    ...actual,
    useCommunityStatus: () => mocks.status(),
    useCommunityChannels: () => mocks.channels(),
  }
})

vi.mock('../features/community/communityApi', async () => {
  const actual = await vi.importActual<typeof import('../features/community/communityApi')>(
    '../features/community/communityApi',
  )
  return {
    ...actual,
    communityApi: {
      ...actual.communityApi,
      getMessages: (...args: unknown[]) => mocks.getMessages(...args),
      sendMessage: (...args: unknown[]) => mocks.sendMessage(...args),
      markRead: (...args: unknown[]) => mocks.markRead(...args),
      moderate: (...args: unknown[]) => mocks.moderate(...args),
    },
  }
})

vi.mock('../features/community/communityExtras', async () => {
  const actual = await vi.importActual<typeof import('../features/community/communityExtras')>(
    '../features/community/communityExtras',
  )
  return {
    ...actual,
    communityExtras: {
      ...actual.communityExtras,
      getSettings: vi.fn().mockResolvedValue({
        name: 'The Community',
        tagline: 'A quiet corner for readers',
        welcome_message: '',
        emoji: '💬',
        theme_preset: 'LILAC',
        theme: { accent: '#6D4AA6', background: '#F6F2FB', surface: '#FFFFFF', text: '#2D1B45' },
      }),
      searchMembers: vi.fn().mockResolvedValue({ results: [] }),
    },
  }
})

const reader: ReaderProfile = {
  id: 8,
  email: 'reader@example.test',
  displayName: 'Reader',
  username: 'reader',
  role: 'READER',
  createdAt: '2026-01-01T00:00:00Z',
  isPlatformOwner: false,
  isPublicationManager: false,
  isPrimaryOwner: false,
}

const owner: ReaderProfile = {
  ...reader,
  id: 1,
  username: 'owner',
  isPublicationManager: true,
  isPrimaryOwner: true,
}

function authValue(user: ReaderProfile | null): AuthContextValue {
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

const memberStatus: CommunityStatus = {
  isMember: true,
  isManager: false,
  lockReason: '',
  passExpiresAt: '2027-01-01T00:00:00Z',
  passIsComplimentary: false,
  muted: false,
  mutedUntil: null,
  removed: false,
}

function renderPage(user: ReaderProfile | null) {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false, gcTime: 0 } },
  })
  return render(
    <QueryClientProvider client={queryClient}>
      <AuthContext.Provider value={authValue(user)}>
        <MemoryRouter initialEntries={['/community']}>
          <CommunityPage />
        </MemoryRouter>
      </AuthContext.Provider>
    </QueryClientProvider>,
  )
}

function message(overrides: Record<string, unknown> = {}) {
  return {
    id: 5,
    channel: 1,
    author: {
      id: 1,
      username: 'owner',
      display_name: 'owner',
      is_creator: true,
      is_moderator: false,
    },
    body: 'Welcome everyone',
    reply_to: null,
    reply_to_body: null,
    pinned: false,
    is_pinned: false,
    deleted_at: null,
    reactions: [],
    is_own: false,
    created_at: new Date().toISOString(),
    ...overrides,
  }
}

const storage = new Map<string, string>()
beforeEach(() => {
  vi.clearAllMocks()
  storage.clear()
  Object.defineProperty(window, 'localStorage', {
    configurable: true,
    value: {
      getItem: (key: string) => storage.get(key) ?? null,
      setItem: (key: string, value: string) => storage.set(key, String(value)),
      removeItem: (key: string) => storage.delete(key),
      clear: () => storage.clear(),
    },
  })
  mocks.status.mockReturnValue({ data: memberStatus, isPending: false, isError: false, refetch: vi.fn() })
  mocks.channels.mockReturnValue({
    data: [
      { id: 1, slug: 'general', name: 'General', kind: 'general', ownerOnlyPost: false, unreadCount: 0 },
    ],
  })
  mocks.getMessages.mockResolvedValue({ results: [], pinned: [], count: 0, has_more: false })
  mocks.sendMessage.mockImplementation(async (_slug: string, body: string, replyTo?: number) =>
    message({
      id: 99,
      author: { id: 8, username: 'reader', display_name: 'reader', is_creator: false },
      body,
      reply_to: replyTo ?? null,
      is_own: true,
    }),
  )
  mocks.markRead.mockResolvedValue(undefined)
  mocks.moderate.mockResolvedValue(undefined)
})

describe('CommunityPage', () => {
  it('asks logged-out visitors to log in', () => {
    renderPage(null)
    expect(screen.getByRole('heading', { name: 'Log in to continue' })).toBeInTheDocument()
    expect(screen.getByRole('link', { name: /Log in/i })).toHaveAttribute('href', '/login?next=%2Fcommunity')
  })

  it('shows the expired pass message with a renew button', () => {
    mocks.status.mockReturnValue({
      data: { ...memberStatus, isMember: false, lockReason: 'expired', passExpiresAt: '2026-12-01T00:00:00Z' },
      isPending: false,
      isError: false,
      refetch: vi.fn(),
    })
    renderPage(reader)
    expect(screen.getByText('Your pass has ended.')).toBeInTheDocument()
    expect(screen.getByRole('link', { name: /Renew your pass/i })).toHaveAttribute('href', '/membership')
  })

  it('shows a membership lock for readers without a pass', () => {
    mocks.status.mockReturnValue({
      data: { ...memberStatus, isMember: false, lockReason: 'no_pass', passExpiresAt: null },
      isPending: false,
      isError: false,
      refetch: vi.fn(),
    })
    renderPage(reader)
    expect(screen.getByText('The community is for members.')).toBeInTheDocument()
    expect(screen.getByRole('link', { name: /Join with a pass/i })).toBeInTheDocument()
  })

  it('shows the removed screen without a join link', () => {
    mocks.status.mockReturnValue({
      data: { ...memberStatus, isMember: false, lockReason: 'removed', removed: true },
      isPending: false,
      isError: false,
      refetch: vi.fn(),
    })
    renderPage(reader)
    expect(screen.getByText('Your community access is paused.')).toBeInTheDocument()
    expect(screen.queryByRole('link', { name: /Join with a pass/i })).not.toBeInTheDocument()
  })

  it('shows muted state and locks the composer', async () => {
    mocks.status.mockReturnValue({
      data: { ...memberStatus, muted: true, mutedUntil: '2026-12-22T10:00:00Z', lockReason: 'muted' },
      isPending: false,
      isError: false,
      refetch: vi.fn(),
    })
    renderPage(reader)
    expect((await screen.findAllByText(/You are muted/i)).length).toBeGreaterThanOrEqual(1)
    expect(screen.getByText(/cannot post right now/i)).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Send message' })).not.toBeInTheDocument()
  })

  it('shows an empty state and lets a member send a message', async () => {
    renderPage(reader)
    expect(await screen.findByText('Be the first to say hello.')).toBeInTheDocument()
    fireEvent.change(screen.getByLabelText('Write a message'), { target: { value: 'Hello room' } })
    fireEvent.click(screen.getByRole('button', { name: 'Send message' }))
    await waitFor(() => expect(mocks.sendMessage).toHaveBeenCalledWith('general', 'Hello room', undefined))
    expect(await screen.findByText('Hello room')).toBeInTheDocument()
  })

  it('renders messages with @username, role label and date separator', async () => {
    mocks.getMessages.mockResolvedValue({
      results: [message()],
      pinned: [],
      count: 1,
      has_more: false,
    })
    renderPage(reader)
    expect(await screen.findByText('Welcome everyone')).toBeInTheDocument()
    expect(screen.getAllByText('@owner').length).toBeGreaterThanOrEqual(1)
    expect(screen.getByText('Creator')).toBeInTheDocument()
    expect(screen.getByText('Today')).toBeInTheDocument()
  })

  it('shows moderation actions in the message menu only to managers', async () => {
    mocks.getMessages.mockResolvedValue({ results: [message()], pinned: [], count: 1, has_more: false })
    const view = renderPage(reader)
    fireEvent.click(await screen.findByRole('button', { name: 'Message menu' }))
    expect(screen.getByRole('menuitem', { name: /Report/i })).toBeInTheDocument()
    expect(screen.queryByRole('menuitem', { name: /Highlight/i })).not.toBeInTheDocument()
    view.unmount()

    mocks.status.mockReturnValue({
      data: { ...memberStatus, isManager: true },
      isPending: false,
      isError: false,
      refetch: vi.fn(),
    })
    renderPage(owner)
    fireEvent.click(await screen.findByRole('button', { name: 'Message menu' }))
    expect(screen.getByRole('menuitem', { name: /Highlight/i })).toBeInTheDocument()
    expect(screen.getByRole('menuitem', { name: /Remove message/i })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Community menu' })).toBeInTheDocument()
  })

  it('applies the saved community background image and minimal message style', async () => {
    const extras = await import('../features/community/communityExtras')
    vi.mocked(extras.communityExtras.getSettings).mockResolvedValueOnce({
      name: 'The Community',
      tagline: 'A quiet corner for readers',
      welcome_message: '',
      emoji: '💬',
      theme_preset: 'LILAC',
      theme: { accent: '#6D4AA6', background: '#F6F2FB', surface: '#FFFFFF', text: '#2D1B45' },
      appearance: {
        background_color: '#102030',
        background_image_url: 'https://cdn.example.test/room.jpg',
        overlay_opacity: 70,
        background_position: 'TOP',
        message_style: 'MINIMAL',
      },
    })
    renderPage(reader)
    const log = await screen.findByRole('log', { name: 'Messages' })
    expect(log).toHaveClass('is-minimal')
    expect(log.style.backgroundImage).toContain('cdn.example.test/room.jpg')
    expect(log.style.backgroundPosition).toBe('center top')
  })

  it('shows the owner welcome message once and hides it after dismiss', async () => {
    const extras = await import('../features/community/communityExtras')
    vi.mocked(extras.communityExtras.getSettings).mockResolvedValueOnce({
      name: 'The Community',
      tagline: 'A quiet corner for readers',
      welcome_message: 'Welcome to our room.',
      emoji: '💬',
      theme_preset: 'LILAC',
      theme: { accent: '#6D4AA6', background: '#F6F2FB', surface: '#FFFFFF', text: '#2D1B45' },
    })
    renderPage(reader)
    expect(await screen.findByText('Welcome to our room.')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Dismiss welcome message' }))
    expect(screen.queryByText('Welcome to our room.')).not.toBeInTheDocument()
    expect(window.localStorage.getItem('journal-community-welcome-seen')).toBe('Welcome to our room.')
  })
})
