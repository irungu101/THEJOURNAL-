import '@testing-library/jest-dom/vitest'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { AuthContext } from '../features/auth/auth-context'
import type { AuthContextValue } from '../features/auth/authTypes'
import { buildOrderContactLinks } from '../features/cart/contactLinks'
import { shopApi } from '../features/cart/shopApi'
import { defaultSiteSettings } from '../features/site/siteSettingsApi'
import { SiteSettingsContext } from '../features/site/SiteSettingsContext'
import CheckoutPage from './CheckoutPage'
import HomePage from './HomePage'

const mocks = vi.hoisted(() => ({
  useArticles: vi.fn(),
  usePublicPromotions: vi.fn(),
  refetch: vi.fn(),
  useAuth: vi.fn(),
  useCart: vi.fn(),
  getSafeAuthorizationUrl: vi.fn(),
  redirectToPaystack: vi.fn(),
}))

vi.mock('../features/articles/articleQueries', () => ({
  useArticles: mocks.useArticles,
  useCategories: () => ({ data: [] }),
}))
vi.mock('../features/promotions/promotionQueries', () => ({
  usePublicPromotions: mocks.usePublicPromotions,
}))
vi.mock('../features/auth/useAuth', () => ({ useAuth: mocks.useAuth }))
vi.mock('../features/cart/CartContext', () => ({ useCart: mocks.useCart }))
vi.mock('../features/memberships/paystackCheckout', () => ({
  getSafePaystackAuthorizationUrl: mocks.getSafeAuthorizationUrl,
  redirectToPaystack: mocks.redirectToPaystack,
}))
vi.mock('../components/common/FeaturedArticle', () => ({
  default: () => <div data-testid="featured-article" />,
}))
vi.mock('../components/common/ArticleCard', () => ({
  default: () => <div data-testid="article-card" />,
}))
vi.mock('../components/common/NewsletterForm', () => ({
  default: () => <div data-testid="newsletter-form" />,
}))

const authValue: AuthContextValue = {
  user: {
    id: 1,
    email: 'jane@example.com',
    displayName: 'Jane Wanjiku',
    role: 'READER',
    username: 'jane',
    createdAt: '2026-01-01T00:00:00Z',
    isPlatformOwner: false,
    isPrimaryOwner: false,
    isPublicationManager: false,
    needsUsernameConfirmation: false,
  },
  isLoading: false,
  authError: null,
  login: vi.fn(),
  register: vi.fn(),
  logout: vi.fn(),
  retrySession: vi.fn(),
}

const clearCart = vi.fn()

beforeEach(() => {
  mocks.useAuth.mockReturnValue(authValue)
  mocks.useCart.mockReturnValue({
    items: [
      {
        productId: 1,
        variantId: null,
        slug: 'book',
        name: 'Printed book',
        price: 1500,
        quantity: 1,
      },
    ],
    itemCount: 1,
    subtotal: 1500,
    clearCart,
    updateQuantity: vi.fn(),
    removeItem: vi.fn(),
  })
  mocks.useArticles.mockReturnValue({
    data: { results: [] },
    isPending: false,
    isLoading: false,
    isError: false,
    isFetching: false,
    refetch: mocks.refetch,
  })
  mocks.usePublicPromotions.mockReturnValue({ data: { results: [] }, isError: false })
  mocks.getSafeAuthorizationUrl.mockReturnValue('https://checkout.paystack.com/test')
  clearCart.mockReset()
  mocks.redirectToPaystack.mockReset()
})

describe('CheckoutPage', () => {
  it('validates required fields and phone, then sends normalized phone and delivery fee', async () => {
    vi.spyOn(shopApi, 'getPublicSettings').mockResolvedValue({
      collection_address: '12 River Road',
      collection_hours: 'Mon–Fri, 9–5',
      instructions: '',
      confirmation_time_message: 'within 1 to 2 hours',
      delivery_enabled: true,
      delivery_fee: '250.00',
    })
    const initialize = vi.spyOn(shopApi, 'initializeCheckout').mockResolvedValue({
      authorizationUrl: 'https://checkout.paystack.com/test',
      reference: 'ORD-1',
      orderNumber: 'JNL-2026-0001',
    })

    render(
      <MemoryRouter>
        <CheckoutPage />
      </MemoryRouter>,
    )

    expect(await screen.findByText('12 River Road')).toBeInTheDocument()
    expect(screen.getByText(/By paying you agree to our/)).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Pay KES 1,500' })).toBeInTheDocument()

    fireEvent.change(screen.getByLabelText(/^Full name/), { target: { value: '' } })
    fireEvent.change(screen.getByLabelText(/^Phone/), { target: { value: '12345' } })
    fireEvent.click(screen.getByRole('button', { name: 'Pay KES 1,500' }))
    expect(screen.getByText('Enter your full name.')).toBeInTheDocument()
    expect(
      screen.getByText('Enter a valid Kenyan phone number, for example 0712 345 678.'),
    ).toBeInTheDocument()
    expect(initialize).not.toHaveBeenCalled()

    fireEvent.change(screen.getByLabelText(/^Full name/), { target: { value: 'Jane Wanjiku' } })
    fireEvent.change(screen.getByLabelText(/^Phone/), { target: { value: '0712 345 678' } })
    fireEvent.click(screen.getByLabelText(/Delivery · KES 250/))
    expect(screen.getByRole('button', { name: 'Pay KES 1,750' })).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Pay KES 1,750' }))

    await waitFor(() => expect(initialize).toHaveBeenCalledOnce())
    expect(initialize).toHaveBeenCalledWith(
      expect.objectContaining({
        fulfilment_method: 'DELIVERY',
        customer: expect.objectContaining({
          full_name: 'Jane Wanjiku',
          phone: '+254712345678',
          email: 'jane@example.com',
          address: '',
          city: '',
        }),
      }),
    )
    expect(clearCart).toHaveBeenCalledOnce()
    expect(mocks.redirectToPaystack).toHaveBeenCalledWith('https://checkout.paystack.com/test')
  })
})

describe('HomePage feature toggles', () => {
  it('renders no shop or events sections or links when both flags are off', () => {
    const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } })
    render(
      <QueryClientProvider client={queryClient}>
        <AuthContext.Provider value={authValue}>
          <SiteSettingsContext.Provider
            value={{ ...defaultSiteSettings, shopEnabled: false, eventsEnabled: false }}
          >
            <MemoryRouter>
              <HomePage />
            </MemoryRouter>
          </SiteSettingsContext.Provider>
        </AuthContext.Provider>
      </QueryClientProvider>,
    )
    expect(screen.queryByText(/shop/i)).not.toBeInTheDocument()
    expect(screen.queryByText(/events/i)).not.toBeInTheDocument()
    expect(document.querySelector('a[href="/products"]')).toBeNull()
    expect(document.querySelector('a[href="/events"]')).toBeNull()
  })
})

describe('order contact links', () => {
  it('builds tel, WhatsApp and mailto links with a prefilled message', () => {
    const links = buildOrderContactLinks({
      customer_name: 'Jane Wanjiku',
      phone: '+254712345678',
      email: 'jane@example.com',
      order_number: 'JNL-2026-0007',
    })
    expect(links.call).toBe('tel:+254712345678')
    expect(links.whatsapp).toBe(
      `https://wa.me/254712345678?text=${encodeURIComponent(
        'Hi Jane Wanjiku, this is The Journal about your order JNL-2026-0007.',
      )}`,
    )
    expect(links.email).toContain('mailto:jane@example.com')
    expect(decodeURIComponent(links.email)).toContain('JNL-2026-0007')
  })
})
