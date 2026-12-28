import '@testing-library/jest-dom/vitest'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { fireEvent, render, screen, within } from '@testing-library/react'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { AuthContext } from '../features/auth/auth-context'
import type { AuthContextValue } from '../features/auth/authTypes'
import { siteSettingsApi } from '../features/site/siteSettingsApi'
import { studioApi } from '../features/studio/studioApi'
import { communityApi } from '../features/community/communityApi'
import StudioLayout from '../layouts/StudioLayout'
import StudioDashboardPage from './StudioDashboardPage'

const owner: AuthContextValue = {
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

const dashboard = {
  generatedAt: '2026-12-27T12:00:00Z',
  financialPeriod: {
    start: '2026-12-01T00:00:00Z',
    end: '2026-12-27T12:00:00Z',
    timezone: 'UTC',
    label: 'Current calendar month to date',
  },
  summary: {
    registeredReaders: 12,
    activeMemberships: 4,
    publishedArticles: 3,
    draftArticles: 1,
    promotions: 1,
    eligiblePromotions: 1,
  },
  revenue: { memberships: [], articlePurchases: [] },
  summaryExtra: {
    scheduledArticles: 1,
    pendingPayments: 2,
    openCommunityReports: 1,
    upcomingEvents: 2,
    newReadersThisMonth: 3,
    revenueToday: '1500',
    ordersToPrepare: 4,
    unreadMessages: 6,
    lowStockCount: 2,
    eventsThisWeek: [
      {
        id: 9,
        title: 'Poetry Night',
        slug: 'poetry-night',
        startAt: '2026-12-28T17:00:00Z',
        ticketsSold: 15,
      },
    ],
    hasMembershipPlans: true,
    hasProducts: true,
    hasEvents: true,
  },
  recentReaders: [],
  recentTransactions: [],
  recentCommunityActivity: [],
}

function renderWithProviders(element: React.ReactNode, entry = '/studio') {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false, gcTime: 0 } },
  })
  return render(
    <AuthContext.Provider value={owner}>
      <QueryClientProvider client={queryClient}>
        <MemoryRouter initialEntries={[entry]}>{element}</MemoryRouter>
      </QueryClientProvider>
    </AuthContext.Provider>,
  )
}

afterEach(() => {
  vi.restoreAllMocks()
})

describe('Part 9 streamlined Studio', () => {
  it('groups the sidebar, shows badges and collapses a group', async () => {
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
      updated_at: '2026-01-01T00:00:00Z',
    })
    vi.spyOn(studioApi, 'getDashboard').mockResolvedValue(dashboard)
    vi.spyOn(communityApi, 'getOwnerInbox').mockResolvedValue([])
    vi.spyOn(communityApi, 'getChannels').mockResolvedValue([])

    renderWithProviders(
      <Routes>
        <Route element={<StudioLayout />} path="/studio">
          <Route element={<div>section</div>} path="shop/orders" />
        </Route>
      </Routes>,
      '/studio/shop/orders',
    )

    const sidebar = await screen.findByRole('navigation', { name: 'Studio sections' })
    for (const group of [
      'Overview',
      'Writing',
      'Shop',
      'Events',
      'Community',
      'People',
      'Money',
      'Settings',
    ]) {
      expect(screen.getByRole('button', { name: group })).toHaveAttribute('aria-expanded', 'true')
    }
    expect(screen.queryByRole('link', { name: 'Demo checklist' })).not.toBeInTheDocument()
    expect(await screen.findByLabelText('4 orders to do')).toHaveTextContent('4')
    expect(await screen.findByLabelText('2 payments needing attention')).toHaveTextContent('2')
    expect(await screen.findByLabelText('1 open reports')).toHaveTextContent('1')
    expect(within(sidebar).getByRole('link', { name: 'Pickup and delivery' })).toBeInTheDocument()
    expect(within(sidebar).getByRole('link', { name: /Payments/ })).toHaveAttribute('href', '/studio/transactions')
    expect(within(sidebar).getByRole('link', { name: 'Security' })).toHaveAttribute('href', '/studio/security')
    expect(within(sidebar).getByRole('link', { name: 'Team' })).toHaveAttribute('href', '/studio/team')

    fireEvent.click(screen.getByRole('button', { name: 'Shop' }))
    expect(screen.getByRole('button', { name: 'Shop' })).toHaveAttribute('aria-expanded', 'false')
    expect(sidebar).toBeInTheDocument()
  })

  it('shows the what-needs-you board with working links and quick actions', async () => {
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
      updated_at: '2026-01-01T00:00:00Z',
    })
    vi.spyOn(studioApi, 'getDashboard').mockResolvedValue(dashboard)

    renderWithProviders(<StudioDashboardPage />)

    expect(await screen.findByRole('heading', { name: 'What needs you today' })).toBeInTheDocument()
    expect(screen.getByRole('link', { name: /Orders to prepare/ })).toHaveAttribute('href', '/studio/shop/orders')
    expect(screen.getByRole('link', { name: /Payments needing attention/ })).toHaveAttribute('href', '/studio/transactions')
    expect(screen.getByRole('link', { name: /Unread messages/ })).toHaveAttribute('href', '/studio/community')
    expect(screen.getByRole('link', { name: /Events this week/ })).toHaveAttribute('href', '/studio/events')
    expect(screen.getByRole('link', { name: /Low stock/ })).toHaveAttribute('href', '/studio/products')
    expect(screen.getByText(/Poetry Night · 15 sold/)).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Write an article' })).toHaveAttribute('href', '/studio/articles/new')
    expect(screen.getByRole('link', { name: 'Add a product' })).toHaveAttribute('href', '/studio/products/new')
    expect(screen.getByRole('link', { name: 'Create an event' })).toHaveAttribute('href', '/studio/events/new')
    expect(screen.getByRole('link', { name: 'Open scanner' })).toHaveAttribute('href', '/studio/scan')
  })

  it('removes the demo checklist route and redirects it to Overview', async () => {
    const fs = await import('node:fs')
    const path = await import('node:path')
    const app = fs.readFileSync(path.resolve(__dirname, '../App.tsx'), 'utf8')
    expect(app).toContain('<Route element={<Navigate replace to="/studio" />} path="demo" />')
    expect(app).not.toContain('DemoChecklistPage')
    const layout = fs.readFileSync(path.resolve(__dirname, '../layouts/StudioLayout.tsx'), 'utf8')
    expect(layout).not.toContain('Demo checklist')
    expect(layout).toContain('navigationGroups')
    expect(layout).toContain('aria-expanded')
  })
})
