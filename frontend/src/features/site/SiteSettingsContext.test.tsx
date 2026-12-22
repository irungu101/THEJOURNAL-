import '@testing-library/jest-dom/vitest'
import { act, render, screen, waitFor } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { defaultSiteSettings, siteSettingsApi } from './siteSettingsApi'
import type { PublicSiteSettings } from './siteSettingsApi'
import { SiteSettingsContext, SiteSettingsProvider, resetSiteSettingsCacheForTests, useSiteSettings } from './SiteSettingsContext'

function Probe() {
  const settings = useSiteSettings()
  return (
    <div>
      <span data-testid="shop">{settings.shopEnabled ? 'shop-on' : 'shop-off'}</span>
      <span data-testid="events">{settings.eventsEnabled ? 'events-on' : 'events-off'}</span>
    </div>
  )
}

afterEach(() => {
  vi.restoreAllMocks()
  resetSiteSettingsCacheForTests()
})

describe('SiteSettingsProvider', () => {
  it('fetches on mount even when a recent cache exists and refetches on window focus', async () => {
    const getPublic = vi
      .spyOn(siteSettingsApi, 'getPublic')
      .mockResolvedValueOnce({ ...defaultSiteSettings, shopEnabled: false })
    const { unmount } = render(
      <SiteSettingsProvider>
        <Probe />
      </SiteSettingsProvider>,
    )
    await waitFor(() => expect(screen.getByTestId('shop')).toHaveTextContent('shop-off'))
    expect(getPublic).toHaveBeenCalledTimes(1)
    unmount()

    // A new page load inside the short cache window still refetches.
    getPublic.mockResolvedValueOnce({ ...defaultSiteSettings, shopEnabled: true })
    const second = render(
      <SiteSettingsProvider>
        <Probe />
      </SiteSettingsProvider>,
    )
    await waitFor(() => expect(getPublic).toHaveBeenCalledTimes(2))
    await waitFor(() => expect(screen.getByTestId('shop')).toHaveTextContent('shop-on'))

    // Window focus refetches and picks up a toggle switched off in Studio.
    getPublic.mockResolvedValueOnce({
      ...defaultSiteSettings,
      shopEnabled: false,
      eventsEnabled: false,
    } satisfies PublicSiteSettings)
    await act(async () => {
      window.dispatchEvent(new Event('focus'))
    })
    await waitFor(() => expect(screen.getByTestId('shop')).toHaveTextContent('shop-off'))
    expect(screen.getByTestId('events')).toHaveTextContent('events-off')
    expect(getPublic).toHaveBeenCalledTimes(3)
    second.unmount()
  })

  it('keeps the last known settings when a refresh fails', async () => {
    vi.spyOn(siteSettingsApi, 'getPublic')
      .mockResolvedValueOnce({ ...defaultSiteSettings, eventsEnabled: false })
      .mockRejectedValueOnce(new Error('offline'))
    render(
      <SiteSettingsProvider>
        <Probe />
      </SiteSettingsProvider>,
    )
    await waitFor(() => expect(screen.getByTestId('events')).toHaveTextContent('events-off'))
    await act(async () => {
      window.dispatchEvent(new Event('focus'))
    })
    expect(screen.getByTestId('events')).toHaveTextContent('events-off')
  })

  it('provides the closed defaults to consumers outside a provider', () => {
    render(
      <SiteSettingsContext.Provider value={{ ...defaultSiteSettings, shopEnabled: false, eventsEnabled: false }}>
        <Probe />
      </SiteSettingsContext.Provider>,
    )
    expect(screen.getByTestId('shop')).toHaveTextContent('shop-off')
  })
})
