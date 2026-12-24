import '@testing-library/jest-dom/vitest'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { fireEvent, render, screen, within } from '@testing-library/react'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { AuthContext } from '../features/auth/auth-context'
import type { AuthContextValue } from '../features/auth/authTypes'
import { communityApi } from '../features/community/communityApi'
import { eventApi } from '../features/events/eventApi'
import { membershipApi } from '../features/memberships/membershipApi'
import { productApi } from '../features/products/productApi'
import ReaderAccountPage from '../pages/ReaderAccountPage'
import StudioLayout from './StudioLayout'

const reader: AuthContextValue['user'] = {
  id: 8,
  email: 'reader@example.test',
  displayName: 'Reader',
  username: 'reader',
  role: 'READER',
  createdAt: '2025-01-01T00:00:00Z',
  isPlatformOwner: false,
  isPublicationManager: false,
  isPrimaryOwner: false,
}

const owner: AuthContextValue['user'] = {
  ...reader,
  id: 1,
  email: 'owner@example.test',
  displayName: 'Owner',
  isPublicationManager: true,
  isPrimaryOwner: true,
}

function authValue(user: AuthContextValue['user']): AuthContextValue {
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

const emptyPage = { count: 0, next: null, previous: null, results: [] }

afterEach(() => {
  vi.restoreAllMocks()
})

describe('mobile navigation', () => {
  it('renders a 5-tab reader account bottom bar with a More sheet', async () => {
    vi.spyOn(membershipApi, 'getReaderMemberships').mockResolvedValue(emptyPage)
    vi.spyOn(membershipApi, 'getReaderPurchases').mockResolvedValue(emptyPage)
    vi.spyOn(membershipApi, 'getReaderTransactions').mockResolvedValue(emptyPage)
    vi.spyOn(membershipApi, 'getReaderEntitlements').mockResolvedValue(emptyPage)
    vi.spyOn(productApi, 'getReaderProductOrders').mockResolvedValue(emptyPage)
    vi.spyOn(eventApi, 'getReaderTicketOrders').mockResolvedValue(emptyPage)

    const queryClient = new QueryClient({
      defaultOptions: { queries: { retry: false, gcTime: 0 } },
    })

    render(
      <QueryClientProvider client={queryClient}>
        <AuthContext.Provider value={authValue(reader)}>
          <MemoryRouter initialEntries={['/account']}>
            <ReaderAccountPage />
          </MemoryRouter>
        </AuthContext.Provider>
      </QueryClientProvider>,
    )

    const bottomBar = screen.getByRole('navigation', { name: 'Account tabs' })
    expect(bottomBar).toHaveClass('account-bottom-bar')
    expect(within(bottomBar).getAllByRole('button')).toHaveLength(5)
    expect(within(bottomBar).getByRole('button', { name: 'Home' })).toHaveAttribute('aria-current', 'page')
    expect(within(bottomBar).getByRole('button', { name: 'Rewards' })).toBeInTheDocument()

    fireEvent.click(within(bottomBar).getByRole('button', { name: 'More' }))
    const sheet = screen.getByRole('dialog', { name: 'More account tabs' })
    expect(sheet).toBeInTheDocument()
    expect(within(sheet).getByRole('button', { name: 'My payments' })).toBeInTheDocument()
    expect(within(sheet).getByRole('button', { name: 'Account settings' })).toBeInTheDocument()

    fireEvent.click(within(bottomBar).getByRole('button', { name: 'Library' }))
    expect(within(bottomBar).getByRole('button', { name: 'Library' })).toHaveAttribute('aria-current', 'page')
  })

  it('shows a combined unread badge on the Studio Community link', async () => {
    vi.spyOn(communityApi, 'getOwnerInbox').mockResolvedValue([
      {
        channelSlug: 'direct-5',
        memberId: 5,
        memberUsername: 'amina',
        memberName: 'Amina',
        lastMessage: 'Hello',
        lastMessageAt: '2026-01-15T09:30:00Z',
        unreadCount: 2,
        resolved: false,
      },
    ])
    vi.spyOn(communityApi, 'getChannels').mockResolvedValue([
      {
        id: 1,
        slug: 'general',
        name: 'General',
        kind: 'general',
        emoji: '',
        description: '',
        ownerOnlyPost: false,
        unreadCount: 3,
      },
    ])

    render(
      <AuthContext.Provider value={authValue(owner)}>
        <MemoryRouter initialEntries={['/studio/articles']}>
          <Routes>
            <Route element={<StudioLayout />} path="/studio">
              <Route element={<div>section</div>} path="articles" />
            </Route>
          </Routes>
        </MemoryRouter>
      </AuthContext.Provider>,
    )

    expect(await screen.findByLabelText('5 unread community messages')).toHaveTextContent('5')
  })

  it('marks the active tab in the Studio strip', () => {
    render(
      <AuthContext.Provider value={authValue(owner)}>
        <MemoryRouter initialEntries={['/studio/articles']}>
          <Routes>
            <Route element={<StudioLayout />} path="/studio">
              <Route element={<div>section</div>} path="articles" />
            </Route>
          </Routes>
        </MemoryRouter>
      </AuthContext.Provider>,
    )

    const strip = screen.getByRole('navigation', { name: 'Studio tabs' })
    const active = strip.querySelector('.studio-tab.is-active')
    expect(active).not.toBeNull()
    expect(active).toHaveTextContent('Articles')
    expect(active).toHaveAttribute('aria-current', 'page')
  })
})
