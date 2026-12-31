import '@testing-library/jest-dom/vitest'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render, screen } from '@testing-library/react'
import { axe } from 'jest-axe'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { AuthContext } from '../features/auth/auth-context'
import type { AuthContextValue, ReaderProfile } from '../features/auth/authTypes'
import { eventApi } from '../features/events/eventApi'
import type { PublicEventDetail } from '../features/events/eventTypes'
import { membershipApi } from '../features/memberships/membershipApi'
import { productApi } from '../features/products/productApi'
import { shopApi } from '../features/cart/shopApi'
import type { PublicShopSettings } from '../features/cart/shopApi'
import { CartContext } from '../features/cart/CartContext'
import { SiteSettingsContext } from '../features/site/SiteSettingsContext'
import { defaultSiteSettings } from '../features/site/siteSettingsApi'
import { siteSettingsApi } from '../features/site/siteSettingsApi'
import { studioApi } from '../features/studio/studioApi'
import type { CommunityStatus } from '../features/community/communityApi'
import ArticlesPage from './ArticlesPage'
import ArticleDetailPage from './ArticleDetailPage'
import CartPage from './CartPage'
import CheckoutPage from './CheckoutPage'
import CommunityPage from './CommunityPage'
import EventDetailPage from './EventDetailPage'
import ReaderAccountPage from './ReaderAccountPage'
import StudioDashboardPage from './StudioDashboardPage'
import StudioScanPage from './StudioScanPage'
import StudioTransactionsPage from './StudioTransactionsPage'

const mocks = vi.hoisted(() => ({
  useArticles: vi.fn(),
  useCategories: vi.fn(),
  useArticleBySlug: vi.fn(),
  useCommunityStatus: vi.fn(),
  useCommunityChannels: vi.fn(),
  getMessages: vi.fn(),
  sendMessage: vi.fn(),
  markRead: vi.fn(),
  moderate: vi.fn(),
  useStudioPayments: vi.fn(),
  getCommunitySettings: vi.fn(),
  searchCommunityMembers: vi.fn(),
}))

vi.mock('../features/articles/articleQueries', async () => {
  const actual = await vi.importActual<typeof import('../features/articles/articleQueries')>(
    '../features/articles/articleQueries',
  )
  return {
    ...actual,
    useArticles: mocks.useArticles,
    useCategories: mocks.useCategories,
    useArticleBySlug: mocks.useArticleBySlug,
  }
})

vi.mock('../features/community/communityQueries', async () => {
  const actual = await vi.importActual<typeof import('../features/community/communityQueries')>(
    '../features/community/communityQueries',
  )
  return {
    ...actual,
    useCommunityStatus: () => mocks.useCommunityStatus(),
    useCommunityChannels: () => mocks.useCommunityChannels(),
  }
})

vi.mock('../features/community/communityApi', async () => {
  const actual = await vi.importActual<typeof import('../features/community/communityApi')>(
    '../features/community/communityApi',
  )
  return {
    ...actual,
    communityApi: {
      ...actual.communityApi,
      getChannels: async () => [],
      getMessages: (...args: unknown[]) => mocks.getMessages(...args),
      sendMessage: (...args: unknown[]) => mocks.sendMessage(...args),
      markRead: (...args: unknown[]) => mocks.markRead(...args),
      moderate: (...args: unknown[]) => mocks.moderate(...args),
    },
  }
})

vi.mock('../features/community/communityExtras', async () => {
  const actual = await vi.importActual<typeof import('../features/community/communityExtras')>(
    '../features/community/communityExtras',
  )
  return {
    ...actual,
    communityExtras: {
      ...actual.communityExtras,
      getSettings: (...args: unknown[]) => mocks.getCommunitySettings(...args),
      searchMembers: (...args: unknown[]) => mocks.searchCommunityMembers(...args),
    },
  }
})

vi.mock('../features/memberships/membershipQueries', async () => {
  const actual = await vi.importActual<
    typeof import('../features/memberships/membershipQueries')
  >('../features/memberships/membershipQueries')
  const mutation = () => ({ mutateAsync: vi.fn(), isPending: false })
  return {
    ...actual,
    useStudioPayments: () => mocks.useStudioPayments(),
    useReverifyStudioPayment: mutation,
    useResolveStudioPayment: mutation,
    useReconcileAllStudioPayments: mutation,
  }
})

