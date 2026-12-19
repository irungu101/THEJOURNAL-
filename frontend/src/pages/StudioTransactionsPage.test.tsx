import '@testing-library/jest-dom/vitest'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import StudioTransactionsPage from './StudioTransactionsPage'

const mocks = vi.hoisted(() => ({
  reverify: vi.fn(),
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
})

describe('StudioTransactionsPage', () => {
  it('lists mismatch payments without a re-verify button and re-verifies pending ones', async () => {
    renderPage()

    expect(screen.getByText('mismatch')).toBeInTheDocument()
    const buttons = screen.getAllByRole('button', { name: 'Re-verify' })
    expect(buttons).toHaveLength(1)

    fireEvent.click(buttons[0])
    await waitFor(() => {
      expect(mocks.reverify).toHaveBeenCalledWith(11)
    })
    expect(
      await screen.findByText('Payment confirmed and access granted.'),
    ).toBeInTheDocument()
  })

  it('offers the abandoned and mismatch status filters', () => {
    renderPage()
    const statusSelect = screen.getAllByRole('combobox')[0]
    expect(statusSelect).toHaveTextContent('Abandoned')
    expect(statusSelect).toHaveTextContent('Amount mismatch')
  })
})
