import '@testing-library/jest-dom/vitest'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { MemoryRouter, useLocation } from 'react-router-dom'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { AuthContext } from '../../auth/auth-context'
import type { AuthContextValue } from '../../auth/authTypes'
import { articleApi } from '../articleApi'
import { membershipApi } from '../../memberships/membershipApi'
import type { MembershipPlan } from '../../memberships/membershipTypes'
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

const passPlan: MembershipPlan = {
  id: 3,
  name: 'All access',
  slug: 'yearly',
  description: 'Every paid story.',
  price: '5000.00',
  currency: 'KES',
  durationDays: 365,
  billingInterval: 'ANNUAL',
  benefits: [],
  isActive: true,
  createdAt: '2026-01-01T00:00:00Z',
  updatedAt: '2026-01-01T00:00:00Z',
}

function renderAccessPanel(
  accessType: 'MEMBERS_ONLY' | 'METERED_PREVIEW' | 'ONE_TIME_PURCHASE' | 'MEMBER_OR_PURCHASE',
  user: AuthContextValue['user'] = null,
  options: { plans?: MembershipPlan[]; price?: string | null } = {},
) {
  vi.spyOn(membershipApi, 'getPublicPlans').mockResolvedValue(
    options.plans ?? [passPlan],
  )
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
            price={accessType === 'MEMBERS_ONLY' ? null : options.price ?? '20.00'}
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
  it('shows two equal option cards with prices, details and one terms line below', async () => {
    renderAccessPanel('METERED_PREVIEW', reader, { price: '1250000.00' })

    expect(screen.getByRole('heading', { name: 'Finish this essay with a membership' })).toBeInTheDocument()
    expect(screen.getByText('This story')).toBeInTheDocument()
    expect(await screen.findByText('All stories')).toBeInTheDocument()
    expect(screen.getByText('KES 1,250,000')).toBeInTheDocument()
    expect(screen.getByText('KES 5,000')).toBeInTheDocument()
    expect(screen.getByText('30 days of access')).toBeInTheDocument()
    expect(
      screen.getByText('1 year, every paid story and the community'),
    ).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Buy this story' })).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Get all-access' })).toHaveAttribute(
      'href',
      '/membership?plan=monthly#plan-monthly',
    )
    const terms = screen.getByText(/By paying you agree to our/)
    expect(terms).toHaveTextContent('By paying you agree to our Terms.')
    expect(terms.closest('.article-access-terms')).not.toBeNull()
    expect(screen.getAllByText(/By paying you agree to our/)).toHaveLength(1)
    expect(screen.queryByText(/Story price/)).not.toBeInTheDocument()
    expect(screen.queryByText(/You will be charged in Kenyan shillings/)).not.toBeInTheDocument()
  })

  it('labels lifetime purchases as lifetime access', () => {
    renderAccessPanel('ONE_TIME_PURCHASE', reader)
    expect(screen.getByText('Lifetime access')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Buy this story' })).toBeInTheDocument()
  })

  it('hides the all-stories card when no pass exists', () => {
    renderAccessPanel('ONE_TIME_PURCHASE', reader, { plans: [] })
    expect(screen.getByText('This story')).toBeInTheDocument()
    expect(screen.queryByText('All stories')).not.toBeInTheDocument()
  })

  it('asks logged-out readers to log in to buy and returns to the article', async () => {
    renderAccessPanel('ONE_TIME_PURCHASE')
    await waitFor(() =>
      expect(screen.getAllByRole('link', { name: 'Log in to buy' })).toHaveLength(2),
    )
    const links = screen.getAllByRole('link', { name: 'Log in to buy' })
    expect(links[0]).toHaveAttribute(
      'href',
      '/login?next=%2Farticles%2Fa-story%23article-content',
    )
    expect(screen.queryByRole('button', { name: /Buy this story/i })).not.toBeInTheDocument()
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

    expect(screen.queryByRole('checkbox')).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: 'Buy this story' }))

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

    expect(screen.queryByRole('checkbox')).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: 'Buy this story' }))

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

    const creditButton = await screen.findByRole('button', { name: /Use a free article \(2 left\)/i })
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

    expect(screen.queryByRole('checkbox')).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: 'Buy this story' }))

    expect(await screen.findByRole('alert')).toHaveTextContent(/could not be opened safely/i)
    expect(redirect).not.toHaveBeenCalled()
  })
})
