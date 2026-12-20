import '@testing-library/jest-dom/vitest'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { MemoryRouter, useLocation } from 'react-router-dom'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { AuthContext } from '../../auth/auth-context'
import type { AuthContextValue } from '../../auth/authTypes'
import { articleApi } from '../articleApi'
import * as checkoutNavigation from '../../memberships/paystackCheckout'
import ArticleAccessPanel from './ArticleAccessPanel'
import { rewardsApi } from '../../rewards/rewardsApi'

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

afterEach(() => {
  vi.restoreAllMocks()
})

function CurrentLocation() {
  const location = useLocation()
  return (
    <output data-testid="current-location">
      {location.pathname}
      {location.search}
    </output>
  )
}

function renderAccessPanel(
  accessType: 'MEMBERS_ONLY' | 'METERED_PREVIEW' | 'ONE_TIME_PURCHASE' | 'MEMBER_OR_PURCHASE',
  user: AuthContextValue['user'] = null,
) {
  const queryClient = new QueryClient({
    defaultOptions: {
      queries: { retry: false, gcTime: 0 },
      mutations: { retry: false },
    },
  })
  const authValue: AuthContextValue = {
    user,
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
        <MemoryRouter initialEntries={['/articles/a-story']}>
          <ArticleAccessPanel
            articleId={21}
            accessType={accessType}
            price={accessType === 'MEMBERS_ONLY' ? null : '20.00'}
            currency="KES"
            accessDurationDays={accessType === 'METERED_PREVIEW' ? 30 : null}
            requiredMembershipPlan="monthly"
          />
          <CurrentLocation />
        </MemoryRouter>
      </AuthContext.Provider>
    </QueryClientProvider>,
  )
}

describe('ArticleAccessPanel', () => {
  it('shows the real access label and two clear choices', () => {
    renderAccessPanel('METERED_PREVIEW', reader)

    expect(screen.getByText('30-DAY ACCESS')).toBeInTheDocument()
    expect(
      screen.getByRole('button', { name: /Buy this article: KES 20 for 30 days/i }),
    ).toBeInTheDocument()
    expect(screen.getByRole('link', { name: /Or get all-access/i })).toHaveAttribute(
      'href',
      '/membership?plan=monthly#plan-monthly',
    )
  })

  it('labels lifetime purchases as one-time purchase', () => {
    renderAccessPanel('ONE_TIME_PURCHASE', reader)
    expect(screen.getByText('ONE-TIME PURCHASE')).toBeInTheDocument()
    expect(
      screen.getByRole('button', { name: /Buy this article: KES 20 for lifetime/i }),
    ).toBeInTheDocument()
  })

  it('asks logged-out readers to log in and returns to the article', () => {
    renderAccessPanel('ONE_TIME_PURCHASE')
    expect(screen.getByRole('link', { name: /Log in to continue/i })).toHaveAttribute(
      'href',
      '/login?next=%2Farticles%2Fa-story%23article-content',
    )
    expect(screen.queryByRole('button', { name: /Buy this article/i })).not.toBeInTheDocument()
  })

  it('initializes server-priced checkout and redirects only to Paystack', async () => {
    const initialize = vi.spyOn(articleApi, 'initializeArticlePurchase').mockResolvedValue({
      status: 'initialized',
      authorizationUrl: 'https://checkout.paystack.com/session',
      reference: 'ART-test-reference',
      accessCode: null,
    })
    const redirect = vi
      .spyOn(checkoutNavigation, 'redirectToPaystack')
      .mockImplementation(() => undefined)
    renderAccessPanel('ONE_TIME_PURCHASE', reader)

    expect(screen.getByRole('button', { name: /Buy this article/i })).toBeDisabled()
    fireEvent.click(screen.getByRole('checkbox'))
    fireEvent.click(screen.getByRole('button', { name: /Buy this article/i }))

    await waitFor(() => {
      expect(initialize).toHaveBeenCalledWith(21)
      expect(redirect).toHaveBeenCalledWith('https://checkout.paystack.com/session')
    })
  })

  it('resumes verification for an existing pending purchase', async () => {
    vi.spyOn(articleApi, 'initializeArticlePurchase').mockResolvedValue({
      status: 'pending',
      reference: 'ART-existing-reference',
    })
    const redirect = vi
      .spyOn(checkoutNavigation, 'redirectToPaystack')
      .mockImplementation(() => undefined)
    renderAccessPanel('ONE_TIME_PURCHASE', reader)

    expect(screen.getByRole('button', { name: /Buy this article/i })).toBeDisabled()
    fireEvent.click(screen.getByRole('checkbox'))
    fireEvent.click(screen.getByRole('button', { name: /Buy this article/i }))

    await waitFor(() => {
      expect(screen.getByTestId('current-location')).toHaveTextContent(
        '/article-payment/return?reference=ART-existing-reference',
      )
    })
    expect(redirect).not.toHaveBeenCalled()
  })

  it('offers to use an article credit beside the buy option when credits are available', async () => {
    vi.spyOn(rewardsApi, 'myRewards').mockResolvedValue({
      pass_days_granted: 0,
      active_pass_expires_at: null,
      active_pass_complimentary: false,
      credit_balance: 2,
      credit_expires_at: null,
      history: [],
      credit_uses: [],
    })
    const useCredit = vi.spyOn(rewardsApi, 'useCredit').mockResolvedValue({
      unlocked: true,
      detail: 'Article unlocked with one credit.',
    })
    renderAccessPanel('ONE_TIME_PURCHASE', reader)

    const creditButton = await screen.findByRole('button', { name: /Use a credit \(2 available\)/i })
    fireEvent.click(creditButton)
    await waitFor(() => expect(useCredit).toHaveBeenCalledWith(21))
    expect(useCredit).toHaveBeenCalledTimes(1)
  })

  it('refuses to redirect to a non-Paystack checkout URL', async () => {
    vi.spyOn(articleApi, 'initializeArticlePurchase').mockResolvedValue({
      status: 'initialized',
      authorizationUrl: 'https://checkout.example.test/session',
      reference: 'ART-test-reference',
      accessCode: null,
    })
    const redirect = vi
      .spyOn(checkoutNavigation, 'redirectToPaystack')
      .mockImplementation(() => undefined)
    renderAccessPanel('ONE_TIME_PURCHASE', reader)

    expect(screen.getByRole('button', { name: /Buy this article/i })).toBeDisabled()
    fireEvent.click(screen.getByRole('checkbox'))
    fireEvent.click(screen.getByRole('button', { name: /Buy this article/i }))

    expect(await screen.findByRole('alert')).toHaveTextContent(/could not be opened safely/i)
    expect(redirect).not.toHaveBeenCalled()
  })
})
