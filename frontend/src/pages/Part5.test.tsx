import '@testing-library/jest-dom/vitest'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { fireEvent, render, screen } from '@testing-library/react'
import type { ReactNode } from 'react'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import CurrencySwitcher from '../components/common/CurrencySwitcher'
import Money from '../components/common/Money'
import {
  CURRENCY_STORAGE_KEY,
  CurrencyProvider,
  readStoredCurrency,
} from '../features/currency/CurrencyContext'
import {
  formatKesWhole,
  formatUsd,
  kesToUsd,
} from '../features/currency/currencyMath'
import { defaultSiteSettings } from '../features/site/siteSettingsApi'
import { SiteSettingsContext } from '../features/site/SiteSettingsContext'

const memoryStorage = new Map<string, string>()
const mockStorage = {
  getItem: (key: string) => (memoryStorage.has(key) ? memoryStorage.get(key)! : null),
  setItem: (key: string, value: string) => {
    memoryStorage.set(key, String(value))
  },
  removeItem: (key: string) => {
    memoryStorage.delete(key)
  },
  clear: () => {
    memoryStorage.clear()
  },
}

beforeEach(() => {
  Object.defineProperty(window, 'localStorage', {
    configurable: true,
    value: mockStorage,
  })
})

afterEach(() => {
  memoryStorage.clear()
})

describe('USD estimate formula', () => {
  it('converts KES 10 at rate 129 with 20% markup to $0.09', () => {
    expect(kesToUsd(10, 129, 20)).toBe(0.09)
    expect(formatUsd(kesToUsd(10, 129, 20))).toBe('$0.09')
  })

  it('rounds to 2 decimals and handles zero markup', () => {
    expect(kesToUsd(10, 129, 0)).toBe(0.08)
    expect(kesToUsd(1500, 129, 20)).toBe(13.95)
    expect(kesToUsd(500, 125, 0)).toBe(4)
    expect(formatUsd(4)).toBe('$4.00')
  })

  it('reacts to rate changes and rejects invalid inputs', () => {
    expect(kesToUsd(10, 100, 20)).toBe(0.12)
    expect(kesToUsd(10, 0, 20)).toBeNaN()
    expect(kesToUsd('not-a-number', 129, 20)).toBeNaN()
    expect(kesToUsd(10, 129, -1)).toBeNaN()
    expect(formatUsd(Number.NaN)).toBe('')
    expect(formatKesWhole(1500)).toBe('KES 1,500')
  })
})

function renderWithCurrency(
  settings: Partial<typeof defaultSiteSettings>,
  ui: ReactNode,
) {
  return render(
    <SiteSettingsContext.Provider value={{ ...defaultSiteSettings, ...settings }}>
      <CurrencyProvider>{ui}</CurrencyProvider>
    </SiteSettingsContext.Provider>,
  )
}

describe('Money and currency switcher', () => {
  it('shows KES as the main figure with a muted USD estimate by default', () => {
    const { container } = renderWithCurrency(
      { usdDisplayEnabled: true, usdRateKes: 129, usdMarkupPercent: 20 },
      <Money amount={10} />,
    )
    expect(screen.getByText('KES 10')).toHaveClass('money-main')
    expect(screen.getByText('≈ $0.09')).toHaveClass('money-estimate')
    expect(container.querySelector('.money')).not.toBeNull()
  })

  it('switches to USD as the main figure, keeps KES secondary and persists the choice', () => {
    renderWithCurrency(
      { usdDisplayEnabled: true, usdRateKes: 129, usdMarkupPercent: 20 },
      <>
        <CurrencySwitcher />
        <Money amount={1500} />
      </>,
    )
    const select = screen.getByLabelText('Display currency')
    expect(select).toHaveValue('KES')
    fireEvent.change(select, { target: { value: 'USD' } })
    expect(screen.getByText('$13.95')).toHaveClass('money-main')
    expect(screen.getByText('KES 1,500')).toHaveClass('money-estimate')
    expect(mockStorage.getItem(CURRENCY_STORAGE_KEY)).toBe('USD')
    expect(readStoredCurrency()).toBe('USD')
  })

  it('reads the saved USD choice on mount', () => {
    mockStorage.setItem(CURRENCY_STORAGE_KEY, 'USD')
    renderWithCurrency(
      { usdDisplayEnabled: true, usdRateKes: 129, usdMarkupPercent: 20 },
      <Money amount={10} />,
    )
    expect(screen.getByText('$0.09')).toHaveClass('money-main')
    expect(screen.getByText('KES 10')).toHaveClass('money-estimate')
  })

  it('hides the estimate and the switcher when the owner turns USD display off', () => {
    renderWithCurrency(
      { usdDisplayEnabled: false, usdRateKes: 129, usdMarkupPercent: 20 },
      <>
        <CurrencySwitcher />
        <Money amount={10} />
      </>,
    )
    expect(screen.getByText('KES 10')).toBeInTheDocument()
    expect(screen.queryByText('≈ $0.09')).toBeNull()
    expect(screen.queryByLabelText('Display currency')).toBeNull()
  })

  it('does not change the main figure when the rate changes', () => {
    renderWithCurrency(
      { usdDisplayEnabled: true, usdRateKes: 100, usdMarkupPercent: 20 },
      <Money amount={10} />,
    )
    expect(screen.getByText('KES 10')).toHaveClass('money-main')
    expect(screen.getByText('≈ $0.12')).toBeInTheDocument()
  })
})

describe('checkout and settings wiring', () => {
  it('keeps checkout in KES with the estimate note and KES-only payment button', () => {
    const checkout = readFileSync(resolve(__dirname, './CheckoutPage.tsx'), 'utf8')
    expect(checkout).toContain('You will be charged in Kenyan shillings. The USD amount is an estimate.')
    expect(checkout).toContain('`Pay ${formatKes(total)}`')
    expect(checkout).not.toMatch(/Pay \$[0-9]/)
  })

  it('exposes USD fields in Studio settings and the public settings payload', () => {
    const settings = readFileSync(resolve(__dirname, './StudioSettingsPage.tsx'), 'utf8')
    const api = readFileSync(
      resolve(__dirname, '../features/site/siteSettingsApi.ts'),
      'utf8',
    )
    expect(settings).toContain('USD rate (KES per 1 USD)')
    expect(settings).toContain('USD markup percent')
    expect(settings).toContain('label="USD display"')
    expect(api).toContain('usd_rate_kes')
    expect(api).toContain('usdDisplayEnabled')
    expect(api).toContain('usdRateKes')
  })

  it('wires the currency switcher into the header and mobile menu', () => {
    const header = readFileSync(
      resolve(__dirname, '../components/common/SiteHeader.tsx'),
      'utf8',
    )
    expect(header).toContain('<CurrencySwitcher className="header-currency" />')
    expect(header).toContain('showLabel')
    expect(header).toContain('mobile-nav-currency')
  })
})
