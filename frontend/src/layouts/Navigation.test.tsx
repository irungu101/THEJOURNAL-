import '@testing-library/jest-dom/vitest'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { fireEvent, render, screen, within } from '@testing-library/react'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { AuthContext } from '../features/auth/auth-context'
import type { AuthContextValue } from '../features/auth/authTypes'
import { membershipApi } from '../features/memberships/membershipApi'
import { eventApi } from '../features/events/eventApi'
import { productApi } from '../features/products/productApi'
import ReaderAccountPage from '../pages/ReaderAccountPage'
import StudioLayout from './StudioLayout'

const reader: AuthContextValue['user'] = {
  id: 8,
  email: 'reader@example.test',
  displayName: 'Reader',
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
  it('renders the reader account bottom tab bar with a More sheet', async () => {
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
    expect(within(bottomBar).getByRole('button', { name: 'Orders' })).toBeInTheDocument()
    expect(within(bottomBar).getByRole('button', { name: 'Tickets' })).toBeInTheDocument()
    expect(within(bottomBar).getByRole('button', { name: 'Rewards' })).toBeInTheDocument()

    fireEvent.click(within(bottomBar).getByRole('button', { name: 'More' }))
    const sheet = screen.getByRole('dialog', { name: 'More account tabs' })
    expect(sheet).toBeInTheDocument()
    expect(within(sheet).getByRole('button', { name: 'My pass' })).toBeInTheDocument()

    fireEvent.click(within(bottomBar).getByRole('button', { name: 'Orders' }))
    expect(within(bottomBar).getByRole('button', { name: 'Orders' })).toHaveAttribute('aria-current', 'page')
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
