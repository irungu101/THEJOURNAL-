import '@testing-library/jest-dom/vitest'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { AuthContext } from '../features/auth/auth-context'
import type { AuthContextValue } from '../features/auth/authTypes'
import { membershipApi } from '../features/memberships/membershipApi'
import type { MembershipPlan } from '../features/memberships/membershipTypes'
import * as checkoutNavigation from '../features/memberships/paystackCheckout'
import MembershipPage from './MembershipPage'

const plan: MembershipPlan = {
  id: 7,
  name: 'Monthly reader',
  slug: 'monthly-reader',
  description: 'Support independent writing.',
  price: '12.50',
  currency: 'USD',
  billingInterval: 'MONTHLY',
  benefits: ['Members-only essays'],
  isActive: true,
  createdAt: '2025-01-01T00:00:00Z',
  updatedAt: '2025-01-01T00:00:00Z',
}

const reader = {
  id: 4,
  email: 'reader@example.test',
  displayName: 'Reader',
  role: 'READER' as const,
  createdAt: '2025-01-01T00:00:00Z',
  isPlatformOwner: false,
  isPublicationManager: false,
  isPrimaryOwner: false,
}

function makeAuthValue(
  user: AuthContextValue['user'],
  isLoading = false,
): AuthContextValue {
  return {
    user,
    isLoading,
    authError: null,
    login: vi.fn(),
    register: vi.fn(),
    logout: vi.fn(),
    retrySession: vi.fn(),
  }
}

function renderMembershipPage(
  user: AuthContextValue['user'] = null,
  initialEntry = '/membership',
) {
  const queryClient = new QueryClient({
    defaultOptions: {
      queries: { retry: false, gcTime: 0 },
      mutations: { retry: false },
    },
  })
  return render(
    <QueryClientProvider client={queryClient}>
      <AuthContext.Provider value={makeAuthValue(user)}>
        <MemoryRouter initialEntries={[initialEntry]}>
          <MembershipPage />
        </MemoryRouter>
      </AuthContext.Provider>
    </QueryClientProvider>,
  )
}

afterEach(() => {
  vi.restoreAllMocks()
})

describe('MembershipPage', () => {
  it('renders the active public plan and its real benefits', async () => {
    vi.spyOn(membershipApi, 'getPublicPlans').mockResolvedValue([plan])
    renderMembershipPage()

    expect(await screen.findByRole('heading', { name: 'Monthly reader' }))
      .toBeInTheDocument()
    expect(screen.getAllByText('Members-only essays').length).toBeGreaterThan(0)
    expect(screen.getByText(/12\.50/)).toBeInTheDocument()
    expect(screen.getByText(/automatic recurring renewals are not enabled/i))
      .toBeInTheDocument()
  })

  it('preserves the selected plan when a reader signs in to purchase', async () => {
    vi.spyOn(membershipApi, 'getPublicPlans').mockResolvedValue([plan])
    renderMembershipPage(null, '/membership?plan=monthly-reader')

    const signInLink = await screen.findByRole('link', {
      name: /log in to join/i,
    })
    expect(signInLink).toHaveAttribute(
      'href',
      '/login?next=%2Fmembership%3Fplan%3Dmonthly-reader%23plan-monthly-reader',
    )
  })

  it('initializes payment with the selected plan and only redirects to Paystack', async () => {
    vi.spyOn(membershipApi, 'getPublicPlans').mockResolvedValue([plan])
    const initialize = vi
      .spyOn(membershipApi, 'initializeMembershipPayment')
      .mockResolvedValue({
        authorizationUrl: 'https://checkout.paystack.com/session',
        reference: 'MEM-test-reference',
        accessCode: 'not-used-by-the-browser',
      })
    const redirect = vi
      .spyOn(checkoutNavigation, 'redirectToPaystack')
      .mockImplementation(() => undefined)
    renderMembershipPage(reader)

    expect(screen.queryByRole('checkbox')).toBeNull()
    fireEvent.click(
      await screen.findByRole('button', { name: /continue to payment/i }),
    )

    await waitFor(() => {
      expect(initialize).toHaveBeenCalledWith(plan.id)
      expect(redirect).toHaveBeenCalledWith(
        'https://checkout.paystack.com/session',
      )
    })
  })

  it('refuses to redirect to a non-Paystack authorization URL', async () => {
    vi.spyOn(membershipApi, 'getPublicPlans').mockResolvedValue([plan])
    vi.spyOn(membershipApi, 'initializeMembershipPayment').mockResolvedValue({
      authorizationUrl: 'https://checkout.example.test/session',
      reference: 'MEM-test-reference',
      accessCode: null,
    })
    const redirect = vi
      .spyOn(checkoutNavigation, 'redirectToPaystack')
      .mockImplementation(() => undefined)
    renderMembershipPage(reader)

    expect(screen.queryByRole('checkbox')).toBeNull()
    fireEvent.click(
      await screen.findByRole('button', { name: /continue to payment/i }),
    )

    expect(await screen.findByRole('alert')).toHaveTextContent(
      /could not be opened safely/i,
    )
    expect(redirect).not.toHaveBeenCalled()
  })

  it('shows an honest empty state when no active plans are published', async () => {
    vi.spyOn(membershipApi, 'getPublicPlans').mockResolvedValue([])
    renderMembershipPage()

    expect(
      await screen.findByText(/there are no active membership plans/i),
    ).toBeInTheDocument()
  })
})

describe('MembershipPage states', () => {
  it('shows the active pass status for current members', async () => {
    vi.spyOn(membershipApi, 'getPublicPlans').mockResolvedValue([plan])
    vi.spyOn(membershipApi, 'getReaderMemberships').mockResolvedValue({
      count: 1,
      next: null,
      previous: null,
      results: [
        {
          id: 1,
          plan,
          status: 'ACTIVE',
          startDate: '2026-12-01T00:00:00Z',
          periodStart: '2026-12-01T00:00:00Z',
          periodEnd: new Date(Date.now() + 10 * 86_400_000).toISOString(),
          cancelledAt: null,
          isCurrentlyActive: true,
          isComplimentary: false,
          grantedAt: null,
          createdAt: '2026-12-01T00:00:00Z',
          updatedAt: '2026-12-01T00:00:00Z',
        },
      ],
    })
    renderMembershipPage(reader)
    expect(await screen.findByRole('heading', { name: 'Monthly reader' })).toBeInTheDocument()
    expect(await screen.findByText(/Your pass expires/)).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Renew' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: /continue to payment/i })).toBeInTheDocument()
  })
})
