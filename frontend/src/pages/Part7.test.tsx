import { readFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { describe, expect, it } from 'vitest'

const srcRoot = resolve(__dirname, '..')
const read = (path: string) => readFileSync(join(srcRoot, path), 'utf8')

describe('Part 7 list layout checks', () => {
  it('renders finance top-list amounts with a nowrap tabular class', () => {
    const css = read('pages/FinanceDashboard.css')
    const tsx = read('pages/FinanceDashboardSection.tsx')
    expect(css).toMatch(/\.finance-rank li\s*\{[^}]*grid-template-columns:\s*minmax\(0,\s*1fr\)\s+auto/s)
    expect(css).toMatch(/\.finance-rank-amount\s*\{[^}]*white-space:\s*nowrap/s)
    expect(css).toMatch(/\.finance-rank-amount\s*\{[^}]*font-variant-numeric:\s*tabular-nums/s)
    expect((tsx.match(/className="finance-rank-amount"/g) ?? []).length).toBeGreaterThanOrEqual(4)
    expect(tsx).toMatch(/finance-rank-title/)
  })

  it('uses the benchmark reading desk grid with a highlighted membership card', () => {
    const css = readFileSync(resolve(__dirname, '../styles/benchmark.css'), 'utf8')
    const tsx = read('pages/ReaderAccountPage.tsx')
    expect(css).toMatch(/\.account-desk-grid\s*\{[^}]*repeat\(12,\s*minmax\(0,\s*1fr\)\)/s)
    expect(css).toMatch(/\.account-desk-main\s*\{[^}]*grid-column:\s*span 8/s)
    expect(css).toMatch(/\.account-desk-aside\s*\{[^}]*grid-column:\s*span 4/s)
    expect(css).toMatch(/\.account-membership-card\s*\{[^}]*background:\s*var\(--color-primary-container\)/s)
    expect(tsx).toMatch(/account-membership-card/)
  })

  it('keeps article card credits hidden and offers Load more', () => {
    const appCss = read('App.css')
    const articles = read('pages/ArticlesPage.tsx')
    expect(appCss).toMatch(/\.article-card-image \.photo-credit\s*\{[^}]*display:\s*none/s)
    expect(appCss).toMatch(/\.article-card:hover[\s\S]*transform:\s*translateY\(-3px\)/)
    expect(articles).toContain('Load more')
    expect(articles).not.toContain('articles-pagination')
  })
})
