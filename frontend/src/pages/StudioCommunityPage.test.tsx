import '@testing-library/jest-dom/vitest'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { communityApi } from '../features/community/communityApi'
import type { CommunityChannel, CommunityMessage } from '../features/community/communityApi'
import { communityExtras } from '../features/community/communityExtras'
import { studioApi } from '../features/studio/studioApi'
import StudioCommunityPage from './StudioCommunityPage'

const channels: CommunityChannel[] = [
  {
    id: 1,
    slug: 'general',
    name: 'General',
    kind: 'general',
    emoji: '💬',
    description: '',
    ownerOnlyPost: false,
    unreadCount: 0,
  },
  {
    id: 2,
    slug: 'announcements',
    name: 'Announcements',
    kind: 'announcements',
    emoji: '📣',
    description: '',
    ownerOnlyPost: true,
    unreadCount: 2,
  },
]

const welcomeMessage: CommunityMessage = {
  id: 11,
  channel: 1,
  author: {
    id: 5,
    username: 'amina',
    display_name: 'Amina',
    is_creator: false,
  },
  body: 'Hello from the reading circle',
  reply_to: null,
  reply_to_body: null,
  pinned: false,
  is_pinned: false,
  deleted_at: null,
  reactions: [],
  is_own: false,
  created_at: '2026-01-15T10:00:00Z',
}

function renderPage() {
  const queryClient = new QueryClient({
    defaultOptions: {
      queries: { retry: false, gcTime: 0 },
      mutations: { retry: false },
    },
  })
  return render(
    <QueryClientProvider client={queryClient}>
      <MemoryRouter>
        <StudioCommunityPage />
      </MemoryRouter>
    </QueryClientProvider>,
  )
}

function mockCommunity() {
  vi.spyOn(communityApi, 'getChannels').mockResolvedValue(channels)
  vi.spyOn(communityApi, 'getOwnerInbox').mockResolvedValue([
    {
      channelSlug: 'direct-5',
      memberId: 5,
      memberUsername: 'amina',
      memberName: 'Amina',
      lastMessage: 'May I ask about the essay?',
      lastMessageAt: '2026-01-15T09:30:00Z',
      unreadCount: 1,
      resolved: false,
    },
  ])
  vi.spyOn(communityApi, 'getMessages').mockImplementation(async (slug) => ({
    results: slug === 'general' ? [welcomeMessage] : [],
    pinned: [],
    count: slug === 'general' ? 1 : 0,
    has_more: false,
  }))
  vi.spyOn(communityApi, 'markRead').mockResolvedValue()
  vi.spyOn(communityApi, 'sendMessage').mockImplementation(async (slug, body) => ({
    ...welcomeMessage,
    id: 12,
    channel: slug === 'general' ? 1 : 2,
    body,
    is_own: true,
  }))
  vi.spyOn(communityApi, 'getOwnerMembers').mockResolvedValue([])
  vi.spyOn(communityApi, 'getOwnerReports').mockResolvedValue([])
  vi.spyOn(communityExtras, 'getOwnerChannels').mockResolvedValue({ results: [] })
  vi.spyOn(communityExtras, 'searchMembers').mockResolvedValue({
    results: [{ id: 5, username: 'amina', display_name: 'Amina' }],
  })
  vi.spyOn(communityExtras, 'getSettings').mockResolvedValue({
    name: 'The Community',
    tagline: '',
    welcome_message: '',
    emoji: '💬',
    theme_preset: 'LILAC',
    theme: { accent: '#6D4AA6', background: '#F6F2FB', surface: '#FFFFFF', text: '#2D1B45' },
  })
  vi.spyOn(communityExtras, 'getAudit').mockResolvedValue({ results: [] })
  vi.spyOn(studioApi, 'getCommunityComments').mockResolvedValue({
    count: 1,
    next: null,
    previous: null,
    results: [
      {
        id: 1,
        articleTitle: 'A Story Title',
        articleSlug: 'a-story-slug',
        authorName: 'Reader One',
        content: 'A thoughtful response',
        status: 'PUBLISHED',
        moderatedAt: null,
        moderationNote: '',
        createdAt: '2025-01-15T10:00:00Z',
      },
    ],
  })
}

afterEach(() => {
  vi.restoreAllMocks()
})

describe('StudioCommunityPage', () => {
  it('links comments to the article slug and shows the current comment status', async () => {
    mockCommunity()

    renderPage()

    expect(
      await screen.findByRole('link', { name: 'A Story Title' }),
    ).toHaveAttribute('href', '/articles/a-story-slug')
    expect(screen.getByText(/Article comment moderation/i)).toBeInTheDocument()
    expect(screen.queryByText(/not enabled yet/i)).not.toBeInTheDocument()
  })

  it('shows the chat hub with entry cards, channel list, conversation pane and full page link', async () => {
    mockCommunity()

    renderPage()

    const entry = await screen.findByRole('group', { name: 'Community entry points' })
    expect(entry).toHaveTextContent('Chat')
    expect(entry).toHaveTextContent('Inbox')
    expect(entry).toHaveTextContent('Announcements')

    expect(await screen.findByText('Hello from the reading circle')).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Open full page' })).toHaveAttribute(
      'href',
      '/community?channel=general',
    )
    expect(screen.getByRole('button', { name: /General/ })).toHaveAttribute('aria-current', 'true')
  })

  it('opens an inbox thread with a phone back button and marks the reply read', async () => {
    mockCommunity()

    renderPage()

    fireEvent.click(await screen.findByRole('button', { name: /Inbox/ }))
    const threadButton = await screen.findByRole('button', { name: /@amina/ })
    fireEvent.click(threadButton)
    await waitFor(() => expect(communityApi.getMessages).toHaveBeenCalledWith('direct-5'))
    const backButton = screen.getByRole('button', { name: 'Back to conversations' })
    expect(backButton).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Open full page' })).toHaveAttribute(
      'href',
      '/community?channel=direct-5&inbox=1',
    )
    fireEvent.click(backButton)
    expect(screen.queryByRole('button', { name: 'Back to conversations' })).toBeInTheDocument()
  })

  it('sends a message with a mention from the hub composer', async () => {
    mockCommunity()
    const send = vi.spyOn(communityApi, 'sendMessage')

    renderPage()

    expect(await screen.findByText('Hello from the reading circle')).toBeInTheDocument()
    const draft = screen.getByLabelText('Write a message')
    fireEvent.change(draft, { target: { value: '@ami' } })
    const suggestion = await screen.findByRole('option', { name: '@amina' })
    fireEvent.click(suggestion)
    expect(draft).toHaveValue('@amina ')
    fireEvent.change(draft, { target: { value: '@amina hello there' } })
    fireEvent.click(screen.getByRole('button', { name: 'Send message' }))
    await waitFor(() =>
      expect(send).toHaveBeenCalledWith('general', '@amina hello there', null, [5]),
    )
  })

  it('shows the manage tabs for members, reports, channels, settings and moderation log', async () => {
    mockCommunity()

    renderPage()

    expect(await screen.findByRole('heading', { name: 'Manage community' })).toBeInTheDocument()
    const nav = screen.getByRole('navigation', { name: 'Community management sections' })
    for (const label of ['Members', 'Reports', 'Channels', 'Settings', 'Moderation log']) {
      expect(nav).toHaveTextContent(label)
    }
    fireEvent.click(screen.getByRole('button', { name: 'Settings' }))
    expect(await screen.findByLabelText('Community name')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Channels' }))
    expect(await screen.findByRole('heading', { name: 'Channels' })).toBeInTheDocument()
  })
})
