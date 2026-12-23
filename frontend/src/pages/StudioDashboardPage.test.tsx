import '@testing-library/jest-dom/vitest'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { AuthContext } from '../features/auth/auth-context'
import type { AuthContextValue } from '../features/auth/authTypes'
import { siteSettingsApi } from '../features/site/siteSettingsApi'
import { studioApi } from '../features/studio/studioApi'
import StudioDashboardPage from './StudioDashboardPage'
import StudioSettingsPage from './StudioSettingsPage'

const authValue: AuthContextValue = {
  user: {
    id: 1,
    displayName: 'Amina',
    email: 'amina@example.test',
    role: 'CREATOR',
    createdAt: '2025-01-01T00:00:00Z',
    isPlatformOwner: true,
    isPublicationManager: true,
    isPrimaryOwner: true,
  },
  isLoading: false,
  authError: null,
  login: vi.fn(),
  register: vi.fn(),
  logout: vi.fn(),
  retrySession: vi.fn(),
}

function renderDashboard() {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false, gcTime: 0 } },
  })
  return render(
    <AuthContext.Provider value={authValue}>
      <QueryClientProvider client={queryClient}>
        <MemoryRouter>
          <StudioDashboardPage />
        </MemoryRouter>
      </QueryClientProvider>
    </AuthContext.Provider>,
  )
}

afterEach(() => {
  vi.restoreAllMocks()
})

