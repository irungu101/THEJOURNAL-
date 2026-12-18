import '@testing-library/jest-dom/vitest'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render, screen } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { AuthContext } from '../features/auth/auth-context'
import type { AuthContextValue } from '../features/auth/authTypes'
import { membershipApi } from '../features/memberships/membershipApi'
import ReaderAccountPage from './ReaderAccountPage'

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

const plan = {
  id: 3,
  name: 'Monthly reader',
  slug: 'monthly-reader',
  description: 'Support independent writing.',
  price: '12.50',
  currency: 'USD',
  billingInterval: 'MONTHLY' as const,
  benefits: ['Members-only essays'],
  isActive: true,
  createdAt: '2025-01-01T00:00:00Z',
  updatedAt: '2025-01-01T00:00:00Z',
}

afterEach(() => {
  vi.restoreAllMocks()
})

describe('ReaderAccountPage', () => {
  it('renders memberships, article purchases, and payment history from reader APIs', async () => {
    vi.spyOn(membershipApi, 'getReaderMemberships').mockResolvedValue({
      count: 1,
      next: null,
      previous: null,
      results: [{
        id: 10,
        plan,
        status: 'ACTIVE',
        startDate: '2025-01-01T00:00:00Z',
        periodStart: '2025-01-01T00:00:00Z',
        periodEnd: '2025-02-01T00:00:00Z',
        cancelledAt: null,
        isCurrentlyActive: true,
        isComplimentary: false,
        grantedAt: null,
        createdAt: '2025-01-01T00:00:00Z',
        updatedAt: '2025-01-01T00:00:00Z',
      }],
    })
    vi.spyOn(membershipApi, 'getReaderPurchases').mockResolvedValue({
      count: 1,
      next: null,
      previous: null,
      results: [{
        id: 12,
        articleId: 31,
        articleSlug: 'paid-essay',
        articleTitle: 'A paid essay',
        amount: '5.00',
        currency: 'USD',
        status: 'SUCCESSFUL',
        transactionReference: 'MEM-article-purchase',
        purchasedAt: '2025-01-10T00:00:00Z',
        expiresAt: null,
        isComplimentary: false,
        grantedAt: null,
        createdAt: '2025-01-10T00:00:00Z',
        updatedAt: '2025-01-10T00:00:00Z',
      }],
    })
    vi.spyOn(membershipApi, 'getReaderTransactions').mockResolvedValue({
      count: 1,
      next: null,
      previous: null,
      results: [{
        id: 14,
        amount: '12.50',
        currency: 'USD',
        transactionType: 'MEMBERSHIP_PURCHASE',
        status: 'SUCCESSFUL',
        internalReference: 'MEM-membership-payment',
        relatedMembershipId: 10,
        relatedMembershipPlan: plan,
        relatedPurchaseId: null,
        relatedArticleId: null,
        confirmedAt: '2025-01-01T00:00:00Z',
        refundedAt: null,
        createdAt: '2025-01-01T00:00:00Z',
        updatedAt: '2025-01-01T00:00:00Z',
      }],
    })
    vi.spyOn(membershipApi, 'getReaderEntitlements').mockResolvedValue({
      count: 1,
      next: null,
      previous: null,
      results: [{
        id: 15,
        kind: 'MEMBERSHIP',
        status: 'ACTIVE',
        sourceMembership: 10,
        sourcePurchase: null,
        startsAt: '2025-01-01T00:00:00Z',
        endsAt: '2025-02-01T00:00:00Z',
        isActiveAt: true,
      }],
    })

    const queryClient = new QueryClient({
      defaultOptions: {
        queries: { retry: false, gcTime: 0 },
        mutations: { retry: false },
      },
    })
    const authValue: AuthContextValue = {
      user: reader,
      isLoading: false,
      authError: null,
      login: vi.fn(),
      register: vi.fn(),
      logout: vi.fn(),
      retrySession: vi.fn(),
    }

    render(
      <QueryClientProvider client={queryClient}>
        <AuthContext.Provider value={authValue}>
          <MemoryRouter>
            <ReaderAccountPage />
          </MemoryRouter>
        </AuthContext.Provider>
      </QueryClientProvider>,
    )

    expect(await screen.findByText('Monthly reader')).toBeInTheDocument()
    expect(screen.getByText('A paid essay')).toBeInTheDocument()
    expect(screen.getByText('MEM-article-purchase')).toBeInTheDocument()
    expect(screen.getByText('MEM-membership-payment')).toBeInTheDocument()
    expect(screen.getByText(/1 active reading access record/)).toBeInTheDocument()
  })
})
