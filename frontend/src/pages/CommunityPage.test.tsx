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
  acceptGuidelines: vi.fn(),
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
      acceptGuidelines: (...args: unknown[]) => mocks.acceptGuidelines(...args),
    },
  }
})

const reader: ReaderProfile = {
  id: 8,
  email: 'reader@example.test',
  displayName: 'Reader',
  role: 'READER',
  createdAt: '2026-01-01T00:00:00Z',
  isPlatformOwner: false,
  isPublicationManager: false,
  isPrimaryOwner: false,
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
  guidelinesAccepted: true,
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

beforeEach(() => {
  vi.clearAllMocks()
  mocks.status.mockReturnValue({ data: memberStatus, isPending: false, isError: false, refetch: vi.fn() })
  mocks.channels.mockReturnValue({
    data: [
      { id: 1, slug: 'general', name: 'General', kind: 'general', ownerOnlyPost: false, unreadCount: 0 },
    ],
  })
  mocks.getMessages.mockResolvedValue({ results: [], pinned: [], count: 0, has_more: false })
  mocks.sendMessage.mockImplementation(async (_slug: string, body: string, replyTo?: number) => ({
    id: 99,
    channel: 1,
    author: { id: 8, email: reader.email, display_name: 'Reader', is_creator: false },
    body,
    reply_to: replyTo ?? null,
    reply_to_body: null,
    pinned: false,
    is_pinned: false,
    deleted_at: null,
    reactions: [],
    is_own: true,
    created_at: new Date().toISOString(),
  }))
  mocks.markRead.mockResolvedValue(undefined)
  mocks.acceptGuidelines.mockResolvedValue(undefined)
})

describe('CommunityPage', () => {
  it('asks logged-out visitors to log in', () => {
    renderPage(null)
    expect(screen.getByRole('heading', { name: 'Log in to continue' })).toBeInTheDocument()
    expect(screen.getByRole('link', { name: /Log in/i })).toHaveAttribute(
      'href',
      '/login?next=%2Fcommunity',
    )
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
    expect(screen.getByText(/Renew to rejoin the community/)).toBeInTheDocument()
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
    expect(screen.getByRole('link', { name: /Get a membership pass/i })).toBeInTheDocument()
  })

  it('shows the guidelines card on first visit and accepts them', async () => {
    mocks.status.mockReturnValue({
      data: { ...memberStatus, guidelinesAccepted: false },
      isPending: false,
      isError: false,
      refetch: vi.fn(),
    })
    renderPage(reader)
    expect(screen.getByText('A few simple guidelines')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: /I agree/i }))
    await waitFor(() => expect(mocks.acceptGuidelines).toHaveBeenCalled())
  })

  it('shows an empty state and lets a member send a message', async () => {
    renderPage(reader)
    expect(await screen.findByText('Be the first to say hello.')).toBeInTheDocument()
    fireEvent.change(screen.getByLabelText('Write a message'), {
      target: { value: 'Hello room' },
    })
    fireEvent.click(screen.getByRole('button', { name: 'Send message' }))
    await waitFor(() => expect(mocks.sendMessage).toHaveBeenCalledWith('general', 'Hello room', undefined))
    expect(await screen.findByText('Hello room')).toBeInTheDocument()
  })

  it('renders messages returned by the server', async () => {
    mocks.getMessages.mockResolvedValue({
      results: [
        {
          id: 5,
          channel: 1,
          author: { id: 1, email: 'owner@example.test', display_name: 'Creator', is_creator: true },
          body: 'Welcome everyone',
          reply_to: null,
          reply_to_body: null,
          pinned: false,
          is_pinned: false,
          deleted_at: null,
          reactions: [],
          is_own: false,
          created_at: '2026-12-18T09:00:00Z',
        },
      ],
      pinned: [],
      count: 1,
      has_more: false,
    })
    renderPage(reader)
    expect(await screen.findByText('Welcome everyone')).toBeInTheDocument()
    expect(screen.getByText('Creator', { selector: 'strong' })).toBeInTheDocument()
    expect(screen.getAllByText('Creator').length).toBeGreaterThanOrEqual(1)
  })
})