vi.mock('../features/articles/components/ArticleBody', () => ({
  default: () => <p>Article body</p>,
}))
vi.mock('../features/articles/components/ArticleConversation', () => ({
  default: () => <section>Discussion</section>,
}))
vi.mock('../features/articles/components/ArticleNavigation', () => ({
  default: () => null,
}))
vi.mock('../features/articles/components/ReadingProgress', () => ({
  default: () => null,
}))

function expectNoSeriousViolations(results: Awaited<ReturnType<typeof axe>>) {
  const blockers = results.violations.filter(
    (violation) => violation.impact === 'serious' || violation.impact === 'critical',
  )
  expect(blockers).toEqual([])
}

const axeOptions = { rules: { 'color-contrast': { enabled: false } } }

const reader: ReaderProfile = {
  id: 8,
  email: 'reader@example.test',
  displayName: 'Reader',
  username: 'reader',
  role: 'READER',
  createdAt: '2026-01-01T00:00:00Z',
  isPlatformOwner: false,
  isPublicationManager: false,
  isPrimaryOwner: false,
}

const owner: ReaderProfile = {
  ...reader,
  id: 1,
  email: 'owner@example.test',
  username: 'owner',
  displayName: 'Owner',
  isPlatformOwner: true,
  isPublicationManager: true,
  isPrimaryOwner: true,
}

function authValue(user: ReaderProfile | null): AuthContextValue {
  return {
    user,
    isLoading: false,
    authError: null,
    login: vi.fn(),
    register: vi.fn(),
    logout: vi.fn(),
    retrySession: vi.fn(),
  }
}

const emptyPage = { count: 0, next: null, previous: null, results: [] }

const articleCard = {
  id: 21,
  slug: 'public-story',
  title: 'A readable story',
  subtitle: 'A short subtitle',
  content: [{ type: 'paragraph', text: 'Article content' }],
  has_full_content_access: true,
  featured_image_url: '',
  image_caption: '',
  image_attribution: '',
  author: { id: 1, email: 'creator@example.test', role: 'CREATOR', display_name: 'Owner' },
  category: { id: 1, name: 'Essays', slug: 'essays', description: '' },
  tags: [],
  status: 'PUBLISHED',
  access_type: 'FREE',
  price: '0.00',
  currency: 'KES',
  seo_title: '',
  seo_description: '',
  published_at: '2026-01-01T12:00:00Z',
  updated_at: '2026-01-01T12:00:00Z',
  is_featured: false,
  reading_time_minutes: 1,
}

const event: PublicEventDetail = {
  id: 1,
  title: 'An evening reading',
  slug: 'an-evening-reading',
  description: 'A reading with readers.',
  coverImageUrl: '',
  venue: 'The Hall',
  location: 'Nairobi',
  deliveryMode: 'IN_PERSON',
  startAt: '2027-03-10T17:00:00Z',
  endAt: '2027-03-10T19:00:00Z',
  effectiveEndAt: '2027-03-10T19:00:00Z',
  stopSalesAtStart: false,
  salesStatus: 'ON_SALE',
  timezone: 'Africa/Nairobi',
  organizerType: 'CREATOR',
  organizerName: '',
  publishedAt: '2026-12-01T00:00:00Z',
  ticketTypes: [
    {
      id: 5,
      name: 'Standard',
      description: '',
      price: '500.00',
      currency: 'KES',
      quantityAvailable: 20,
      remainingQuantity: 10,
      salesStatus: 'ON_SALE',
      salesStartAt: null,
      salesEndAt: null,
      isActive: true,
      perOrderLimit: 10,
      createdAt: '2026-12-01T00:00:00Z',
      updatedAt: '2026-12-01T00:00:00Z',
    },
  ],
}

