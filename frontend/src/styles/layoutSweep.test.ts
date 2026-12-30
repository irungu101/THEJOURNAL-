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
  it('uses a two-column shell with a 240px sidebar and 32px gap inside the shared container', () => {
    expect(accountCss).toMatch(
      /\.account-shell\s*\{[^}]*display:\s*grid[^}]*grid-template-columns:\s*240px minmax\(0,\s*1fr\)[^}]*gap:\s*32px/s,
    )
    expect(accountTsx).toContain('<PageContainer className="account-shell">')
    expect(accountTsx).not.toMatch(/account-shell[^>]*style=/)
    expect(accountCss).not.toMatch(/\.account-shell\s*\{[^}]*width:\s*\d+px/s)
  })

  it('lets the account content fill the remaining column without a white wrapper panel', () => {
    expect(accountCss).toMatch(/\.reader-account-sections\s*\{[^}]*display:\s*block/s)
    expect(accountCss).toMatch(
      /\.reader-account-sections > \.account-panel\s*\{[^}]*background:\s*transparent/s,
    )
    expect(appCss).toMatch(/\.reader-account-sections\s*\{[^}]*display:\s*block/s)
    expect(accountCss).toMatch(/\.account-main\s*\{[^}]*min-width:\s*0/s)
  })

  it('uses an auto-fit minmax card grid across the full width', () => {
    const gridRules = [
      ...accountCss.matchAll(
        /\.account-home-cards\s*\{[^}]*grid-template-columns:\s*repeat\(auto-fit,\s*minmax\(260px,\s*1fr\)\)/gs,
      ),
    ]
    expect(gridRules.length).toBeGreaterThan(0)
    expect(accountTsx).toContain('<CardGrid className="account-home-cards">')
    expect(accountTsx).not.toMatch(/account-home-cards[^>]*style=/)
    expect(appCss).toMatch(/accounts|account/)
  })

  it('keeps the welcome heading readable at clamp(17px, 4.4vw, 28px)', () => {
    expect(accountTsx).toContain('className="account-home-heading"')
    expect(accountCss).toMatch(
      /\.account-home-heading\s*\{[^}]*white-space:\s*nowrap/s,
    )
    expect(accountCss).toMatch(
      /\.account-home-hero-copy h1\s*\{[^}]*font-size:\s*clamp\(17px,\s*4\.4vw,\s*28px\)/s,
    )
  })

  it('turns the sidebar into a bottom tab bar below 900px', () => {
    expect(accountCss).toMatch(
      /@media \(max-width: 899px\)\s*\{[\s\S]*?\.account-bottom-bar\s*\{[^}]*display:\s*grid/s,
    )
    expect(accountCss).toMatch(
      /@media \(max-width: 899px\)\s*\{[\s\S]*?\.account-bottom-bar\s*\{[^}]*grid-template-columns:\s*repeat\(5,/s,
    )
    const mobileBlock = accountCss
      .slice(accountCss.indexOf('@media (max-width: 899px)'))
      .split('@media (max-width: 639px)')[0]
    expect(mobileBlock).not.toMatch(/\.account-sidebar\s*\{[^}]*display:\s*flex/s)
    expect(accountCss).toMatch(
      /@media \(max-width: 899px\)\s*\{[\s\S]*?\.account-sidebar\s*\{[^}]*display:\s*none/s,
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
