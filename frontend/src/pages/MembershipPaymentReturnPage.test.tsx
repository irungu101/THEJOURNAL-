import '@testing-library/jest-dom/vitest'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render, screen, waitFor } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { AuthContext } from '../features/auth/auth-context'
import type { AuthContextValue } from '../features/auth/authTypes'
import { membershipApi } from '../features/memberships/membershipApi'
import { getPaymentReference } from '../features/memberships/paymentReturn'
import MembershipPaymentReturnPage from './MembershipPaymentReturnPage'

const reader: AuthContextValue['user'] = {
  id: 4,
  email: 'reader@example.test',
  displayName: 'Reader',
  role: 'READER',
  createdAt: '2025-01-01T00:00:00Z',
  isPlatformOwner: false,
  isPublicationManager: false,
  isPrimaryOwner: false,
}

function renderReturnPage(search: string) {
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
  return render(
    <QueryClientProvider client={queryClient}>
      <AuthContext.Provider value={authValue}>
        <MemoryRouter initialEntries={[`/membership/payment/return${search}`]}>
          <MembershipPaymentReturnPage />
        </MemoryRouter>
      </AuthContext.Provider>
    </QueryClientProvider>,
  )
}

afterEach(() => {
  vi.restoreAllMocks()
})

describe('membership payment return', () => {
  it('accepts only a well-formed reference and rejects conflicting callback values', () => {
    expect(getPaymentReference('?reference=MEM-valid.1')).toBe('MEM-valid.1')
    expect(getPaymentReference('?trxref=MEM-valid-2')).toBe('MEM-valid-2')
    expect(
      getPaymentReference('?reference=MEM-one&trxref=MEM-two'),
    ).toBeNull()
    expect(getPaymentReference('?reference=javascript%3Aalert(1)')).toBeNull()
  })

  it('verifies the callback reference with the backend and refreshes reader data', async () => {
    const verify = vi
      .spyOn(membershipApi, 'verifyMembershipPayment')
      .mockResolvedValue({
        status: 'successful',
        reference: 'MEM-return-reference',
        membership: {
          id: 19,
          status: 'ACTIVE',
          periodStart: '2025-05-01T00:00:00Z',
          periodEnd: '2025-06-01T00:00:00Z',
        },
      })
    const memberships = vi
      .spyOn(membershipApi, 'getReaderMemberships')
      .mockResolvedValue({
        count: 1,
        next: null,
        previous: null,
        results: [],
      })
    const entitlements = vi
      .spyOn(membershipApi, 'getReaderEntitlements')
      .mockResolvedValue({
        count: 0,
        next: null,
        previous: null,
        results: [],
      })
    const initialize = vi.spyOn(
      membershipApi,
      'initializeMembershipPayment',
    )
    renderReturnPage('?reference=MEM-return-reference&status=success')

    expect(
      await screen.findByRole('heading', { name: 'Your membership is active.' }),
    ).toBeInTheDocument()
    expect(verify).toHaveBeenCalledWith('MEM-return-reference')
    expect(initialize).not.toHaveBeenCalled()
    await waitFor(() => {
      expect(memberships).toHaveBeenCalled()
      expect(entitlements).toHaveBeenCalled()
    })
  })

  it('does not verify missing or malformed references', async () => {
    const verify = vi.spyOn(membershipApi, 'verifyMembershipPayment')
    renderReturnPage('?reference=bad%20reference')

    expect(
      await screen.findByRole('heading', { name: 'Payment reference missing' }),
    ).toBeInTheDocument()
    expect(verify).not.toHaveBeenCalled()
  })

  it('retries a pending transaction automatically without claiming access first', async () => {
    const verify = vi
      .spyOn(membershipApi, 'verifyMembershipPayment')
      .mockResolvedValueOnce({
        status: 'pending',
        reference: 'MEM-pending-reference',
      })
      .mockResolvedValue({
        status: 'successful',
        reference: 'MEM-pending-reference',
        membership: {
          id: 19,
          status: 'ACTIVE',
          periodStart: '2025-05-01T00:00:00Z',
          periodEnd: '2025-06-01T00:00:00Z',
        },
      })
    vi.spyOn(membershipApi, 'getReaderMemberships').mockResolvedValue({
      count: 0,
      next: null,
      previous: null,
      results: [],
    })
    vi.spyOn(membershipApi, 'getReaderEntitlements').mockResolvedValue({
      count: 0,
      next: null,
      previous: null,
      results: [],
    })
    renderReturnPage('?reference=MEM-pending-reference')

    expect(
      await screen.findByRole('heading', { name: 'Confirming your payment…' }),
    ).toBeInTheDocument()
    await waitFor(() => expect(verify).toHaveBeenCalledTimes(2), { timeout: 4000 })
    expect(
      await screen.findByRole('heading', { name: 'Your membership is active.' }),
    ).toBeInTheDocument()
  })
})
