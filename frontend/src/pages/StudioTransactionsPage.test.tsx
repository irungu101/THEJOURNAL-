import '@testing-library/jest-dom/vitest'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import StudioTransactionsPage from './StudioTransactionsPage'

const mocks = vi.hoisted(() => ({
  reverify: vi.fn(),
  resolve: vi.fn(),
  refetch: vi.fn(),
}))

vi.mock('../features/memberships/membershipQueries', () => ({
  useStudioPayments: () => ({
    isLoading: false,
    isError: false,
    isFetching: false,
    error: null,
    refetch: mocks.refetch,
    data: {
      count: 2,
      next: null,
      previous: null,
      results: [
        {
          id: 11,
          reader: { id: 1, email: 'pending@example.com', displayName: 'Pending Reader' },
          amount: '500.00',
          currency: 'KES',
          transactionType: 'MEMBERSHIP_PURCHASE',
          status: 'PENDING',
          internalReference: 'MEM-pending-1',
          externalReference: 'MEM-pending-1',
          mismatchReason: null,
          confirmedAt: null,
          refundedAt: null,
          createdAt: '2026-12-18T10:00:00Z',
          updatedAt: '2026-12-18T10:00:00Z',
        },
        {
          id: 12,
          reader: { id: 2, email: 'mismatch@example.com', displayName: 'Mismatch Reader' },
          amount: '500.00',
          currency: 'KES',
          transactionType: 'ARTICLE_PURCHASE',
          status: 'MISMATCH',
          internalReference: 'ART-mismatch-1',
          externalReference: 'ART-mismatch-1',
          mismatchReason: {
            reason: 'amount_mismatch',
            expectedAmount: '500.00',
            receivedAmount: '100.00',
            expectedCurrency: 'KES',
            receivedCurrency: 'KES',
          },
          confirmedAt: null,
          refundedAt: null,
          createdAt: '2026-12-18T09:00:00Z',
          updatedAt: '2026-12-18T09:00:00Z',
        },
      ],
    },
  }),
  useReverifyStudioPayment: () => ({
    mutateAsync: mocks.reverify,
  }),
  useResolveStudioPayment: () => ({
    mutateAsync: mocks.resolve,
  }),
  useReconcileAllStudioPayments: () => ({
    mutateAsync: vi.fn().mockResolvedValue({
      checked: 2,
      completed: 1,
      stillPending: 1,
      failed: 0,
      unavailable: 0,
      summary: '2 checked, 1 completed, 1 still pending: verify_not_success',
      unresolvedReasons: [],
    }),
  }),
}))

function renderPage() {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false, gcTime: 0 } },
  })
  return render(
    <QueryClientProvider client={queryClient}>
      <StudioTransactionsPage />
    </QueryClientProvider>,
  )
}

beforeEach(() => {
  mocks.reverify.mockReset()
  mocks.reverify.mockResolvedValue({ outcome: 'successful' })
  mocks.resolve.mockReset()
  mocks.resolve.mockResolvedValue({ outcome: 'successful' })
})

describe('StudioTransactionsPage', () => {
  it('re-checks pending and held payments and shows the mismatch reason', async () => {
    renderPage()

    expect(screen.getAllByText('Held for review').length).toBeGreaterThan(0)
    expect(
      screen.getByText('Paystack received KES 100, but the order was KES 500.'),
    ).toBeInTheDocument()
    const buttons = screen.getAllByRole('button', { name: 'Re-check with Paystack' })
    expect(buttons).toHaveLength(2)

    fireEvent.click(buttons[0])
    await waitFor(() => {
      expect(mocks.reverify).toHaveBeenCalledWith(11)
    })
    expect(
      await screen.findByText('Payment confirmed and access granted.'),
    ).toBeInTheDocument()
  })

  it('resolves a held payment only after a reason is entered', async () => {
    renderPage()

    const resolveButtons = screen.getAllByRole('button', { name: 'Resolve manually' })
    fireEvent.click(resolveButtons[1])
    expect(
      screen.getByRole('heading', { name: 'Resolve this payment manually?' }),
    ).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Confirm and resolve' }))
    expect(mocks.resolve).not.toHaveBeenCalled()

    fireEvent.change(screen.getByPlaceholderText(/confirmed payment in Paystack/i), {
      target: { value: 'Confirmed in dashboard' },
    })
    fireEvent.click(screen.getByRole('button', { name: 'Confirm and resolve' }))
    await waitFor(() => {
      expect(mocks.resolve).toHaveBeenCalledWith({
        id: 12,
        reason: 'Confirmed in dashboard',
      })
    })
  })

  it('offers plain-language status filters', () => {
    renderPage()
    const statusSelect = screen.getAllByRole('combobox')[0]
    expect(statusSelect).toHaveTextContent('Confirming')
    expect(statusSelect).toHaveTextContent('Held for review')
    expect(statusSelect).toHaveTextContent('Abandoned')
  })
})
