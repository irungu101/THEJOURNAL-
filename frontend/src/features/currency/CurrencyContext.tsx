import { createContext, useContext, useMemo } from 'react'
import type { ReactNode } from 'react'
import { useSiteSettings } from '../site/SiteSettingsContext'

export interface CurrencyContextValue {
  usdDisplayEnabled: boolean
  usdRateKes: number
  usdMarkupPercent: number
}

const defaultCurrencyContext: CurrencyContextValue = {
  usdDisplayEnabled: true,
  usdRateKes: 129,
  usdMarkupPercent: 20,
}

export const CurrencyContext = createContext<CurrencyContextValue>(defaultCurrencyContext)

export function CurrencyProvider({ children }: { children: ReactNode }) {
  const settings = useSiteSettings()
  const usdDisplayEnabled = settings.usdDisplayEnabled !== false
  const usdRateKes = Number.isFinite(Number(settings.usdRateKes))
    ? Number(settings.usdRateKes)
    : 129
  const usdMarkupPercent = Number.isFinite(Number(settings.usdMarkupPercent))
    ? Number(settings.usdMarkupPercent)
    : 20

  const value = useMemo(
    () => ({
      usdDisplayEnabled,
      usdRateKes,
      usdMarkupPercent,
    }),
    [usdDisplayEnabled, usdRateKes, usdMarkupPercent],
  )

  return <CurrencyContext.Provider value={value}>{children}</CurrencyContext.Provider>
}

export function useCurrency(): CurrencyContextValue {
  return useContext(CurrencyContext)
}
