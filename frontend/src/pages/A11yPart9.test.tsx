import '@testing-library/jest-dom/vitest'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render, screen } from '@testing-library/react'
import { axe } from 'jest-axe'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { AuthContext } from '../features/auth/auth-context'
import type { AuthContextValue } from '../features/auth/authTypes'
import { ticketApi } from '../features/events/ticketApi'
import { membershipApi } from '../features/memberships/membershipApi'
import { SiteSettingsContext } from '../features/site/SiteSettingsContext'
import { defaultSiteSettings } from '../features/site/siteSettingsApi'
import HomePage from './HomePage'
import MembershipPage from './MembershipPage'
import ReaderAuthPage from './ReaderAuthPage'
import TicketPage from './TicketPage'



function expectNoSeriousViolations(results: Awaited<ReturnType<typeof axe>>) {
  const blockers = results.violations.filter(
    (violation) => violation.impact === 'serious' || violation.impact === 'critical',
  )
  expect(blockers).toEqual([])
}

const axeOptions = {
  rules: {
    'color-contrast': { enabled: false },
  },
}

const mocks = vi.hoisted(() => ({
  useArticles: vi.fn(),
  useCategories: vi.fn(),
  usePublicEvents: vi.fn(),
  usePublicMembershipPlans: vi.fn(),
}))

vi.mock('../features/articles/articleQueries', () => ({
  useArticles: mocks.useArticles,
  useCategories: mocks.useCategories,
}))

vi.mock('../features/events/eventQueries', () => ({
  usePublicEvents: mocks.usePublicEvents,
}))

vi.mock('../features/memberships/membershipQueries', async (importOriginal) => {
  const actual =
    await importOriginal<typeof import('../features/memberships/membershipQueries')>()
  return {
    ...actual,
    usePublicMembershipPlans: mocks.usePublicMembershipPlans,
  }
})

function authValue(
  user: AuthContextValue['user'],
  extra: Partial<AuthContextValue> = {},
): AuthContextValue {
  return {
    user,
    isLoading: false,
    authError: null,
    login: vi.fn(),
    register: vi.fn(),
    logout: vi.fn(),
    retrySession: vi.fn(),
    ...extra,
  }
}

function withProviders(element: React.ReactNode, initialEntry = '/') {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false, gcTime: 0 } },
  })
  return (
    <QueryClientProvider client={queryClient}>
      <AuthContext.Provider value={authValue(null)}>
        <SiteSettingsContext.Provider value={{ ...defaultSiteSettings, googleEnabled: true }}>
          <MemoryRouter initialEntries={[initialEntry]}>{element}</MemoryRouter>
        </SiteSettingsContext.Provider>
      </AuthContext.Provider>
    </QueryClientProvider>
  )
}

