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
  getOwnerInbox: vi.fn(),
  getMessages: vi.fn(),
  sendMessage: vi.fn(),
  markRead: vi.fn(),
  markInboxUnread: vi.fn(),
  resolveInboxThread: vi.fn(),
}))

vi.mock('../features/community/communityQueries', async () => {
  const actual = await vi.importActual<typeof import('../features/community/communityQueries')>(
    '../features/community/communityQueries',
  )
  return {
    ...actual,
    useCommunityStatus: () => mocks.status(),
    useCommunityChannels: () => ({
      data: [
        { id: 1, slug: 'general', name: 'General', kind: 'general', ownerOnlyPost: false, unreadCount: 0 },
        { id: 2, slug: 'announcements', name: 'Announcements', kind: 'announcements', ownerOnlyPost: true, unreadCount: 0 },
        { id: 3, slug: 'direct-9', name: 'Direct', kind: 'direct', ownerOnlyPost: false, unreadCount: 0 },
      ],
    }),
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
      getOwnerInbox: (...args: unknown[]) => mocks.getOwnerInbox(...args),
      getMessages: (...args: unknown[]) => mocks.getMessages(...args),
      sendMessage: (...args: unknown[]) => mocks.sendMessage(...args),
      markRead: (...args: unknown[]) => mocks.markRead(...args),
      markInboxUnread: (...args: unknown[]) => mocks.markInboxUnread(...args),
      resolveInboxThread: (...args: unknown[]) => mocks.resolveInboxThread(...args),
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
        tagline: '',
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
  id: 9,
  email: 'reader@example.test',
  displayName: 'Amina Njeri',
  username: 'amina',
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

function authValue(user: ReaderProfile): AuthContextValue {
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

function renderPage(user: ReaderProfile) {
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
  mocks.status.mockReturnValue({
    data: memberStatus,
    isPending: false,
    isError: false,
    refetch: vi.fn(),
  })
  mocks.getOwnerInbox.mockResolvedValue([
    {
      channelSlug: 'direct-9',
      memberId: 9,
      memberUsername: 'amina',
      memberName: 'Amina Njeri',
      lastMessage: 'Hello creator',
      lastMessageAt: new Date().toISOString(),
      unreadCount: 2,
      resolved: false,
    },
  ])
  mocks.getMessages.mockResolvedValue({ results: [], pinned: [], count: 0, has_more: false })
  mocks.sendMessage.mockResolvedValue({
    id: 12,
    channel: 3,
    author: { id: 1, username: 'owner', display_name: 'Owner', is_creator: true },
    body: 'Reply from owner',
    reply_to: null,
    reply_to_body: null,
    pinned: false,
    is_pinned: false,
    deleted_at: null,
    reactions: [],
    is_own: true,
    created_at: new Date().toISOString(),
  })
  mocks.markRead.mockResolvedValue(undefined)
  mocks.markInboxUnread.mockResolvedValue(2)
  mocks.resolveInboxThread.mockResolvedValue(true)
})

describe('Community inbox (Part 6)', () => {
  it('shows Inbox and Manage to the owner, lists threads and opens a conversation', async () => {
    mocks.status.mockReturnValue({
      data: { ...memberStatus, isManager: true },
      isPending: false,
      isError: false,
      refetch: vi.fn(),
    })
    renderPage(owner)
    expect(await screen.findByRole('button', { name: /Inbox/i })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Community menu' })).toHaveTextContent('Manage')
    expect(screen.getByRole('button', { name: /Inbox/i })).toHaveTextContent('2')
    fireEvent.click(screen.getByRole('button', { name: /Inbox/i }))
    expect(await screen.findByText('Hello creator')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: /@amina/i }))
    expect(await screen.findByRole('button', { name: 'Mark unread' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Mark resolved' })).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Mark resolved' }))
    await waitFor(() => expect(mocks.resolveInboxThread).toHaveBeenCalledWith('direct-9'))
    fireEvent.click(screen.getByRole('button', { name: 'Mention in General' }))
    await waitFor(() =>
      expect(screen.getByLabelText('Write a message')).toHaveValue('@amina '),
    )
  })

  it('lets an owner reply inside the inbox thread', async () => {
    mocks.status.mockReturnValue({
      data: { ...memberStatus, isManager: true },
      isPending: false,
      isError: false,
      refetch: vi.fn(),
    })
    renderPage(owner)
    fireEvent.click(await screen.findByRole('button', { name: /Inbox/i }))
    fireEvent.click(await screen.findByRole('button', { name: /@amina/i }))
    fireEvent.change(await screen.findByPlaceholderText('Write a reply…'), {
      target: { value: 'Reply from owner' },
    })
    fireEvent.click(screen.getByRole('button', { name: 'Send reply' }))
    await waitFor(() => expect(mocks.sendMessage).toHaveBeenCalledWith('direct-9', 'Reply from owner'))
  })

  it('shows a clear Message the creator button to members', async () => {
    renderPage(reader)
    expect(await screen.findByRole('button', { name: /Message the creator/i })).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /Inbox/i })).not.toBeInTheDocument()
  })

  it('opens the inbox as a full-screen dialog, shows a back button in a thread and closes on Escape', async () => {
    mocks.status.mockReturnValue({
      data: { ...memberStatus, isManager: true },
      isPending: false,
      isError: false,
      refetch: vi.fn(),
    })
    renderPage(owner)
    fireEvent.click(await screen.findByRole('button', { name: /Inbox/i }))
    expect(await screen.findByRole('dialog', { name: 'Inbox' })).toBeInTheDocument()
    fireEvent.click(await screen.findByRole('button', { name: /@amina/i }))
    expect(await screen.findByRole('button', { name: 'Back to conversations' })).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Back to conversations' }))
    expect(await screen.findByLabelText('Search conversations')).toBeInTheDocument()
    fireEvent.keyDown(window, { key: 'Escape' })
    await waitFor(() =>
      expect(screen.queryByRole('dialog', { name: 'Inbox' })).not.toBeInTheDocument(),
    )
  })
})
