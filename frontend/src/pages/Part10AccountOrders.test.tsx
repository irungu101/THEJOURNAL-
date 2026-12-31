import '@testing-library/jest-dom/vitest'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { fireEvent, render, screen, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { AuthContext } from '../features/auth/auth-context'
import type { AuthContextValue } from '../features/auth/authTypes'
import { shopApi } from '../features/cart/shopApi'
import type { ShopOrder } from '../features/cart/shopApi'
import { communityApi } from '../features/community/communityApi'
import { eventApi } from '../features/events/eventApi'
import type { EventTicketOrder } from '../features/events/eventTypes'
import { membershipApi } from '../features/memberships/membershipApi'
import { productApi } from '../features/products/productApi'
import { rewardsApi } from '../features/rewards/rewardsApi'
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

const authValue: AuthContextValue = {
  user: reader,
  isLoading: false,
  authError: null,
  login: vi.fn(),
  register: vi.fn(),
  logout: vi.fn(),
  retrySession: vi.fn(),
}

const emptyPage = { count: 0, next: null, previous: null, results: [] }

function makeOrder(overrides: Partial<ShopOrder>): ShopOrder {
  return {
    id: 1,
    order_number: 'ORD-1001',
    status: 'READY',
    status_display: 'Ready for pickup',
    fulfilment_method: 'COLLECTION',
    fulfilment_method_display: 'Collection',
    customer_name: 'Reader',
    phone: '0700000000',
    email: 'reader@example.test',
    note: '',
    delivery_address: '',
    delivery_city: '',
    delivery_region: '',
    pickup_point_name: 'Westlands',
    pickup_point_address: 'Market Street',
    pickup_point_hours: 'Mon to Sat, 9am to 6pm',
    pickup_point_phone: '0700000001',
    delivery_area_name: '',
    delivery_area_estimated_time: '',
    delivery_area_fee: null,
    subtotal: '1200.00',
    delivery_fee: '0.00',
    total: '1200.00',
    currency: 'KES',
    payment_reference: 'PAY-ORDER-1',
    collection_code: 'PICK-123',
    status_note: '',
    owner_note: '',
    paid_at: '2026-12-20T09:00:00Z',
    confirmed_at: '2026-12-20T09:05:00Z',
    created_at: '2026-12-20T09:00:00Z',
    items: [
      {
        id: 1,
        product: 1,
        variant: null,
        product_name: 'Notebook',
        variant_name: '',
        sku: 'NB-1',
        unit_price: '1200.00',
        quantity: 1,
        line_total: '1200.00',
        image_url: '',
      },
    ],
    ...overrides,
  }
}

function makeTicketOrder(overrides: Partial<EventTicketOrder>): EventTicketOrder {
  return {
    id: 21,
    eventId: 5,
    eventSlug: 'poetry-night',
    eventTitle: 'Poetry Night',
    eventStartAt: '2099-06-12T17:00:00Z',
    eventVenue: 'Alliance Francaise',
    eventLocation: 'Nairobi',
    ticketTypeName: 'Regular',
    quantity: 1,
    unitPrice: '1000.00',
    amount: '1000.00',
    currency: 'KES',
    status: 'SUCCESSFUL',
    transactionReference: 'PAY-TICKET-1',
    holderName: 'Reader',
    holderEmail: 'reader@example.test',
    paymentFees: '0.00',
    purchasedAt: '2026-12-21T09:00:00Z',
    createdAt: '2026-12-21T09:00:00Z',
    tickets: [
      {
        id: 31,
        ticketIndex: 0,
        code: 'TIX-ABC',
        holderName: 'Reader',
        checkedInAt: null,
      },
    ],
    ...overrides,
  }
}

function renderPage(settings: PublicSiteSettings = defaultSiteSettings) {
  const queryClient = new QueryClient({
    defaultOptions: {
      queries: { retry: false, gcTime: 0 },
      mutations: { retry: false },
    },
  })
  return render(
    <QueryClientProvider client={queryClient}>
      <SiteSettingsContext.Provider value={settings}>
        <AuthContext.Provider value={authValue}>
          <MemoryRouter initialEntries={['/account?tab=orders']}>
            <ReaderAccountPage />
          </MemoryRouter>
        </AuthContext.Provider>
      </SiteSettingsContext.Provider>
    </QueryClientProvider>,
  )
}

function mockAccountData() {
  vi.spyOn(membershipApi, 'getReaderMemberships').mockResolvedValue(emptyPage)
  vi.spyOn(membershipApi, 'getReaderPurchases').mockResolvedValue(emptyPage)
  vi.spyOn(membershipApi, 'getReaderTransactions').mockResolvedValue({
    count: 1,
    next: null,
    previous: null,
    results: [
      {
        id: 14,
        amount: '12.50',
        currency: 'USD',
        transactionType: 'MEMBERSHIP_PURCHASE',
        status: 'SUCCESSFUL',
        internalReference: 'MEM-membership-payment',
        relatedMembershipId: null,
        relatedMembershipPlan: null,
        relatedPurchaseId: null,
        relatedArticleId: null,
        confirmedAt: '2026-12-01T00:00:00Z',
        refundedAt: null,
        createdAt: '2026-12-01T00:00:00Z',
        updatedAt: '2026-12-01T00:00:00Z',
      },
    ],
  } as never)
  vi.spyOn(membershipApi, 'getReaderEntitlements').mockResolvedValue(emptyPage)
  vi.spyOn(productApi, 'getReaderProductOrders').mockResolvedValue(emptyPage)
  vi.spyOn(eventApi, 'getReaderTicketOrders').mockResolvedValue({
    count: 2,
    next: null,
    previous: null,
    results: [
      makeTicketOrder({}),
      makeTicketOrder({
        id: 22,
        eventTitle: 'Past Reading',
        eventStartAt: '2020-01-01T17:00:00Z',
        transactionReference: 'PAY-TICKET-PAST',
        tickets: [],
      }),
    ],
  } as never)
  vi.spyOn(shopApi, 'getOrders').mockResolvedValue([
    makeOrder({}),
    makeOrder({
      id: 2,
      order_number: 'ORD-1002',
      status: 'COLLECTED',
      status_display: 'Collected',
      fulfilment_method: 'DELIVERY',
      fulfilment_method_display: 'Delivery',
      pickup_point_name: '',
      pickup_point_hours: '',
      delivery_area_name: 'Westlands',
      delivery_area_estimated_time: '1 to 2 days',
      payment_reference: 'PAY-ORDER-2',
      collection_code: 'PICK-456',
    }),
  ])
  vi.spyOn(communityApi, 'getChannels').mockResolvedValue([])
  vi.spyOn(rewardsApi, 'myRewards').mockResolvedValue(null as never)
}

afterEach(() => {
  vi.restoreAllMocks()
})

describe('Part 10 Orders and tickets screen', () => {
  it('shows Orders, Tickets and Receipts tabs with pass, ticket and receipt buttons', async () => {
    mockAccountData()
    renderPage()

    const tabs = await screen.findByRole('tablist', { name: 'Orders, tickets and receipts' })
    expect(within(tabs).getByRole('tab', { name: 'Orders' })).toHaveAttribute('aria-selected', 'true')
    expect(within(tabs).getByRole('tab', { name: 'Tickets' })).toBeInTheDocument()
    expect(within(tabs).getByRole('tab', { name: 'Receipts' })).toBeInTheDocument()

    expect(await screen.findByText('Pick up at Westlands · Mon to Sat, 9am to 6pm')).toBeInTheDocument()
    expect(screen.getByRole('heading', { name: 'Past' })).toBeInTheDocument()
    expect(screen.getByText('Deliver to Westlands · 1 to 2 days')).toBeInTheDocument()
    expect(screen.getAllByText('PICK-123').length).toBeGreaterThan(0)
    expect(screen.getAllByRole('button', { name: 'Copy code' }).length).toBeGreaterThan(0)
    expect(screen.queryByRole('button', { name: /Print receipt/i })).not.toBeInTheDocument()
    expect(screen.getAllByRole('button', { name: 'Show pass' })).toHaveLength(2)

    fireEvent.click(screen.getAllByRole('button', { name: 'Show pass' })[0])
    const passDialog = await screen.findByRole('dialog', { name: 'Show pass' })
    expect(within(passDialog).getByText('PICK-123')).toBeInTheDocument()
    expect(within(passDialog).getByAltText(/QR code for code PICK-123/)).toBeInTheDocument()
    fireEvent.click(within(passDialog).getByRole('button', { name: 'Close' }))

    for (const button of screen.getAllByRole('button', { name: /Download/i })) {
      fireEvent.click(button)
    }
    const receiptLinks = screen.getAllByRole('menuitem', { name: 'Receipt (PDF)' })
    expect(receiptLinks.some((link) => link.getAttribute('href') === '/api/v1/receipts/PAY-ORDER-1/pdf/')).toBe(true)

    fireEvent.click(screen.getByRole('tab', { name: 'Tickets' }))
    const ticketsPanel = await screen.findByRole('tabpanel', { name: 'Tickets' })
    expect(within(ticketsPanel).getByText('Poetry Night')).toBeInTheDocument()
    expect(within(ticketsPanel).getAllByText(/Alliance Francaise/).length).toBeGreaterThan(0)
    expect(within(ticketsPanel).getByRole('heading', { name: 'Past' })).toBeInTheDocument()
    expect(within(ticketsPanel).getByText('Past Reading')).toBeInTheDocument()
    expect(within(ticketsPanel).getByText('TIX-ABC')).toBeInTheDocument()
    expect(within(ticketsPanel).getAllByRole('button', { name: 'Copy code' }).length).toBeGreaterThan(0)

    fireEvent.click(within(ticketsPanel).getByRole('button', { name: 'Show ticket' }))
    const ticketDialog = await screen.findByRole('dialog', { name: 'Show ticket' })
    expect(within(ticketDialog).getByText('TIX-ABC')).toBeInTheDocument()
    fireEvent.click(within(ticketDialog).getByRole('button', { name: 'Close' }))

    fireEvent.click(screen.getByRole('tab', { name: 'Receipts' }))
    const receiptsPanel = await screen.findByRole('tabpanel', { name: 'Receipts' })
    expect(within(receiptsPanel).getByText('MEM-membership-payment')).toBeInTheDocument()
    expect(within(receiptsPanel).getByText('PAY-ORDER-1')).toBeInTheDocument()
    expect(within(receiptsPanel).getByText('PAY-TICKET-1')).toBeInTheDocument()
    for (const button of within(receiptsPanel).getAllByRole('button', { name: /Download/i })) {
      fireEvent.click(button)
    }
    expect(
      within(receiptsPanel).getAllByRole('menuitem', { name: 'Receipt (PDF)' }).length,
    ).toBeGreaterThanOrEqual(3)
  })

  it('hides the screen when shop and events are both off', async () => {
    mockAccountData()
    renderPage({ ...defaultSiteSettings, shopEnabled: false, eventsEnabled: false })
    expect(await screen.findByRole('heading', { name: 'Saved library' })).toBeInTheDocument()
    expect(screen.queryByRole('tablist', { name: 'Orders, tickets and receipts' })).not.toBeInTheDocument()
    expect(screen.queryByRole('heading', { name: 'Orders and tickets' })).not.toBeInTheDocument()
  })

  it('only offers Tickets and Receipts when the shop is off', async () => {
    mockAccountData()
    renderPage({ ...defaultSiteSettings, shopEnabled: false, eventsEnabled: true })
    const tabs = await screen.findByRole('tablist', { name: 'Orders, tickets and receipts' })
    expect(within(tabs).queryByRole('tab', { name: 'Orders' })).not.toBeInTheDocument()
    expect(within(tabs).getByRole('tab', { name: 'Tickets' })).toBeInTheDocument()
    expect(within(tabs).getByRole('tab', { name: 'Receipts' })).toBeInTheDocument()
  })
})
