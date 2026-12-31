import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'

const src = resolve(__dirname, '..')
const read = (path: string) => readFileSync(resolve(src, path), 'utf8')

const accountCss = read('pages/AccountNavigation.css')
const appCss = read('App.css')
const studioCss = read('layouts/StudioLayout.css')
const accountTsx = read('pages/ReaderAccountPage.tsx')
const layoutTsx = read('components/ui/Layout.tsx')

describe('account layout sweep', () => {
  const benchmarkCss = read('styles/benchmark.css')

  it('uses the benchmark reading desk: horizontal tab row and a 12-column grid', () => {
    expect(benchmarkCss).toMatch(
      /\.account-tab-row\s*\{[^}]*display:\s*flex[^}]*overflow-x:\s*auto/s,
    )
    expect(benchmarkCss).toMatch(
      /\.account-desk-grid\s*\{[^}]*grid-template-columns:\s*repeat\(12,\s*minmax\(0,\s*1fr\)\)/s,
    )
    expect(benchmarkCss).toMatch(/\.account-desk-main\s*\{[^}]*grid-column:\s*span 8/s)
    expect(benchmarkCss).toMatch(/\.account-desk-aside\s*\{[^}]*grid-column:\s*span 4/s)
    expect(accountTsx).toContain('<PageContainer className="account-shell">')
    expect(accountTsx).toContain('className="account-tab-row"')
    expect(accountTsx).not.toContain('className="account-sidebar"')
    expect(accountTsx).not.toMatch(/account-shell[^>]*style=/)
  })

  it('lets the account content fill the remaining column without a white wrapper panel', () => {
    expect(accountCss).toMatch(/\.reader-account-sections\s*\{[^}]*display:\s*block/s)
    expect(accountCss).toMatch(
      /\.reader-account-sections > \.account-panel\s*\{[^}]*background:\s*transparent/s,
    )
    expect(appCss).toMatch(/\.reader-account-sections\s*\{[^}]*display:\s*block/s)
    expect(accountCss).toMatch(/\.account-main\s*\{[^}]*min-width:\s*0/s)
  })

  it('renders the reading desk blocks with ruled sections and the membership card', () => {
    expect(accountTsx).toContain('account-desk-grid')
    expect(accountTsx).toContain('account-membership-card')
    expect(accountTsx).toContain('Purchase and transaction history')
    expect(accountTsx).not.toMatch(/account-desk-grid[^>]*style=/)
    expect(read('styles/editorial.css')).toMatch(/\.pr-table--stack/)
  })

  it('keeps the welcome heading readable at mobile sizes', () => {
    expect(accountTsx).toContain('className="account-home-heading"')
    expect(benchmarkCss).toMatch(
      /@media \(max-width: 899px\)\s*\{[\s\S]*?\.account-desk-header h1\s*\{[^}]*font-size:\s*var\(--text-display-lg-mobile\)/s,
    )
  })

  it('keeps the bottom tab bar on phones and hides the desktop tab row below 900px', () => {
    expect(accountCss).toMatch(
      /@media \(max-width: 899px\)\s*\{[\s\S]*?\.account-bottom-bar\s*\{[^}]*display:\s*grid/s,
    )
    expect(accountCss).toMatch(
      /@media \(max-width: 899px\)\s*\{[\s\S]*?\.account-bottom-bar\s*\{[^}]*grid-template-columns:\s*repeat\(5,/s,
    )
    expect(benchmarkCss).toMatch(
      /@media \(max-width: 899px\)\s*\{[\s\S]*?\.account-tab-row\s*\{[^}]*display:\s*none/s,
    )
  })

  it('ships shared layout primitives and uses them on the account page', () => {
    expect(layoutTsx).toContain('export function PageContainer')
    expect(layoutTsx).toContain('export function PageHeader')
    expect(layoutTsx).toContain('export function Card')
    expect(layoutTsx).toContain('export function CardGrid')
    expect(accountTsx).toContain("from '../components/ui/Layout'")
  })

  it('aligns Studio content with the top bar and removes narrow page caps', () => {
    expect(studioCss).toMatch(
      /\.studio-content\s*\{[^}]*width:\s*100%[^}]*max-width:\s*none/s,
    )
    expect(studioCss).toMatch(
      /\.studio-topbar\s*\{[^}]*padding:\s*0\.85rem clamp\(1\.5rem,\s*5vw,\s*4rem\)/s,
    )
    expect(studioCss).toMatch(
      /\.studio-content\s*\{[^}]*padding:\s*clamp\(1\.5rem,\s*3vw,\s*2\.5rem\) clamp\(1\.5rem,\s*5vw,\s*4rem\)/s,
    )
    expect(studioCss).not.toMatch(/\.studio-section-page\s*\{[^}]*max-width:\s*800px/s)
  })
})
