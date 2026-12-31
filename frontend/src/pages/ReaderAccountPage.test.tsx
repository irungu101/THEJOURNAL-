import '@testing-library/jest-dom/vitest'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { fireEvent, render, screen, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { AuthContext } from '../features/auth/auth-context'
import type { AuthContextValue } from '../features/auth/authTypes'
import { shopApi } from '../features/cart/shopApi'
import { eventApi } from '../features/events/eventApi'
import { membershipApi } from '../features/memberships/membershipApi'
import { productApi } from '../features/products/productApi'
import { SiteSettingsContext } from '../features/site/SiteSettingsContext'
import { defaultSiteSettings } from '../features/site/siteSettingsApi'
import type { PublicSiteSettings } from '../features/site/siteSettingsApi'
import ReaderAccountPage from './ReaderAccountPage'

const reader: AuthContextValue['user'] = {
  id: 8,
  email: 'reader@example.test',
  displayName: 'Reader',
  username: 'reader',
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

const emptyPage = { count: 0, next: null, previous: null, results: [] }

function mockApis() {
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
      periodEnd: new Date(Date.now() + 12 * 24 * 60 * 60 * 1000).toISOString(),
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
      endsAt: new Date(Date.now() + 12 * 24 * 60 * 60 * 1000).toISOString(),
      isActiveAt: true,
    }],
  })
  vi.spyOn(productApi, 'getReaderProductOrders').mockResolvedValue(emptyPage)
  vi.spyOn(eventApi, 'getReaderTicketOrders').mockResolvedValue(emptyPage)
  vi.spyOn(shopApi, 'getOrders').mockResolvedValue([])
}

function renderPage(settings: PublicSiteSettings = defaultSiteSettings) {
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
      <SiteSettingsContext.Provider value={settings}>
        <AuthContext.Provider value={authValue}>
          <MemoryRouter>
            <ReaderAccountPage />
          </MemoryRouter>
        </AuthContext.Provider>
      </SiteSettingsContext.Provider>
    </QueryClientProvider>,
  )
}

afterEach(() => {
  vi.restoreAllMocks()
})

describe('ReaderAccountPage', () => {
  it('renders the reader desk, horizontal tabs and the More menu', async () => {
    mockApis()
    renderPage()

    expect(screen.getByRole('heading', { name: 'Saved library' })).toBeInTheDocument()
    expect(await screen.findByRole('heading', { name: 'Continue reading' })).toBeInTheDocument()
    expect(screen.getByRole('heading', { name: 'Orders and tickets' })).toBeInTheDocument()
    expect(screen.getAllByText(/days left/i).length).toBeGreaterThan(0)
    expect(screen.getAllByRole('link', { name: /Renew/i })[0]).toHaveAttribute('href', '/membership')
    expect(document.querySelector('.account-desk-grid')).toBeInTheDocument()

    const tabs = screen.getByRole('navigation', { name: 'Account navigation' })
    for (const name of ['Home', 'My library', 'My pass', 'Orders and tickets', 'My rewards', 'Payments', 'Settings']) {
      expect(within(tabs).getByRole('button', { name })).toBeInTheDocument()
    }
    fireEvent.click(within(tabs).getByRole('button', { name: 'My library' }))
    expect(within(tabs).getByRole('button', { name: 'My library' })).toHaveAttribute('aria-current', 'page')
    fireEvent.click(within(tabs).getByRole('button', { name: 'Payments' }))
    expect(within(tabs).getByRole('button', { name: 'Payments' })).toHaveAttribute('aria-current', 'page')
    fireEvent.click(within(tabs).getByRole('button', { name: 'Home' }))

    const bottomBar = screen.getByRole('navigation', { name: 'Account tabs' })
    expect(within(bottomBar).getAllByRole('button')).toHaveLength(5)
    fireEvent.click(within(bottomBar).getByRole('button', { name: 'More' }))
    const sheet = screen.getByRole('dialog', { name: 'More account tabs' })
    expect(within(sheet).getByRole('button', { name: 'My payments' })).toBeInTheDocument()
    expect(within(sheet).getByRole('button', { name: 'My orders' })).toBeInTheDocument()
    expect(within(sheet).getByRole('button', { name: 'My tickets' })).toBeInTheDocument()
    expect(within(sheet).getByRole('button', { name: 'Account settings' })).toBeInTheDocument()
    expect(within(sheet).getByRole('link', { name: 'Notifications' })).toHaveAttribute('href', '/notifications')
  })

  it('still renders memberships, library and payments content', async () => {
    mockApis()
    renderPage()
    expect((await screen.findAllByText('Monthly reader')).length).toBeGreaterThan(0)
    expect(screen.getAllByText('A paid essay').length).toBeGreaterThan(0)
    expect(screen.getByText('MEM-article-purchase')).toBeInTheDocument()
    expect(screen.getAllByText('MEM-membership-payment').length).toBeGreaterThan(0)
    expect(screen.getByText(/Active reading access: 1/)).toBeInTheDocument()
  })

  it('hides the orders and tickets block when shop and events are off', async () => {
    mockApis()
    renderPage({ ...defaultSiteSettings, shopEnabled: false, eventsEnabled: false })
    expect(screen.queryByRole('heading', { name: 'Orders and tickets' })).not.toBeInTheDocument()
    expect(screen.getByRole('heading', { name: 'Saved library' })).toBeInTheDocument()
    expect((await screen.findAllByText(/days left/i)).length).toBeGreaterThan(0)
  })

  it('shows only the enabled side of the orders and tickets block', async () => {
    mockApis()
    renderPage({ ...defaultSiteSettings, shopEnabled: true, eventsEnabled: false })
    expect(await screen.findByRole('heading', { name: 'Orders and tickets' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'View orders' })).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'View tickets' })).not.toBeInTheDocument()
  })
})
