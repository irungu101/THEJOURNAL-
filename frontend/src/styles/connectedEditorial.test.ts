import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'

const css = readFileSync(resolve(__dirname, 'connected-editorial.css'), 'utf8')
const main = readFileSync(resolve(__dirname, '../main.tsx'), 'utf8')
// eslint-disable-next-line @typescript-eslint/no-require-imports
const layout = readFileSync(resolve(__dirname, '../layouts/StudioLayout.tsx'), 'utf8')

describe('connected editorial layer', () => {
  it('loads after the public layer', () => {
    expect(main.indexOf("import './styles/connected-editorial.css'")).toBeGreaterThan(
      main.indexOf("import './styles/photo-editorial.css'"),
    )
  })

  it('keeps the reader desk horizontal tab row with underlined active tab', () => {
    expect(css).toMatch(/\.account-page \.account-tab-row\s*\{[^}]*display: flex/)
    expect(css).toMatch(/\.account-top-tab\.is-active[^{]*\{[^}]*border-bottom: 2px solid var\(--color-primary\)/)
    expect(css).toMatch(/\.account-tab-row \.account-top-tab\s*\{[^}]*text-transform: none/)
  })

  it('keeps the community rail, thread and panel columns flat', () => {
    expect(css).toMatch(/\.community-page \.community-salon-rail\s*\{[^}]*border-right: 1px solid/)
    expect(css).toMatch(/\.community-page \.community-panel\s*\{[^}]*border-radius: 2px/)
    expect(css).toMatch(/\.community-page \.community-salon-panel\s*\{[^}]*background: var\(--color-surface-low\)/)
  })

  it('keeps the 256px Studio sidebar and sentence-case group labels', () => {
    expect(css).toMatch(/\.studio-sidebar\s*\{[^}]*width: 256px/)
    expect(css).toMatch(/\.studio-nav-group-label\s*\{[^}]*text-transform: none/)
    expect(layout).toContain("aria-label=\"Studio sections\"")
    expect(layout).toContain("label: 'Pickup and delivery'")
  })

  it('turns Studio tables into stacked cards on phones', () => {
    const mobile = css.slice(css.indexOf('@media (max-width: 639px)'))
    expect(mobile).toMatch(/\.studio-data-table,[\s\S]*display: block/)
    expect(mobile).toMatch(/\.studio-data-table td::before\s*\{[^}]*content: attr\(data-label\)/)
    const shadows = [...css.matchAll(/box-shadow:\s*([^;]+)/g)].map((match) => match[1].trim())
    expect(shadows.every((value) => value === 'none')).toBe(true)
    expect(css).not.toMatch(/linear-gradient|radial-gradient/)
  })
})