describe('Studio overview hero and getting started', () => {
  it('shows the greeting, today summary, actions and checklist from real data', async () => {
    vi.spyOn(siteSettingsApi, 'getStudio').mockResolvedValue({
      site_name: 'The Journal',
      tagline: 'Tagline',
      events_enabled: true,
      shop_enabled: true,
      announcement_text: '',
      announcement_link: '',
      announcement_enabled: false,
      announcement_end_at: null,
      studio_banner_url: '',
      owner_notification_email: '',
      updated_at: '2025-01-01T00:00:00Z',
    })
    vi.spyOn(studioApi, 'getDashboard').mockResolvedValue({
      generatedAt: '2025-01-15T12:00:00Z',
      financialPeriod: {
        start: '2025-01-01T00:00:00Z',
        end: '2025-01-15T12:00:00Z',
        timezone: 'UTC',
        label: 'Current calendar month to date',
      },
      summary: {
        registeredReaders: 0,
        activeMemberships: 0,
        publishedArticles: 1,
        draftArticles: 0,
        promotions: 0,
        eligiblePromotions: 0,
      },
      revenue: { memberships: [], articlePurchases: [] },
      summaryExtra: {
        scheduledArticles: 0,
        pendingPayments: 0,
        openCommunityReports: 1,
        upcomingEvents: 0,
        newReadersThisMonth: 0,
        revenueToday: '1500',
        ordersToPrepare: 2,
        hasMembershipPlans: true,
        hasProducts: false,
        hasEvents: false,
      },
      recentReaders: [],
      recentTransactions: [],
      recentCommunityActivity: [],
    })

    renderDashboard()

    const heading = await screen.findByRole('heading', { level: 1 })
    expect(heading.textContent).toMatch(/Good (morning|afternoon|evening), Amina/)
    expect(await screen.findByText(/Today: KES 1,500 earned, 2 orders to prepare, 1 report to review/)).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Write an article' })).toHaveAttribute('href', '/studio/articles/new')
    expect(screen.getByRole('link', { name: 'Add a product' })).toHaveAttribute('href', '/studio/products/new')

    // One earnings figure on the overview, in the hero and in the Today group.
    const earningsLinks = screen.getAllByRole('link', { name: /Today’s earnings/ })
    expect(earningsLinks).toHaveLength(1)
    expect(earningsLinks[0]).toHaveAttribute('href', '/studio/finance')
    expect(earningsLinks[0]).toHaveTextContent('KES 1,500')
    expect(screen.queryByText('Revenue today')).not.toBeInTheDocument()

    // Grouped labelled rows with clear names and links.
    expect(screen.getByRole('heading', { name: 'Today' })).toBeInTheDocument()
    expect(screen.getByRole('heading', { name: 'Audience' })).toBeInTheDocument()
    expect(screen.getByRole('heading', { name: 'Content' })).toBeInTheDocument()
    expect(screen.getByRole('link', { name: /Scheduled articles/ })).toHaveAttribute('href', '/studio/articles')
    expect(screen.getByRole('link', { name: /Upcoming events/ })).toHaveAttribute('href', '/studio/events')
    expect(screen.getByRole('link', { name: /Orders to prepare/ })).toHaveAttribute('href', '/studio/shop/orders')

    expect(await screen.findByRole('heading', { name: 'Getting started' })).toBeInTheDocument()
    expect(screen.getByText('2 of 5 done')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Dismiss' }))
    expect(screen.queryByRole('heading', { name: 'Getting started' })).not.toBeInTheDocument()
  })

  it('falls back to the default studio photo when no custom banner is set', async () => {
    vi.spyOn(siteSettingsApi, 'getStudio').mockResolvedValue({
      site_name: 'The Journal',
      tagline: 'Tagline',
      events_enabled: true,
      shop_enabled: true,
      announcement_text: '',
      announcement_link: '',
      announcement_enabled: false,
      announcement_end_at: null,
      studio_banner_url: '',
      owner_notification_email: '',
      updated_at: '2025-01-01T00:00:00Z',
    })
    vi.spyOn(studioApi, 'getDashboard').mockRejectedValue(new Error('offline'))

    renderDashboard()

    const image = await screen.findByAltText('Studio banner')
    expect(image).toHaveAttribute('src', '/images/owner-studio.jpg')
    expect(image).toHaveClass('is-default')
  })

  it('resets a custom banner to the default from Settings', async () => {
    vi.spyOn(siteSettingsApi, 'getStudio').mockResolvedValue({
      site_name: 'The Journal',
      tagline: 'Tagline',
      events_enabled: true,
      shop_enabled: true,
      announcement_text: '',
      announcement_link: '',
      announcement_enabled: false,
      announcement_end_at: null,
      studio_banner_url: 'https://example.test/banner.jpg',
      owner_notification_email: '',
      updated_at: '2025-01-01T00:00:00Z',
    })
    const updateStudio = vi.spyOn(siteSettingsApi, 'updateStudio').mockResolvedValue({
      site_name: 'The Journal',
      tagline: 'Tagline',
      events_enabled: true,
      shop_enabled: true,
      announcement_text: '',
      announcement_link: '',
      announcement_enabled: false,
      announcement_end_at: null,
      studio_banner_url: '',
      owner_notification_email: '',
      updated_at: '2025-01-01T00:00:00Z',
    })

    render(
      <MemoryRouter>
        <StudioSettingsPage />
      </MemoryRouter>,
    )
    fireEvent.click(await screen.findByRole('button', { name: 'Reset to default' }))
    fireEvent.click(screen.getByRole('button', { name: 'Save settings' }))
    await waitFor(() =>
      expect(updateStudio).toHaveBeenCalledWith(
        expect.objectContaining({ studio_banner_url: '' }),
      ),
    )
  })

  it('uses a banner image with alt text when one is set', async () => {
    vi.spyOn(siteSettingsApi, 'getStudio').mockResolvedValue({
      site_name: 'The Journal',
      tagline: 'Tagline',
      events_enabled: true,
      shop_enabled: true,
      announcement_text: '',
      announcement_link: '',
      announcement_enabled: false,
      announcement_end_at: null,
      studio_banner_url: 'https://example.test/banner.jpg',
      owner_notification_email: '',
      updated_at: '2025-01-01T00:00:00Z',
    })
    vi.spyOn(studioApi, 'getDashboard').mockRejectedValue(new Error('offline'))

    renderDashboard()

    const image = await screen.findByAltText('Studio banner')
    expect(image).toHaveAttribute('src', 'https://example.test/banner.jpg')
    expect(image).toHaveAttribute('loading', 'lazy')
  })
})
