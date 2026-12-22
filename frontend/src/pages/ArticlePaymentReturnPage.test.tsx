import '@testing-library/jest-dom/vitest'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render, screen, waitFor } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { ApiError } from '../features/auth/apiClient'
import { AuthContext } from '../features/auth/auth-context'
import type { AuthContextValue } from '../features/auth/authTypes'
import { articleApi } from '../features/articles/articleApi'
import type { ArticlePurchasePaymentVerification } from '../features/articles/articleTypes'
import ArticlePaymentReturnPage from './ArticlePaymentReturnPage'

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
        <MemoryRouter initialEntries={[`/article-payment/return${search}`]}>
          <ArticlePaymentReturnPage />
        </MemoryRouter>
      </AuthContext.Provider>
    </QueryClientProvider>,
  )
}

afterEach(() => {
  vi.restoreAllMocks()
})

describe('article payment return', () => {
  it('verifies a valid reference and provides the confirmed article link', async () => {
    const verify = vi
      .spyOn(articleApi, 'verifyArticlePurchasePayment')
      .mockResolvedValue({
        status: 'successful',
        reference: 'ART-return-reference',
        purchase: {
          id: 19,
          articleId: 21,
          articleSlug: 'premium-story',
          articleTitle: 'A premium story',
        },
      })
    const initialize = vi.spyOn(articleApi, 'initializeArticlePurchase')

    renderReturnPage('?reference=ART-return-reference&status=success')

    expect(
      await screen.findByRole('heading', { name: 'Your article is ready to read.' }),
    ).toBeInTheDocument()
    expect(verify).toHaveBeenCalledWith('ART-return-reference')
    expect(initialize).not.toHaveBeenCalled()
    expect(screen.getByRole('link', { name: 'Read article' }))
      .toHaveAttribute('href', '/articles/premium-story')
  })

  it('rejects missing or conflicting callback references without verifying', async () => {
    const verify = vi.spyOn(articleApi, 'verifyArticlePurchasePayment')
    renderReturnPage('?reference=ART-one&trxref=ART-two')

    expect(
      await screen.findByRole('heading', { name: 'Payment reference missing' }),
    ).toBeInTheDocument()
    expect(verify).not.toHaveBeenCalled()
  })

  it('retries a pending payment automatically until it is confirmed', async () => {
    const pending: ArticlePurchasePaymentVerification = {
      status: 'pending',
      reference: 'ART-pending-reference',
    }
    const verify = vi
      .spyOn(articleApi, 'verifyArticlePurchasePayment')
      .mockResolvedValueOnce(pending)
      .mockResolvedValue({
        status: 'successful',
        reference: 'ART-pending-reference',
        purchase: {
          id: 19,
          articleId: 21,
          articleSlug: 'premium-story',
          articleTitle: 'A premium story',
        },
      })
    renderReturnPage('?trxref=ART-pending-reference')

    expect(
      await screen.findByRole('heading', { name: 'Confirming your payment…' }),
    ).toBeInTheDocument()
    await waitFor(() => expect(verify).toHaveBeenCalledTimes(2), { timeout: 4000 })
    expect(
      await screen.findByRole('heading', { name: 'Your article is ready to read.' }),
    ).toBeInTheDocument()
  })

  it('retries automatically when server verification is temporarily unavailable', async () => {
    const verify = vi
      .spyOn(articleApi, 'verifyArticlePurchasePayment')
      .mockRejectedValueOnce(new ApiError('Try again later.', 503))
      .mockResolvedValue({
        status: 'successful',
        reference: 'ART-retry-reference',
        purchase: {
          id: 20,
          articleId: 22,
          articleSlug: 'retry-story',
          articleTitle: 'Retry story',
        },
      })
    renderReturnPage('?reference=ART-retry-reference')

    expect(
      await screen.findByRole('heading', { name: 'Confirming your payment…' }),
    ).toBeInTheDocument()
    await waitFor(() => expect(verify).toHaveBeenCalledTimes(2), { timeout: 4000 })
    expect(
      await screen.findByRole('heading', { name: 'Your article is ready to read.' }),
    ).toBeInTheDocument()
  })

  it('does not claim access when the server rejects the payment', async () => {
    vi.spyOn(articleApi, 'verifyArticlePurchasePayment').mockRejectedValue(
      new ApiError('Payment was not completed.', 402),
    )
    renderReturnPage('?reference=ART-failed-reference')

    expect(
      await screen.findByRole('heading', { name: 'Payment was not completed' }),
    ).toBeInTheDocument()
    expect(screen.getByText(/article access has not been activated/i))
      .toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /retry/i })).toBeNull()
  })
})
