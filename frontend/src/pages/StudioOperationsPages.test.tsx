import '@testing-library/jest-dom/vitest'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { afterEach, describe, expect, it, vi } from 'vitest'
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

  it('supports reader search, account filters and paginated reader results', async () => {
    const getReaders = vi.spyOn(studioApi, 'getReaders')
      .mockResolvedValueOnce({
        count: 21,
        next: '?page=2',
        previous: null,
        results: [{
          id: 8,
          email: 'reader@example.test',
          displayName: 'Reader One',
          createdAt: '2025-01-01T00:00:00Z',
          isActive: true,
          ownerNote: '',
          accountType: 'Reader',
          passExpiresAt: null,
          articlesBought: 0,
        }],
      })
      .mockResolvedValue({
        count: 0,
        next: null,
        previous: null,
        results: [],
      })

    renderStudioPage(<StudioReadersPage />, '/studio/readers')

    expect(await screen.findByText('Reader One')).toBeInTheDocument()
    expect(screen.getByRole('link', { name: /view reader one/i }))
      .toHaveAttribute('href', '/studio/readers/8')

    fireEvent.change(screen.getByRole('searchbox', { name: 'Search readers' }), {
      target: { value: 'sample reader' },
    })
    fireEvent.click(screen.getByRole('button', { name: 'Search readers' }))
    await waitFor(() => {
      expect(getReaders).toHaveBeenLastCalledWith({
        search: 'sample reader',
        status: '',
        page: 1,
        pageSize: 20,
      })
    })

    fireEvent.change(screen.getByLabelText('Account status'), {
      target: { value: 'inactive' },
    })
    await waitFor(() => {
      expect(getReaders).toHaveBeenLastCalledWith({
        search: 'sample reader',
        status: 'inactive',
        page: 1,
        pageSize: 20,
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
