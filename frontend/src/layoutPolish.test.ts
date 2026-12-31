import { readFileSync, readdirSync, statSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { describe, expect, it } from 'vitest'

const srcRoot = resolve(__dirname)
const editorialCss = readFileSync(join(srcRoot, 'styles', 'editorial.css'), 'utf8')
const foundationCss = readFileSync(join(srcRoot, 'styles', 'layout-foundation.css'), 'utf8')
const indexCss = readFileSync(join(srcRoot, 'index.css'), 'utf8')

function cssFiles(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const full = join(dir, name)
    if (statSync(full).isDirectory()) return cssFiles(full)
    return name.endsWith('.css') ? [full] : []
  })
}

describe('layout foundation static checks', () => {
  it('uses one 1120px container and one 680px reading column', () => {
    expect(editorialCss).toMatch(/--container:\s*1120px/)
    expect(editorialCss).toMatch(/--measure:\s*680px/)
    expect(foundationCss).toMatch(
      /\.ed-container,\s*\n\.container,\s*\n\.section-wrap,\s*\n\.page-container,\s*\n\.page-heading-inner,\s*\n\.header-inner\s*\{[^}]*max-width:\s*var\(--container\)/,
    )
    expect(foundationCss).toMatch(
      /\.ed-measure,\s*\n\.ed-reading-column,\s*\n\.article-reading-content,\s*\n\.article-prose\s*\{[^}]*max-width:\s*var\(--measure\)/,
    )
    expect(editorialCss).toMatch(/--gutter:\s*16px/)
    expect(editorialCss).toMatch(/@media \(min-width: 640px\)\s*\{\s*:root\s*\{\s*--gutter:\s*24px/)
    expect(editorialCss).toMatch(/@media \(min-width: 1024px\)\s*\{\s*:root\s*\{\s*--gutter:\s*32px/)
  })

  it('has one base reset and fluid headings', () => {
    expect(foundationCss).toMatch(/\*,\s*\n\*::before,\s*\n\*::after\s*\{\s*box-sizing:\s*border-box/)
    expect(foundationCss).toMatch(/body\s*\{[^}]*margin:\s*0[^}]*min-width:\s*0/)
    expect(foundationCss).toMatch(/img,[\s\S]*?video\s*\{[^}]*max-width:\s*100%/)
    expect(foundationCss).toMatch(/overflow-wrap:\s*anywhere/)
    expect(editorialCss).toMatch(/--text-h1:\s*clamp\(/)
    expect(editorialCss).toMatch(/--text-h2:\s*clamp\(/)
    expect(editorialCss).toMatch(/--text-h3:\s*clamp\(/)
  })

  it('collapses the header to the menu button below 1024px', () => {
    expect(foundationCss).toMatch(/@media \(max-width: 1023\.98px\)\s*\{[\s\S]*?\.desktop-nav\s*\{\s*display:\s*none/)
    expect(foundationCss).toMatch(/\.header-actions > :not\(\.menu-toggle\)\s*\{[^}]*display:\s*none/)
    expect(foundationCss).toMatch(/\.mobile-nav-search\s*\{/)
  })

  it('uses 44px touch targets and moves sticky panels off small screens', () => {
    expect(foundationCss).toMatch(/min-height:\s*44px/)
    expect(foundationCss).toMatch(/@media \(max-width: 1023\.98px\)\s*\{[\s\S]*?\.event-ticket-panel[\s\S]*?position:\s*static/)
    expect(foundationCss).toMatch(/max-height:\s*90dvh/)
  })

  it('uses auto-fit grids and keeps code, tables and media inside scroll boxes', () => {
    expect(foundationCss).toMatch(/repeat\(auto-fit,\s*minmax\(min\(100%,\s*260px\),\s*1fr\)\)/)
    expect(foundationCss).toMatch(/\.studio-data-table-wrap[\s\S]*?overflow-x:\s*auto/)
    expect(foundationCss).toMatch(/pre,[\s\S]*?overflow-x:\s*auto/)
  })

  it('uses dvh, never vh, and prevents horizontal page scrolling', () => {
    const offenders = cssFiles(srcRoot).filter((file) =>
      /(^|[^d])100vh/.test(readFileSync(file, 'utf8')),
    )
    expect(offenders).toEqual([])
    expect(indexCss).toMatch(/html\s*\{[^}]*overflow-x:\s*clip/)
    expect(indexCss).toMatch(/body\s*\{[^}]*overflow-x:\s*clip/)
  })

  it('has no fixed width over 320px in layout containers', () => {
    const wideFixedWidths: string[] = []
    for (const file of cssFiles(srcRoot)) {
      if (file.endsWith('layout-foundation.css')) continue
      const css = readFileSync(file, 'utf8')
      for (const match of css.matchAll(/(?:^|[^-])width:\s*(\d{3,})px/g)) {
        if (Number(match[1]) > 320) wideFixedWidths.push(`${file}: ${match[0]}`)
      }
    }
    expect(wideFixedWidths).toEqual([])
  })
})
