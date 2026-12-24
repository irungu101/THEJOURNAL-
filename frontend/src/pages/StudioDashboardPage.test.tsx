import '@testing-library/jest-dom/vitest'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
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

  it('falls back to the default studio photo as the full banner background with overlay layers', async () => {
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

    const banner = await screen.findByRole('img', { name: 'Studio banner' })
    expect(banner).toHaveClass('studio-hero-photo')
    expect(banner.getAttribute('style')).toContain('/images/owner-studio.jpg')
    expect(banner.closest('.studio-hero')).toHaveClass('is-default')
    expect(document.querySelector('.studio-hero-overlay')).toHaveAttribute('aria-hidden', 'true')
    expect(document.querySelector('.studio-hero-tint')).toHaveAttribute('aria-hidden', 'true')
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

  it('uses a custom banner image in place of the default photo with the same overlay', async () => {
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

    const banner = await screen.findByRole('img', { name: 'Studio banner' })
    expect(banner.getAttribute('style')).toContain('https://example.test/banner.jpg')
    expect(banner.closest('.studio-hero')).toHaveAttribute('data-default-banner', 'false')
    expect(document.querySelector('.studio-hero-overlay')).not.toBeNull()
    expect(document.querySelector('.studio-hero-tint')).not.toBeNull()
  })
})

describe('Studio settings Meet the writer fields', () => {
  it('loads and saves the writer name and short bio with help text', async () => {
    vi.spyOn(siteSettingsApi, 'getPublic').mockResolvedValue({
      siteName: 'The Journal',
      tagline: 'Tagline',
      eventsEnabled: true,
      shopEnabled: true,
      googleEnabled: false,
      announcement: { active: false, text: '', link: '' },
    })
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
      creator_name: 'Amina W.',
      creator_bio: '',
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
      creator_name: 'Amina W.',
      creator_bio: 'Writes about power and culture.',
      owner_notification_email: '',
      updated_at: '2025-01-01T00:00:00Z',
    })

    render(
      <MemoryRouter>
        <StudioSettingsPage />
      </MemoryRouter>,
    )
    const nameInput = await screen.findByLabelText('Writer name')
    expect(nameInput).toHaveValue('Amina W.')
    expect(screen.getByText(/Up to 600 characters/)).toBeInTheDocument()
    fireEvent.change(screen.getByLabelText(/^Short bio/), {
      target: { value: 'Writes about power and culture.' },
    })
    fireEvent.click(screen.getByRole('button', { name: 'Save settings' }))
    await waitFor(() =>
      expect(updateStudio).toHaveBeenCalledWith(
        expect.objectContaining({
          creator_name: 'Amina W.',
          creator_bio: 'Writes about power and culture.',
        }),
      ),
    )
  })
})

describe('Studio banner contrast', () => {
  const css = readFileSync(resolve(__dirname, 'StudioDashboard.css'), 'utf8')

  function hexToRgb(hex: string) {
    const value = hex.replace('#', '')
    return [
      parseInt(value.slice(0, 2), 16),
      parseInt(value.slice(2, 4), 16),
      parseInt(value.slice(4, 6), 16),
    ]
  }

  function luminance([r, g, b]: number[]) {
    const channel = (value: number) => {
      const s = value / 255
      return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4
    }
    return 0.2126 * channel(r) + 0.7152 * channel(g) + 0.0722 * channel(b)
  }

  function contrast(foreground: string, background: number[]) {
    const fg = luminance(hexToRgb(foreground))
    const bg = luminance(background)
    const lighter = Math.max(fg, bg)
    const darker = Math.min(fg, bg)
    return (lighter + 0.05) / (darker + 0.05)
  }

  // Worst case: the photo behind the overlay is pure white.
  function overlayOnWhite(alpha: number, rgb = [22, 8, 40]) {
    return rgb.map((channel) => alpha * channel + (1 - alpha) * 255)
  }

  function alphaAt(stops: Array<[number, number]>, percent: number) {
    for (let i = 1; i < stops.length; i += 1) {
      const [p0, a0] = stops[i - 1]
      const [p1, a1] = stops[i]
      if (percent <= p1) {
        const ratio = (percent - p0) / (p1 - p0)
        return a0 + (a1 - a0) * ratio
      }
    }
    return stops[stops.length - 1][1]
  }

  const desktopStops: Array<[number, number]> = [[0, 0.92], [45, 0.84], [62, 0.66], [78, 0.28], [100, 0]]
  const mobileStops: Array<[number, number]> = [
    [0, 0.94], [45, 0.90], [75, 0.82], [90, 0.62], [97, 0.28], [100, 0.12],
  ]

  it('keeps every banner text colour at 4.5:1 on desktop and phone', () => {
    const desktopAlpha = alphaAt(desktopStops, 58)
    const mobileAlpha = alphaAt(mobileStops, 83)
    for (const colour of ['#ffffff', '#f3ebff', '#f8f4ff']) {
      expect(contrast(colour, overlayOnWhite(desktopAlpha))).toBeGreaterThanOrEqual(4.5)
      expect(contrast(colour, overlayOnWhite(mobileAlpha))).toBeGreaterThanOrEqual(4.5)
    }
    // Secondary button uses its own solid dark glass background.
    expect(contrast('#ffffff', overlayOnWhite(0.78, [20, 7, 34]))).toBeGreaterThanOrEqual(4.5)
    expect(contrast('#2a1745', hexToRgb('#ffffff'))).toBeGreaterThanOrEqual(4.5)
  })

  it('ships the matching overlay stops and a theme-safe banner mask in CSS', () => {
    expect(css).toMatch(/background-position:\s*70% 25%/)
    expect(css).toMatch(/background-size:\s*cover/)
    expect(css).toMatch(/min-height:\s*300px/)
    expect(css).toMatch(/min-height:\s*240px/)
    expect(css).toMatch(/rgb\(22 8 40 \/ 92%\) 0%/)
    expect(css).toMatch(/rgb\(22 8 40 \/ 84%\) 45%/)
    expect(css).toMatch(/rgb\(22 8 40 \/ 66%\) 62%/)
    expect(css).toMatch(/rgb\(22 8 40 \/ 28%\) 78%/)
    expect(css).toMatch(/rgb\(22 8 40 \/ 0%\) 100%/)
    expect(css).toMatch(/prefers-reduced-motion/)
    // Neither theme may hide the photo or overlay.
    expect(css).not.toMatch(/\[data-theme='dark'\][^{]*\.studio-hero-(photo|overlay|tint)[^{]*\{[^}]*display:\s*none/)
  })
})
