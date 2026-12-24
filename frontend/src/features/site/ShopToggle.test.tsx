import '@testing-library/jest-dom/vitest'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, describe, expect, it, vi } from 'vitest'
import SiteFooter from '../../components/common/SiteFooter'
import SiteHeader from '../../components/common/SiteHeader'
import StudioSettingsPage from '../../pages/StudioSettingsPage'
import { AuthContext } from '../auth/auth-context'
import type { AuthContextValue } from '../auth/authTypes'
import { defaultSiteSettings, siteSettingsApi } from './siteSettingsApi'
import type { PublicSiteSettings, StudioSiteSettings } from './siteSettingsApi'
import { SiteSettingsContext } from './SiteSettingsContext'

const authValue: AuthContextValue = {
  user: null,
  isLoading: false,
  authError: null,
  login: vi.fn(),
  register: vi.fn(),
  logout: vi.fn(),
  retrySession: vi.fn(),
}

function renderPublic(ui: React.ReactNode, settings: PublicSiteSettings) {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false, gcTime: 0 } },
  })
  return render(
    <QueryClientProvider client={queryClient}>
      <AuthContext.Provider value={authValue}>
        <SiteSettingsContext.Provider value={settings}>
          <MemoryRouter>{ui}</MemoryRouter>
        </SiteSettingsContext.Provider>
      </AuthContext.Provider>
    </QueryClientProvider>,
  )
}

afterEach(() => {
  vi.restoreAllMocks()
})

describe('shop and events toggles hide all public entry points', () => {
  const off: PublicSiteSettings = {
    ...defaultSiteSettings,
    shopEnabled: false,
    eventsEnabled: false,
  }

  it('hides shop and events links in the header, mobile menu, footer and search', () => {
    renderPublic(
      <>
        <SiteHeader />
        <SiteFooter />
      </>,
      off,
    )
    expect(screen.queryByRole('link', { name: 'Shop' })).toBeNull()
    expect(screen.queryByRole('link', { name: 'Events' })).toBeNull()
    expect(document.querySelector('a[href="/products"]')).toBeNull()
    expect(document.querySelector('a[href="/events"]')).toBeNull()

    fireEvent.click(screen.getByRole('button', { name: /open navigation menu/i }))
    const mobileNav = screen.getByRole('navigation', { name: 'Mobile navigation' })
    expect(mobileNav).not.toHaveTextContent('Shop')
    expect(mobileNav).not.toHaveTextContent('Events')
    expect(mobileNav).not.toHaveTextContent('Shop')
    expect(mobileNav.querySelector('a[href="/products"]')).toBeNull()
    expect(mobileNav.querySelector('a[href="/events"]')).toBeNull()

    fireEvent.click(screen.getByRole('button', { name: /search articles/i }))
    const search = screen.getByRole('search')
    expect(search).not.toHaveTextContent('Shop')
    expect(search).not.toHaveTextContent('Events')
  })

  it('shows shop and events links only when enabled', () => {
    renderPublic(<SiteHeader />, { ...defaultSiteSettings, shopEnabled: true, eventsEnabled: true })
    const nav = screen.getByRole('navigation', { name: 'Main navigation' })
    expect(nav).toHaveTextContent('Shop')
    expect(nav).toHaveTextContent('Events')
  })

  it('shows the live public flags and saved notice in Studio settings', async () => {
    const studio: StudioSiteSettings = {
      site_name: 'The Journal',
      tagline: 'A space for the in-between',
      events_enabled: true,
      shop_enabled: true,
      announcement_text: '',
      announcement_link: '',
      announcement_enabled: false,
      announcement_end_at: null,
      studio_banner_url: '',
      owner_notification_email: '',
      updated_at: '2026-12-01T00:00:00Z',
    }
    vi.spyOn(siteSettingsApi, 'getStudio').mockResolvedValue(studio)
    const getPublic = vi
      .spyOn(siteSettingsApi, 'getPublic')
      .mockResolvedValue({ ...defaultSiteSettings, shopEnabled: true, eventsEnabled: true })
    vi.spyOn(siteSettingsApi, 'updateStudio').mockImplementation(async (data) => {
      const updated = { ...studio, ...data }
      getPublic.mockResolvedValue({
        ...defaultSiteSettings,
        shopEnabled: Boolean(updated.shop_enabled),
        eventsEnabled: Boolean(updated.events_enabled),
      })
      return updated
    })

    render(
      <MemoryRouter>
        <StudioSettingsPage />
      </MemoryRouter>,
    )

    expect(await screen.findByText('Public site right now: Shop is ON')).toBeInTheDocument()
    const shopSwitch = screen.getByRole('checkbox', { name: /^Shop/ })
    fireEvent.click(shopSwitch)
    fireEvent.click(screen.getByRole('button', { name: /save settings/i }))

    expect(
      await screen.findByText('Saved. The public site now hides the shop.'),
    ).toBeInTheDocument()
    await waitFor(() =>
      expect(screen.getByText('Public site right now: Shop is OFF')).toBeInTheDocument(),
    )
  })
})