const shopSettings: PublicShopSettings = {
  collection_address: 'The Journal office, Nairobi',
  collection_hours: 'Mon to Fri, 9am to 5pm',
  instructions: 'Bring your collection code.',
  confirmation_time_message: 'Orders are confirmed by email.',
  delivery_enabled: false,
  delivery_fee: '0.00',
  pickup_points: [],
  delivery_areas: [],
}

const memberStatus: CommunityStatus = {
  isMember: true,
  isManager: false,
  lockReason: '',
  passExpiresAt: '2027-01-01T00:00:00Z',
  passIsComplimentary: false,
  muted: false,
  mutedUntil: null,
  removed: false,
}

function renderWithProviders(
  element: React.ReactNode,
  options: {
    user?: ReaderProfile | null
    initialEntry?: string
  } = {},
) {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false, gcTime: 0 }, mutations: { retry: false } },
  })
  return render(
    <QueryClientProvider client={queryClient}>
      <SiteSettingsContext.Provider
        value={{ ...defaultSiteSettings, googleEnabled: true, shopEnabled: true, eventsEnabled: true }}
      >
        <AuthContext.Provider value={authValue(options.user ?? null)}>
          <MemoryRouter initialEntries={[options.initialEntry ?? '/']}>
            {element}
          </MemoryRouter>
        </AuthContext.Provider>
      </SiteSettingsContext.Provider>
    </QueryClientProvider>,
  )
}

