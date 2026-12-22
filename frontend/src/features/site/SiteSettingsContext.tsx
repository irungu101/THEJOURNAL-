import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react'
import type { ReactNode } from 'react'
import { defaultSiteSettings, siteSettingsApi } from './siteSettingsApi'
import type { PublicSiteSettings } from './siteSettingsApi'

export const SiteSettingsContext = createContext<PublicSiteSettings>(defaultSiteSettings)

// Short stale-while-revalidate window only. The public settings endpoint is
// served with Cache-Control: no-store and we always refetch on page load and
// on window focus, so toggles switch off within seconds.
let cachedSettings: { value: PublicSiteSettings; fetchedAt: number } | null = null
const CACHE_MS = 3_000

export function SiteSettingsProvider({ children }: { children: ReactNode }) {
  const [settings, setSettings] = useState<PublicSiteSettings>(
    () =>
      cachedSettings && Date.now() - cachedSettings.fetchedAt < CACHE_MS
        ? cachedSettings.value
        : defaultSiteSettings,
  )
  const mountedRef = useRef(true)

  const refresh = useCallback(() => {
    if (typeof document !== 'undefined' && document.visibilityState !== 'visible') return
    siteSettingsApi
      .getPublic()
      .then((value) => {
        cachedSettings = { value, fetchedAt: Date.now() }
        if (mountedRef.current) setSettings(value)
      })
      .catch(() => {
        // Keep the last known settings; the next focus or page load retries.
      })
  }, [])

  useEffect(() => {
    mountedRef.current = true
    // Always refetch on every page load (even when a recent cache exists).
    refresh()
    const onFocus = () => refresh()
    const onVisibility = () => {
      if (document.visibilityState === 'visible') refresh()
    }
    window.addEventListener('focus', onFocus)
    document.addEventListener('visibilitychange', onVisibility)
    return () => {
      mountedRef.current = false
      window.removeEventListener('focus', onFocus)
      document.removeEventListener('visibilitychange', onVisibility)
    }
  }, [refresh])

  const value = useMemo(() => settings, [settings])
  return <SiteSettingsContext.Provider value={value}>{children}</SiteSettingsContext.Provider>
}

export function useSiteSettings(): PublicSiteSettings {
  return useContext(SiteSettingsContext)
}

export function resetSiteSettingsCacheForTests() {
  cachedSettings = null
}
