import '@testing-library/jest-dom/vitest'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { fireEvent, render, screen } from '@testing-library/react'
import type { ReactNode } from 'react'
import { MemoryRouter } from 'react-router-dom'
import { describe, expect, it } from 'vitest'
import AccessPill from '../components/common/AccessPill'
import Money, { UsdEstimate } from '../components/common/Money'
import SiteHeader from '../components/common/SiteHeader'
import { AuthContext } from '../features/auth/auth-context'
import type { AuthContextValue } from '../features/auth/authTypes'
import { CurrencyProvider } from '../features/currency/CurrencyContext'
import {
  formatKesWhole,
  formatUsd,
  kesToUsd,
} from '../features/currency/currencyMath'
import { defaultSiteSettings } from '../features/site/siteSettingsApi'
import { SiteSettingsContext } from '../features/site/SiteSettingsContext'

const currencyCss = readFileSync(
  resolve(__dirname, '../features/currency/currency.css'),
  'utf8',
)
const appCss = readFileSync(resolve(__dirname, '../App.css'), 'utf8')
const themeCss = readFileSync(resolve(__dirname, '../styles/theme.css'), 'utf8')
const indexCss = readFileSync(resolve(__dirname, '../index.css'), 'utf8')

function cssBlock(css: string, selector: string): string {
  const start = css.indexOf(`${selector} {`)
  if (start === -1) return ''
  const end = css.indexOf('}', start)
  return css.slice(start, end)
}

function token(css: string, name: string): string {
  const match = css.match(new RegExp(`${name}:\\s*(#[0-9a-fA-F]{3,6})`))
  if (!match) throw new Error(`Token ${name} not found`)
  return match[1]
}

function luminance(hex: string): number {
  const clean = hex.replace('#', '')
  const full =
    clean.length === 3
      ? clean
          .split('')
          .map((c) => c + c)
          .join('')
      : clean
  const channels = [0, 2, 4].map((offset) => {
    const value = parseInt(full.slice(offset, offset + 2), 16) / 255
    return value <= 0.03928 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4
  })
  return 0.2126 * channels[0] + 0.7152 * channels[1] + 0.0722 * channels[2]
}

function contrast(foreground: string, background: string): number {
  const a = luminance(foreground)
  const b = luminance(background)
  const lighter = Math.max(a, b)
  const darker = Math.min(a, b)
  return (lighter + 0.05) / (darker + 0.05)
}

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

describe('Money presentation', () => {
  it('shows KES as the bold main figure with a muted USD line beneath', () => {
    const { container } = renderWithCurrency(
      { usdDisplayEnabled: true, usdRateKes: 129, usdMarkupPercent: 20 },
      <Money amount={10} />,
    )
    const main = screen.getByText('KES 10')
    const estimate = screen.getByText('≈ $0.09')
    expect(main).toHaveClass('money-main')
    expect(estimate).toHaveClass('money-estimate')
    expect(main.compareDocumentPosition(estimate)).toBe(
      Node.DOCUMENT_POSITION_FOLLOWING,
    )
    expect(container.querySelector('.money')).not.toBeNull()

    const mainBlock = cssBlock(currencyCss, '.money-main')
    const estimateBlock = cssBlock(currencyCss, '.money-estimate')
    expect(mainBlock).toContain('font-weight: 700')
    const mainSize = Number(mainBlock.match(/font-size:\s*([\d.]+)em/)?.[1])
    const estimateSize = Number(estimateBlock.match(/font-size:\s*([\d.]+)em/)?.[1])
    expect(mainSize).toBeGreaterThan(estimateSize)
    expect(estimateBlock).toContain('color: var(--color-muted)')
    expect(estimateBlock).toContain('line-height: 1.4')
    expect(estimateBlock).toContain('white-space: nowrap')
    expect(cssBlock(currencyCss, '.money')).toContain('gap: 4px')
  })

  it('keeps KES fixed when the USD rate changes', () => {
    renderWithCurrency(
      { usdDisplayEnabled: true, usdRateKes: 100, usdMarkupPercent: 20 },
      <Money amount={10} />,
    )
    expect(screen.getByText('KES 10')).toHaveClass('money-main')
    expect(screen.getByText('≈ $0.12')).toBeInTheDocument()
  })

  it('hides the USD line when the owner turns USD display off', () => {
    renderWithCurrency(
      { usdDisplayEnabled: false, usdRateKes: 129, usdMarkupPercent: 20 },
      <Money amount={10} />,
    )
    expect(screen.getByText('KES 10')).toBeInTheDocument()
    expect(screen.queryByText('≈ $0.09')).toBeNull()
  })

  it('shows Free for a zero amount', () => {
    renderWithCurrency(
      { usdDisplayEnabled: true, usdRateKes: 129, usdMarkupPercent: 20 },
      <Money amount={0} />,
    )
    expect(screen.getByText('Free')).toBeInTheDocument()
    expect(screen.queryByText(/≈/)).toBeNull()
  })

  it('renders the standalone estimate only when USD display is on', () => {
    const { unmount } = renderWithCurrency(
      { usdDisplayEnabled: true, usdRateKes: 129, usdMarkupPercent: 20 },
      <UsdEstimate amount={20} />,
    )
    expect(screen.getByText('≈ $0.19')).toHaveClass('money-estimate')
    unmount()

    renderWithCurrency(
      { usdDisplayEnabled: false, usdRateKes: 129, usdMarkupPercent: 20 },
      <UsdEstimate amount={20} />,
    )
    expect(screen.queryByText(/≈/)).toBeNull()
  })

  it('keeps the article access pill to KES only with the lock icon', () => {
    const { container } = renderWithCurrency(
      { usdDisplayEnabled: true, usdRateKes: 129, usdMarkupPercent: 20 },
      <AccessPill
        hasActivePass={false}
        hasUnlocked={false}
        price="20.00"
        currency="KES"
        type="ONE_TIME_PURCHASE"
      />,
    )
    const pill = container.querySelector('.article-access-pill')
    expect(pill).toHaveTextContent('KES 20')
    expect(pill?.textContent).not.toContain('≈')
    expect(pill?.querySelector('svg')).not.toBeNull()
    expect(cssBlock(currencyCss, '.article-access-pill .money-main')).toContain(
      'font-size: 11px',
    )
  })
})