describe('Part 1 accessibility checks on remaining pages', () => {
  beforeEach(() => {
    vi.restoreAllMocks()
    mocks.useArticles.mockReturnValue({
      data: { count: 1, next: null, previous: null, results: [articleCard] },
      isLoading: false,
      isError: false,
      isFetching: false,
      refetch: vi.fn(),
    })
    mocks.useCategories.mockReturnValue({
      data: [{ id: 1, name: 'Essays', slug: 'essays', description: '' }],
    })
    mocks.useCommunityStatus.mockReturnValue({
      data: memberStatus,
      isPending: false,
      isError: false,
      refetch: vi.fn(),
    })
    mocks.useCommunityChannels.mockReturnValue({
      data: [
        { id: 1, slug: 'general', name: 'General', kind: 'general', ownerOnlyPost: false, unreadCount: 0 },
      ],
    })
    mocks.getMessages.mockResolvedValue({ results: [], pinned: [], count: 0, has_more: false })
    mocks.markRead.mockResolvedValue(undefined)
    mocks.getCommunitySettings.mockResolvedValue({
      name: 'The Community',
      tagline: 'A quiet corner for readers',
      welcome_message: '',
      emoji: '💬',
      theme_preset: 'LILAC',
      theme: { accent: '#6D4AA6', background: '#F6F2FB', surface: '#FFFFFF', text: '#2D1B45' },
    })
    mocks.searchCommunityMembers.mockResolvedValue({ results: [] })
    mocks.useStudioPayments.mockReturnValue({
      data: emptyPage,
      isLoading: false,
      isError: false,
      isFetching: false,
      refetch: vi.fn(),
    })
  })

  it('articles list page has no axe violations', async () => {
    const { container } = renderWithProviders(
      <Routes>
        <Route element={<ArticlesPage />} path="/articles" />
      </Routes>,
      { initialEntry: '/articles' },
    )
    expect(await screen.findByRole('heading', { level: 1 })).toBeInTheDocument()
    expectNoSeriousViolations(await axe(container, axeOptions))
  })

  it('paywalled article page has no axe violations', async () => {
    mocks.useArticleBySlug.mockReturnValue({
      data: { ...articleCard, access_type: 'PAID', has_full_content_access: false, price: '150.00' },
      isLoading: false,
      isError: false,
      isFetching: false,
      refetch: vi.fn(),
    })
    mocks.useArticles.mockReturnValue({ data: emptyPage, isFetching: false })
    const { container } = renderWithProviders(
      <Routes>
        <Route element={<ArticleDetailPage />} path="/articles/:slug" />
      </Routes>,
      { initialEntry: '/articles/public-story' },
    )
    expect(
      await screen.findByRole('heading', { level: 1, name: 'A readable story' }),
    ).toBeInTheDocument()
    expectNoSeriousViolations(await axe(container, axeOptions))
  })

  it('account home page has no axe violations', async () => {
    vi.spyOn(membershipApi, 'getReaderMemberships').mockResolvedValue(emptyPage)
    vi.spyOn(membershipApi, 'getReaderPurchases').mockResolvedValue(emptyPage)
    vi.spyOn(membershipApi, 'getReaderTransactions').mockResolvedValue(emptyPage)
    vi.spyOn(membershipApi, 'getReaderEntitlements').mockResolvedValue(emptyPage)
    vi.spyOn(productApi, 'getReaderProductOrders').mockResolvedValue(emptyPage)
    vi.spyOn(eventApi, 'getReaderTicketOrders').mockResolvedValue(emptyPage)
    const { container } = renderWithProviders(<ReaderAccountPage />, {
      user: reader,
      initialEntry: '/account',
    })
    expect(await screen.findByRole('heading', { name: 'Saved library' })).toBeInTheDocument()
    expectNoSeriousViolations(await axe(container, axeOptions))
  })

  it('cart page has no axe violations', async () => {
    const { container } = renderWithProviders(
      <CartContext.Provider
        value={{
          items: [
            { productId: 3, name: 'Collected essays', price: 1200, quantity: 2 },
          ],
          itemCount: 2,
          subtotal: 2400,
          drawerOpen: false,
          toast: '',
          addItem: vi.fn(),
          updateQuantity: vi.fn(),
          removeItem: vi.fn(),
          replaceItems: vi.fn(),
          clearCart: vi.fn(),
          openDrawer: vi.fn(),
          closeDrawer: vi.fn(),
          dismissToast: vi.fn(),
        }}
      >
        <CartPage />
      </CartContext.Provider>,
      { user: reader, initialEntry: '/cart' },
    )
    expect(await screen.findByRole('heading', { level: 1, name: 'Your cart' })).toBeInTheDocument()
    expectNoSeriousViolations(await axe(container, axeOptions))
  })

  it('checkout page has no axe violations', async () => {
    vi.spyOn(shopApi, 'getPublicSettings').mockResolvedValue(shopSettings)
    const cartValue = {
      items: [{ productId: 3, name: 'Collected essays', price: 1200, quantity: 2 }],
      itemCount: 2,
      subtotal: 2400,
      drawerOpen: false,
      toast: '',
      addItem: vi.fn(),
      updateQuantity: vi.fn(),
      removeItem: vi.fn(),
      replaceItems: vi.fn(),
      clearCart: vi.fn(),
      openDrawer: vi.fn(),
      closeDrawer: vi.fn(),
      dismissToast: vi.fn(),
    }
    const queryClient = new QueryClient({
      defaultOptions: { queries: { retry: false, gcTime: 0 }, mutations: { retry: false } },
    })
    const { container } = render(
      <QueryClientProvider client={queryClient}>
        <SiteSettingsContext.Provider
          value={{ ...defaultSiteSettings, shopEnabled: true, eventsEnabled: true }}
        >
          <AuthContext.Provider value={authValue(reader)}>
            <CartContext.Provider value={cartValue}>
              <MemoryRouter initialEntries={['/checkout']}>
                <Routes>
                  <Route element={<CheckoutPage />} path="/checkout" />
                </Routes>
              </MemoryRouter>
            </CartContext.Provider>
          </AuthContext.Provider>
        </SiteSettingsContext.Provider>
      </QueryClientProvider>,
    )
    expect(await screen.findByRole('heading', { name: 'Checkout' })).toBeInTheDocument()
    const results = await axe(container, axeOptions)
    const blockers = results.violations.filter(
      (violation) => violation.impact === 'serious' || violation.impact === 'critical',
    )
    expect(blockers).toEqual([])
  })

  it('event detail page has no axe violations', async () => {
    vi.spyOn(eventApi, 'getPublicEvent').mockResolvedValue(event)
    const { container } = renderWithProviders(
      <Routes>
        <Route element={<EventDetailPage />} path="/events/:slug" />
      </Routes>,
      { initialEntry: '/events/an-evening-reading' },
    )
    expect(await screen.findByText('A reading with readers.')).toBeInTheDocument()
    expectNoSeriousViolations(await axe(container, axeOptions))
  })

  it('community page has no axe violations', async () => {
    mocks.sendMessage.mockResolvedValue({})
    const { container } = renderWithProviders(<CommunityPage />, {
      user: reader,
      initialEntry: '/community',
    })
    expect(await screen.findByRole('heading', { level: 1 })).toBeInTheDocument()
    expectNoSeriousViolations(await axe(container, axeOptions))
  })

  it('Studio overview page has no axe violations', async () => {
    vi.spyOn(studioApi, 'getDashboard').mockResolvedValue({
      generatedAt: '2025-01-15T12:00:00Z',
      financialPeriod: {
        start: '2025-01-01T00:00:00Z',
        end: '2025-01-15T12:00:00Z',
        timezone: 'UTC',
        label: 'Current calendar month to date',
      },
      summary: {
        registeredReaders: 12,
        activeMemberships: 4,
        publishedArticles: 7,
        draftArticles: 2,
        promotions: 3,
        eligiblePromotions: 1,
      },
      revenue: { memberships: [], articlePurchases: [] },
      recentReaders: [],
      recentTransactions: [],
      recentCommunityActivity: [],
    })
    vi.spyOn(siteSettingsApi, 'getStudio').mockResolvedValue({
      studio_banner_url: '',
    } as never)
    const { container } = renderWithProviders(<StudioDashboardPage />, {
      user: owner,
      initialEntry: '/studio',
    })
    expect(await screen.findByRole('heading', { level: 1 })).toBeInTheDocument()
    expectNoSeriousViolations(await axe(container, axeOptions))
  })

  it('Studio payments page has no axe violations', async () => {
    const { container } = renderWithProviders(<StudioTransactionsPage />, {
      user: owner,
      initialEntry: '/studio/transactions',
    })
    expect(await screen.findByRole('heading', { level: 1, name: 'Payments' })).toBeInTheDocument()
    expectNoSeriousViolations(await axe(container, axeOptions))
  })

  it('QR scan page has no axe violations', async () => {
    const { container } = renderWithProviders(
      <Routes>
        <Route element={<StudioScanPage />} path="/studio/scan" />
      </Routes>,
      { user: owner, initialEntry: '/studio/scan' },
    )
    expect(await screen.findByRole('heading', { level: 1 })).toBeInTheDocument()
    expectNoSeriousViolations(await axe(container, axeOptions))
  })

  it('sets a unique document title per page and keeps the document language', async () => {
    const fs = require('node:fs') as typeof import('node:fs')
    const path = require('node:path') as typeof import('node:path')
    const html = fs.readFileSync(path.resolve(__dirname, '../../index.html'), 'utf8')
    expect(html).toMatch(/<html[^>]+lang="en"/)
    mocks.useArticleBySlug.mockReturnValue({
      data: { ...articleCard, access_type: 'PAID', has_full_content_access: false },
      isLoading: false,
      isError: false,
      isFetching: false,
      refetch: vi.fn(),
    })
    mocks.useArticles.mockReturnValue({ data: emptyPage, isFetching: false })
    renderWithProviders(
      <Routes>
        <Route element={<ArticleDetailPage />} path="/articles/:slug" />
      </Routes>,
      { initialEntry: '/articles/public-story' },
    )
    expect(await screen.findByRole('heading', { level: 1 })).toBeInTheDocument()
    expect(document.title).toBe('A readable story — The Journal')

    const sources = [
      'ReaderAuthPage.tsx',
      'ReaderAccountPage.tsx',
      'ForgotPasswordPage.tsx',
      'AccountActionPage.tsx',
      'ChooseUsernamePage.tsx',
      'PlaceholderPage.tsx',
    ]
    for (const file of sources) {
      const content = fs.readFileSync(path.resolve(__dirname, file), 'utf8')
      expect(content, file).toContain('usePageMeta(')
    }
    const studioLayout = fs.readFileSync(
      path.resolve(__dirname, '../layouts/StudioLayout.tsx'),
      'utf8',
    )
    expect(studioLayout).toContain(' — Studio — The Journal')
  })
})
