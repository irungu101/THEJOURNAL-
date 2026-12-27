import { createContext, useCallback, useContext, useMemo, useState } from 'react'
import type { ReactNode } from 'react'
import { useSiteSettings } from '../site/SiteSettingsContext'

export type CurrencyMode = 'KES' | 'USD'

export interface CurrencyContextValue {
  currency: CurrencyMode
  setCurrency: (next: CurrencyMode) => void
  usdDisplayEnabled: boolean
  usdRateKes: number
  usdMarkupPercent: number
}

export const CURRENCY_STORAGE_KEY = 'journal-currency'

export function readStoredCurrency(): CurrencyMode {
  try {
    return window.localStorage.getItem(CURRENCY_STORAGE_KEY) === 'USD' ? 'USD' : 'KES'
  } catch {
    return 'KES'
  }
}

function storeCurrency(next: CurrencyMode) {
  try {
    window.localStorage.setItem(CURRENCY_STORAGE_KEY, next)
  } catch {
    // Private browsing or storage limits: the choice still applies this session.
  }
}

const defaultCurrencyContext: CurrencyContextValue = {
  currency: 'KES',
  setCurrency: () => undefined,
  usdDisplayEnabled: true,
  usdRateKes: 129,
  usdMarkupPercent: 20,
}

export const CurrencyContext = createContext<CurrencyContextValue>(defaultCurrencyContext)

export function CurrencyProvider({ children }: { children: ReactNode }) {
  const settings = useSiteSettings()
  const [selected, setSelected] = useState<CurrencyMode>(readStoredCurrency)
  const usdDisplayEnabled = settings.usdDisplayEnabled !== false
  const usdRateKes = Number.isFinite(Number(settings.usdRateKes))
    ? Number(settings.usdRateKes)
    : 129
  const usdMarkupPercent = Number.isFinite(Number(settings.usdMarkupPercent))
    ? Number(settings.usdMarkupPercent)
    : 20
  const currency: CurrencyMode = usdDisplayEnabled ? selected : 'KES'

  const setCurrency = useCallback((next: CurrencyMode) => {
    const value: CurrencyMode = next === 'USD' ? 'USD' : 'KES'
    setSelected(value)
    storeCurrency(value)
  }, [])

  const value = useMemo(
    () => ({
      currency,
      setCurrency,
      usdDisplayEnabled,
      usdRateKes,
      usdMarkupPercent,
    }),
    [currency, setCurrency, usdDisplayEnabled, usdRateKes, usdMarkupPercent],
  )

  return <CurrencyContext.Provider value={value}>{children}</CurrencyContext.Provider>
}

export function useCurrency(): CurrencyContextValue {
  return useContext(CurrencyContext)
}