const anonymousAuth: AuthContextValue = {
  user: null,
  isLoading: false,
  authError: null,
  login: async () => {},
  register: async () => {},
  logout: async () => {},
  retrySession: async () => {},
}

describe('header currency control removed', () => {
  it('has no currency control in the desktop header or mobile menu', () => {
    render(
      <AuthContext.Provider value={anonymousAuth}>
        <SiteSettingsContext.Provider value={defaultSiteSettings}>
          <MemoryRouter>
            <SiteHeader />
          </MemoryRouter>
        </SiteSettingsContext.Provider>
      </AuthContext.Provider>,
    )
    expect(screen.queryByLabelText('Display currency')).toBeNull()
    expect(document.querySelector('.header-actions select')).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: 'Open navigation menu' }))
    const mobileNav = document.getElementById('mobile-navigation') as HTMLElement
    expect(mobileNav).not.toBeNull()
    expect(mobileNav.querySelector('select')).toBeNull()
    expect(mobileNav).not.toHaveTextContent('Display currency')
  })

  it('has no switcher component or stored currency key left in the source', () => {
    const header = readFileSync(
      resolve(__dirname, '../components/common/SiteHeader.tsx'),
      'utf8',
    )
    const context = readFileSync(
      resolve(__dirname, '../features/currency/CurrencyContext.tsx'),
      'utf8',
    )
    expect(header).not.toContain('CurrencySwitcher')
    expect(header).not.toContain('currency-switcher')
    expect(context).not.toContain('localStorage')
    expect(context).not.toContain('journal-currency')
  })
})

describe('membership band contrast in both themes', () => {
  it('uses light text tokens with at least 4.5:1 on the purple band', () => {
    const white = token(indexCss, '--color-white')
    const lavender = token(indexCss, '--color-lavender')
    const darkThemeBlock = themeCss.slice(themeCss.indexOf("[data-theme='dark']"))
    expect(darkThemeBlock).not.toContain('--color-lavender:')

    const bandColors = ['#402044', '#5b2a86']
    for (const background of bandColors) {
      expect(contrast(white, background)).toBeGreaterThanOrEqual(4.5)
      expect(contrast(lavender, background)).toBeGreaterThanOrEqual(4.5)
    }

    expect(cssBlock(appCss, '.landing-membership-band .money-estimate')).toContain(
      'var(--color-lavender)',
    )
    expect(cssBlock(appCss, '.landing-price-teaser strong')).toContain(
      'var(--color-white)',
    )
    expect(cssBlock(appCss, '.landing-benefits li')).toContain(
      'var(--color-lavender)',
    )
    expect(cssBlock(appCss, '.landing-membership-copy .eyebrow')).toContain(
      'var(--color-lavender)',
    )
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
})
