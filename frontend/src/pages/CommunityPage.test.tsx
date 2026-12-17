import '@testing-library/jest-dom/vitest'
import { fireEvent, render, screen } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { AuthContext } from '../features/auth/auth-context'
import type { AuthContextValue, ReaderProfile } from '../features/auth/authTypes'
import CommunityPage from './CommunityPage'

const mocks = vi.hoisted(() => ({
  useCommunityDiscussions: vi.fn(),
  refetch: vi.fn(),
}))

vi.mock('../features/articles/articleQueries', () => ({
  useCommunityDiscussions: mocks.useCommunityDiscussions,
}))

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

function queryState(overrides: Record<string, unknown> = {}) {
  return {
    data: undefined,
    isPending: false,
    isError: false,
    isFetching: false,
    refetch: mocks.refetch,
    ...overrides,
  }
}

function discussion(overrides: Record<string, unknown> = {}) {
  return {
    id: 31,
    author_name: 'Mina Reader',
    content: 'A thoughtful response to the story.',
    created_at: '2026-12-10T10:30:00Z',
    reply_count: 2,
    article: {
      slug: 'a-published-story',
      title: 'A Published Story',
      category: { name: 'Culture & Society', slug: 'culture-society' },
    },
    ...overrides,
  }
}

function renderPage(user: ReaderProfile | null = null) {
  return render(
    <AuthContext.Provider value={authValue(user)}>
      <MemoryRouter initialEntries={['/community']}>
        <CommunityPage />
      </MemoryRouter>
    </AuthContext.Provider>,
  )
}

describe('CommunityPage', () => {
  beforeEach(() => {
    mocks.useCommunityDiscussions.mockReset()
    mocks.refetch.mockReset()
  })

  it('shows a loading state', () => {
    mocks.useCommunityDiscussions.mockReturnValue(
      queryState({ isPending: true, isFetching: true }),
    )

    renderPage()

    expect(screen.getByRole('status')).toHaveTextContent(
      'Loading recent discussions',
    )
  })

  it('renders real discussion data with article links and reply activity', () => {
    mocks.useCommunityDiscussions.mockReturnValue(
      queryState({
        data: {
          count: 1,
          next: null,
          previous: null,
          results: [discussion()],
        },
      }),
    )

    renderPage()

    expect(screen.getByText('Mina Reader')).toBeInTheDocument()
    expect(
      screen.getByText('A thoughtful response to the story.'),
    ).toBeInTheDocument()
    expect(screen.getByText('Culture & Society')).toBeInTheDocument()
    expect(screen.getByText('1 discussion')).toBeInTheDocument()
    expect(screen.getByText('2 replies')).toBeInTheDocument()
    expect(
      screen.getByRole('link', { name: /On “A Published Story”/ }),
    ).toHaveAttribute('href', '/articles/a-published-story#conversation')
    expect(
      screen.queryByText(/sample stories|sample selection|fictional/i),
    ).not.toBeInTheDocument()
    expect(screen.queryByText(/poll|Q&amp;A|Questions and answers/i)).toBeNull()
  })

  it('prompts anonymous visitors to log in or register', () => {
    mocks.useCommunityDiscussions.mockReturnValue(
      queryState({
        data: { count: 0, next: null, previous: null, results: [] },
      }),
    )

    renderPage(null)

    expect(screen.getByRole('link', { name: 'Log in' })).toHaveAttribute(
      'href',
      '/login?next=%2Fcommunity%23discussions',
    )
    expect(
      screen.getByRole('link', { name: 'create a reader account' }),
    ).toHaveAttribute(
      'href',
      '/register?next=%2Fcommunity%23discussions',
    )
    expect(screen.getByText('No discussions yet.')).toBeInTheDocument()
  })

  it('does not show login prompt to an authenticated reader', () => {
    mocks.useCommunityDiscussions.mockReturnValue(
      queryState({
        data: {
          count: 1,
          next: null,
          previous: null,
          results: [discussion({ reply_count: 0, author_name: 'sam' })],
        },
      }),
    )

    renderPage(reader)

    expect(screen.queryByText(/Want to take part/)).not.toBeInTheDocument()
    expect(screen.getByText('S')).toBeInTheDocument()
    expect(screen.getByText('No replies yet')).toBeInTheDocument()
  })

  it('shows an error state and retries', () => {
    mocks.useCommunityDiscussions.mockReturnValue(
      queryState({ isError: true, error: new Error('failed') }),
    )

    renderPage()

    expect(screen.getByRole('alert')).toHaveTextContent(
      'The discussion feed could not be loaded',
    )
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }))
    expect(mocks.refetch).toHaveBeenCalledOnce()
  })

  it('shows pagination controls when more than one page exists', () => {
    mocks.useCommunityDiscussions.mockReturnValue(
      queryState({
        data: {
          count: 25,
          next: 'http://example.test/?page=2',
          previous: null,
          results: [discussion()],
        },
      }),
    )

    renderPage()

    expect(screen.getByText('Page 1 of 3')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: /Previous/ })).toBeDisabled()
    fireEvent.click(screen.getByRole('button', { name: /Next/ }))
    expect(mocks.useCommunityDiscussions).toHaveBeenLastCalledWith(2, 12)
  })
})