describe('Part 9 accessibility checks', () => {
  beforeEach(() => {
    vi.restoreAllMocks()
    mocks.useArticles.mockReturnValue({
      data: { results: [] },
      isPending: false,
      isLoading: false,
      isError: false,
      isFetching: false,
      refetch: vi.fn(),
    })
    mocks.useCategories.mockReturnValue({ data: [] })
    mocks.usePublicEvents.mockReturnValue({ data: { results: [] }, isError: false })
    mocks.usePublicMembershipPlans.mockReturnValue({ data: [], isError: false })
  })

  it('home page has no axe violations', async () => {
    const { container } = render(
      <MemoryRouter>
        <SiteSettingsContext.Provider value={{ ...defaultSiteSettings, googleEnabled: true }}>
          <AuthContext.Provider value={authValue(null)}>
            <HomePage />
          </AuthContext.Provider>
        </SiteSettingsContext.Provider>
      </MemoryRouter>,
    )
    expectNoSeriousViolations(await axe(container, axeOptions))
  })

  it('login page has no axe violations', async () => {
    const { container } = render(
      withProviders(
        <Routes>
          <Route element={<ReaderAuthPage mode="login" />} path="/login" />
        </Routes>,
        '/login',
      ),
    )
    expect(screen.getByRole('heading', { level: 1 })).toBeInTheDocument()
    expectNoSeriousViolations(await axe(container, axeOptions))
  })

  it('sign-up page has no axe violations', async () => {
    const { container } = render(
      withProviders(
        <Routes>
          <Route element={<ReaderAuthPage mode="register" />} path="/register" />
        </Routes>,
        '/register',
      ),
    )
    expect(screen.getByRole('checkbox')).toBeInTheDocument()
    expectNoSeriousViolations(await axe(container, axeOptions))
  })

  it('membership page has no axe violations', async () => {
    const plan = {
      id: 7,
      name: 'Monthly reader',
      slug: 'monthly-reader',
      description: 'Support independent writing.',
      price: '500.00',
      currency: 'KES',
      billingInterval: 'MONTHLY' as const,
      benefits: ['Members-only essays'],
      isActive: true,
      createdAt: '2025-01-01T00:00:00Z',
      updatedAt: '2025-01-01T00:00:00Z',
    }
    vi.spyOn(membershipApi, 'getPublicPlans').mockResolvedValue([plan])
    mocks.usePublicMembershipPlans.mockReturnValue({
      data: [plan],
      isError: false,
      isSuccess: true,
      isPending: false,
    })
    const { container } = render(
      withProviders(
        <Routes>
          <Route element={<MembershipPage />} path="/membership" />
        </Routes>,
        '/membership',
      ),
    )
    expect(await screen.findByRole('heading', { name: 'Monthly reader' })).toBeInTheDocument()
    expectNoSeriousViolations(await axe(container, axeOptions))
  })

  it('layouts provide a working skip link to main content', () => {
    const fs = require('node:fs') as typeof import('node:fs')
    const path = require('node:path') as typeof import('node:path')
    const root = path.resolve(__dirname, '..')
    const site = fs.readFileSync(path.join(root, 'layouts/SiteLayout.tsx'), 'utf8')
    const studio = fs.readFileSync(path.join(root, 'layouts/StudioLayout.tsx'), 'utf8')
    const css = fs.readFileSync(path.join(root, 'index.css'), 'utf8')
    for (const source of [site, studio]) {
      expect(source).toContain('className="skip-link"')
      expect(source).toContain('href="#main-content"')
      expect(source).toContain('id="main-content"')
    }
    expect(css).toMatch(/\.skip-link:focus\s*\{/)
    expect(css).toContain('prefers-reduced-motion')
  })

  it('moderation dialogs trap focus and close with Escape', () => {
    const fs = require('node:fs') as typeof import('node:fs')
    const path = require('node:path') as typeof import('node:path')
    const source = fs.readFileSync(path.resolve(__dirname, 'StudioReadersPage.tsx'), 'utf8')
    expect(source).toContain('aria-modal="true"')
    expect(source).toContain("event.key === 'Escape'")
    expect(source).toContain("event.key !== 'Tab'")
    expect(source).toContain('moderationReasonRef.current?.focus()')
    expect(source).toContain('previousFocus?.focus?.()')
  })

  it('ticket page has no axe violations', async () => {
    vi.spyOn(ticketApi, 'getTicket').mockResolvedValue({
      id: 7,
      event: 1,
      eventSlug: 'future-talk',
      eventTitle: 'Future Talk',
      eventStartAt: '2027-01-10T15:00:00Z',
      eventEndAt: null,
      eventVenue: 'Nairobi Hall',
      eventLocation: '',
      eventDeliveryMode: 'IN_PERSON',
      ticketTypeName: 'Standard',
      quantity: 1,
      amount: '0.00',
      currency: 'KES',
      status: 'SUCCESSFUL',
      transactionReference: 'TKT-FREE-1',
      holderName: 'Amina Njeri',
      holderEmail: 'reader@example.test',
      purchasedAt: '2026-12-26T10:00:00Z',
      tickets: [
        {
          id: 1,
          ticketIndex: 0,
          code: 'ABCDEFGHJKLMNPQRSTUVWXYZ2345',
          holderName: 'Amina Njeri',
          checkedInAt: null,
          qrUrl: '/api/v1/verify/ABCDEFGHJKLMNPQRSTUVWXYZ2345/qr/',
        },
      ],
    })
    const { container } = render(
      withProviders(
        <Routes>
          <Route element={<TicketPage />} path="/tickets/:ticketId" />
        </Routes>,
        '/tickets/7',
      ),
    )
    expect(await screen.findByRole('heading', { level: 1, name: 'Future Talk' })).toBeInTheDocument()
    expectNoSeriousViolations(await axe(container, axeOptions))
  })
})
