import '@testing-library/jest-dom/vitest'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { fireEvent, render, screen } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, describe, expect, it, vi } from 'vitest'
import AnnouncementBanner from '../../components/common/AnnouncementBanner'
import SiteHeader from '../../components/common/SiteHeader'
import EventsPage from '../../pages/EventsPage'
import { AuthContext } from '../auth/auth-context'
import type { AuthContextValue } from '../auth/authTypes'
import { eventApi } from '../events/eventApi'
import { defaultSiteSettings } from './siteSettingsApi'
import type { PublicSiteSettings } from './siteSettingsApi'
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

function renderWithSettings(ui: React.ReactNode, settings: PublicSiteSettings) {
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

describe('site settings and feature toggles', () => {
  it('hides Events and Shop links plus homepage links when switched off', () => {
    renderWithSettings(<SiteHeader />, {
      ...defaultSiteSettings,
      eventsEnabled: false,
      shopEnabled: false,
    })
    const mainNav = screen.getByRole('navigation', { name: 'Main navigation' })
    expect(mainNav).not.toHaveTextContent('Events')
    expect(mainNav).not.toHaveTextContent('Shop')
    expect(mainNav).toHaveTextContent('Articles')
  })

  it('shows a friendly pause page for events when switched off', () => {
    const getEvents = vi.spyOn(eventApi, 'getPublicEvents')
    renderWithSettings(
      <EventsPage />,
      { ...defaultSiteSettings, eventsEnabled: false },
    )
    expect(
      screen.getByRole('heading', { name: 'Events are taking a break.' }),
    ).toBeInTheDocument()
    expect(screen.getByRole('link', { name: /return home/i })).toHaveAttribute('href', '/')
    expect(getEvents).not.toHaveBeenCalled()
  })

  it('shows an empty state when events are on but none are upcoming', async () => {
    vi.spyOn(eventApi, 'getPublicEvents').mockResolvedValue({
      count: 0,
      next: null,
      previous: null,
      results: [],
    })
    renderWithSettings(<EventsPage />, defaultSiteSettings)
    expect(await screen.findByText(/There are no upcoming events right now/i)).toBeInTheDocument()
  })

  it('renders the announcement banner and dismisses it per visitor', () => {
    const settings: PublicSiteSettings = {
      ...defaultSiteSettings,
      announcement: { active: true, text: 'New essay out now', link: '/articles' },
    }
    renderWithSettings(<AnnouncementBanner />, settings)
    expect(screen.getByText('New essay out now')).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Learn more' })).toHaveAttribute(
      'href',
      '/articles',
    )
    fireEvent.click(screen.getByRole('button', { name: 'Dismiss announcement' }))
    expect(screen.queryByText('New essay out now')).toBeNull()
  })
})
