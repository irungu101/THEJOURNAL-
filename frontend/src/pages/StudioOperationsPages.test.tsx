import '@testing-library/jest-dom/vitest'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { AuthContext } from '../features/auth/auth-context'
import type { AuthContextValue } from '../features/auth/authTypes'
import { studioApi } from '../features/studio/studioApi'
import StudioDashboardPage from './StudioDashboardPage'
import StudioReadersPage, { StudioReaderDetailRoute } from './StudioReadersPage'

function renderStudioPage(
  element: React.ReactNode,
  initialEntry: string,
  path = '*',
) {
  const queryClient = new QueryClient({
    defaultOptions: {
      queries: { retry: false, gcTime: 0 },
      mutations: { retry: false },
    },
  })

  return render(
    <QueryClientProvider client={queryClient}>
      <MemoryRouter initialEntries={[initialEntry]}>
        <Routes>
          <Route element={element} path={path} />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  )
}

afterEach(() => {
  vi.restoreAllMocks()
})

describe('Studio operational pages', () => {
  it('shows dashboard metrics and only the separate confirmed revenue totals returned by the API', async () => {
    vi.spyOn(studioApi, 'getDashboard').mockResolvedValue({
      generatedAt: '2025-01-15T12:00:00Z',
      financialPeriod: {
        start: '2025-01-01T00:00:00Z',
        end: '2025-01-15T12:00:00Z',
        timezone: 'UTC',
        label: 'Current calendar month to date',
      },
      summary: {
        registeredReaders: 12,
        activeMemberships: 4,
        publishedArticles: 7,
        draftArticles: 2,
        promotions: 3,
        eligiblePromotions: 1,
      },
      revenue: {
        memberships: [{ currency: 'USD', amount: '45.00', successfulTransactions: 3 }],
        articlePurchases: [{ currency: 'EUR', amount: '10.00', successfulTransactions: 1 }],
      },
      recentReaders: [],
      recentTransactions: [],
      recentCommunityActivity: [],
    })

    renderStudioPage(<StudioDashboardPage />, '/studio')

    expect(await screen.findByText('12')).toBeInTheDocument()
    expect(screen.getByText('Active memberships')).toBeInTheDocument()
    expect(screen.getByText(/45\.00/)).toBeInTheDocument()
    expect(screen.getByText(/10\.00/)).toBeInTheDocument()
    expect(screen.getByText(/shown separately by currency/i)).toBeInTheDocument()
  })

  it('supports account search, filters and paginated account results', async () => {
    const ownerAuth: AuthContextValue = {
      user: {
        id: 1,
        email: 'owner@example.test',
        displayName: 'Owner',
        role: 'ADMIN',
        createdAt: '2025-01-01T00:00:00Z',
        isPlatformOwner: true,
        isPublicationManager: true,
        isPrimaryOwner: true,
      },
      isLoading: false,
      authError: null,
      login: async () => {},
      register: async () => {},
      logout: async () => {},
      retrySession: async () => {},
    }
    const getAccounts = vi.spyOn(studioApi, 'getAccounts').mockResolvedValue({
      count: 26,
      next: '?page=2',
      previous: null,
      results: [
        {
          id: 8,
          username: 'readerone',
          displayName: 'Reader One',
          email: 'reader@example.test',
          role: 'READER',
          isStaffAccount: false,
          isSelf: false,
          isActive: true,
          isBanned: false,
          bannedAt: null,
          bannedReason: '',
          accountType: 'Reader',
          passExpiresAt: null,
          articlesBought: 0,
          createdAt: '2025-01-01T00:00:00Z',
          lastLogin: null,
        },
      ],
    })

    render(
      <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0 } } })}>
        <AuthContext.Provider value={ownerAuth}>
          <MemoryRouter initialEntries={['/studio/readers']}>
            <Routes>
              <Route element={<StudioReadersPage />} path="/studio/readers" />
            </Routes>
          </MemoryRouter>
        </AuthContext.Provider>
      </QueryClientProvider>,
    )

    expect(await screen.findByText('@readerone')).toBeInTheDocument()
    expect(screen.getByText('Reader One')).toBeInTheDocument()

    fireEvent.change(screen.getByRole('searchbox', { name: 'Search accounts' }), {
      target: { value: 'sample reader' },
    })
    fireEvent.click(screen.getByRole('button', { name: 'Search' }))
    await waitFor(() => {
      expect(getAccounts).toHaveBeenLastCalledWith({
        search: 'sample reader',
        filter: 'all',
        sort: 'newest',
        page: 1,
        pageSize: 25,
      })
    })

    fireEvent.change(screen.getByLabelText('Filter accounts'), {
      target: { value: 'not_members' },
    })
    await waitFor(() => {
      expect(getAccounts).toHaveBeenLastCalledWith({
        search: 'sample reader',
        filter: 'not_members',
        sort: 'newest',
        page: 1,
        pageSize: 25,
      })
    })
  })

  it('shows a reader history view without provider references or sensitive transaction metadata', async () => {
    vi.spyOn(studioApi, 'getReader').mockResolvedValue({
      id: 8,
      email: 'reader@example.test',
      displayName: 'Reader One',
      createdAt: '2025-01-01T00:00:00Z',
      isActive: true,
      ownerNote: '',
      accountType: 'Reader',
      passExpiresAt: null,
      articlesBought: 0,
    })
    vi.spyOn(studioApi, 'getReaderMemberships').mockResolvedValue({
      count: 0,
      next: null,
      previous: null,
      results: [],
    })
    vi.spyOn(studioApi, 'getReaderPurchases').mockResolvedValue({
      count: 0,
      next: null,
      previous: null,
      results: [],
    })
    vi.spyOn(studioApi, 'getReaderTransactions').mockResolvedValue({
      count: 1,
      next: null,
      previous: null,
      results: [{
        id: 21,
        amount: '9.00',
        currency: 'USD',
        transactionType: 'MEMBERSHIP_PURCHASE',
        status: 'SUCCESSFUL',
        internalReference: 'internal-reference',
        relatedMembershipPlan: 'Reader plan',
        confirmedAt: '2025-01-02T00:00:00Z',
        refundedAt: null,
        createdAt: '2025-01-02T00:00:00Z',
      }],
    })
    vi.spyOn(studioApi, 'getReaderEntitlements').mockResolvedValue({
      count: 0,
      next: null,
      previous: null,
      results: [],
    })

    renderStudioPage(
      <StudioReaderDetailRoute />,
      '/studio/readers/8',
      '/studio/readers/:readerId',
    )

    expect(await screen.findByRole('heading', { name: 'Reader One' }))
      .toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Transactions' }))
    expect(await screen.findByText(
      (_, element) => element?.textContent === 'Reference: internal-reference',
    )).toBeInTheDocument()
    expect(screen.queryByText(/provider payload|external-reference/i)).not.toBeInTheDocument()
  })
})
