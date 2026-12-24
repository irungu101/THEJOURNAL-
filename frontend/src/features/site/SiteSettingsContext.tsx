import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react'
import type { ReactNode } from 'react'
import { defaultSiteSettings, siteSettingsApi } from './siteSettingsApi'
import type { PublicSiteSettings } from './siteSettingsApi'

// Safe initial state: hidden feature flags until the server answers. The
// public settings endpoint is the single source of truth and is never cached
// or persisted on the client.
const hiddenDefaults: PublicSiteSettings = {
  ...defaultSiteSettings,
  shopEnabled: false,
  eventsEnabled: false,
}

export const SiteSettingsContext = createContext<PublicSiteSettings>(defaultSiteSettings)

export function SiteSettingsProvider({ children }: { children: ReactNode }) {
  const [settings, setSettings] = useState<PublicSiteSettings>(hiddenDefaults)
  const mountedRef = useRef(true)

  const refresh = useCallback(() => {
    if (typeof document !== 'undefined' && document.visibilityState !== 'visible') return
    siteSettingsApi
      .getPublic()
      .then((value) => {
        if (mountedRef.current) setSettings(value)
      })
      .catch(() => {
        // Keep the last known settings; the next focus or page load retries.
      })
  }, [])

  useEffect(() => {
    mountedRef.current = true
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

// Kept for older tests; there is no client-side cache any more.
export function resetSiteSettingsCacheForTests() {}
