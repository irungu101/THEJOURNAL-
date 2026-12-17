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
      {location.pathname}{location.search}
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
            price={accessType === 'MEMBERS_ONLY' ? null : '5.00'}
            currency="USD"
            requiredMembershipPlan="monthly"
          />
          <CurrentLocation />
        </MemoryRouter>
      </AuthContext.Provider>
    </QueryClientProvider>,
  )
}

describe('ArticleAccessPanel', () => {
  it('links membership-gated articles to the required plan and login return path', () => {
    renderAccessPanel('MEMBERS_ONLY')

    expect(screen.getByRole('link', { name: 'Explore membership' }))
      .toHaveAttribute('href', '/membership?plan=monthly#plan-monthly')
    expect(screen.getByRole('link', { name: 'Log in to check your access' }))
      .toHaveAttribute(
        'href',
        '/login?next=%2Farticles%2Fa-story%23article-content',
      )
  })

  it('requires a reader session before offering article checkout', () => {
    renderAccessPanel('ONE_TIME_PURCHASE')

    expect(screen.getByText(/secure checkout/i)).toBeInTheDocument()
    expect(screen.getByText(/5\.00/)).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Log in to check your access' }))
      .toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Purchase article' }))
      .not.toBeInTheDocument()
  })

  it('initializes server-priced checkout and redirects only to Paystack', async () => {
    const initialize = vi
      .spyOn(articleApi, 'initializeArticlePurchase')
      .mockResolvedValue({
        status: 'initialized',
        authorizationUrl: 'https://checkout.paystack.com/session',
        reference: 'ART-test-reference',
        accessCode: null,
      })
    const redirect = vi
      .spyOn(checkoutNavigation, 'redirectToPaystack')
      .mockImplementation(() => undefined)
    renderAccessPanel('ONE_TIME_PURCHASE', reader)

    fireEvent.click(screen.getByRole('button', { name: 'Purchase article' }))

    await waitFor(() => {
      expect(initialize).toHaveBeenCalledWith(21)
      expect(redirect).toHaveBeenCalledWith(
        'https://checkout.paystack.com/session',
      )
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

    fireEvent.click(screen.getByRole('button', { name: 'Purchase article' }))

    await waitFor(() => {
      expect(screen.getByTestId('current-location')).toHaveTextContent(
        '/article-payment/return?reference=ART-existing-reference',
      )
    })
    expect(redirect).not.toHaveBeenCalled()
  })

  it('offers purchase checkout for metered previews and membership-or-purchase articles', () => {
    const { rerender } = renderAccessPanel('METERED_PREVIEW', reader)
    expect(screen.getByRole('button', { name: 'Purchase article' }))
      .toBeInTheDocument()

    const queryClient = new QueryClient()
    const authValue: AuthContextValue = {
      user: reader,
      isLoading: false,
      authError: null,
      login: vi.fn(),
      register: vi.fn(),
      logout: vi.fn(),
      retrySession: vi.fn(),
    }
    rerender(
      <QueryClientProvider client={queryClient}>
        <AuthContext.Provider value={authValue}>
          <MemoryRouter initialEntries={['/articles/a-story']}>
            <ArticleAccessPanel
              articleId={22}
              accessType="MEMBER_OR_PURCHASE"
              price="5.00"
              currency="USD"
              requiredMembershipPlan="monthly"
            />
            <CurrentLocation />
          </MemoryRouter>
        </AuthContext.Provider>
      </QueryClientProvider>,
    )
    expect(screen.getByRole('button', { name: 'Purchase article' }))
      .toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Explore membership' }))
      .toBeInTheDocument()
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

    fireEvent.click(screen.getByRole('button', { name: 'Purchase article' }))

    expect(await screen.findByRole('alert'))
      .toHaveTextContent(/could not be opened safely/i)
    expect(redirect).not.toHaveBeenCalled()
  })
})
