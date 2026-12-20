import { createContext, useContext, useEffect, useMemo, useState } from 'react'
import type { ReactNode } from 'react'
import { defaultSiteSettings, siteSettingsApi } from './siteSettingsApi'
import type { PublicSiteSettings } from './siteSettingsApi'

export const SiteSettingsContext = createContext<PublicSiteSettings>(defaultSiteSettings)

let cachedSettings: { value: PublicSiteSettings; fetchedAt: number } | null = null
const CACHE_MS = 30_000

export function SiteSettingsProvider({ children }: { children: ReactNode }) {
  const [settings, setSettings] = useState<PublicSiteSettings>(
    () => (cachedSettings && Date.now() - cachedSettings.fetchedAt < CACHE_MS
      ? cachedSettings.value
      : defaultSiteSettings),
  )

  useEffect(() => {
    if (cachedSettings && Date.now() - cachedSettings.fetchedAt < CACHE_MS) return
    let active = true
    siteSettingsApi
      .getPublic()
      .then((value) => {
        cachedSettings = { value, fetchedAt: Date.now() }
        if (active) setSettings(value)
      })
      .catch(() => {
        // Keep safe defaults: events and shop stay visible if the API is slow.
      })
    return () => {
      active = false
    }
  }, [])

  const value = useMemo(() => settings, [settings])
  return <SiteSettingsContext.Provider value={value}>{children}</SiteSettingsContext.Provider>
}

export function useSiteSettings(): PublicSiteSettings {
  return useContext(SiteSettingsContext)
}

export function resetSiteSettingsCacheForTests() {
  cachedSettings = null
}
