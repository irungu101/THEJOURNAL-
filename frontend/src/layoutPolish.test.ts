import { readFileSync, readdirSync, statSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { describe, expect, it } from 'vitest'

const srcRoot = resolve(__dirname)
const appCss = readFileSync(join(srcRoot, 'App.css'), 'utf8')
const indexCss = readFileSync(join(srcRoot, 'index.css'), 'utf8')

function cssFiles(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const full = join(dir, name)
    if (statSync(full).isDirectory()) return cssFiles(full)
    return name.endsWith('.css') ? [full] : []
  })
}

describe('layout polish static checks', () => {
  it('uses one shared 1200px container for public pages', () => {
    expect(appCss).toMatch(/--container-width:\s*1200px/)
    expect(appCss).toMatch(/\.container,[\s\S]*\.section-wrap,[\s\S]*\.page-heading-inner\s*\{[^}]*width:\s*min\([^}]*var\(--container-width\)/)
  })

  it('keeps article grids at 3, 2 and 1 columns with equal-height cards', () => {
    expect(appCss).toMatch(/\.article-grid,[\s\S]*grid-template-columns:\s*repeat\(3,\s*minmax\(0,\s*1fr\)\)/)
    expect(appCss).toMatch(/@media \(max-width: 900px\)\s*\{[\s\S]*\.article-grid[\s\S]*repeat\(2,\s*minmax\(0,\s*1fr\)\)/)
    expect(appCss).toMatch(/@media \(max-width: 600px\)\s*\{[\s\S]*\.article-grid[\s\S]*grid-template-columns:\s*1fr/)
    expect(appCss).toMatch(/\.article-card\s*\{[^}]*height:\s*100%/)
    expect(appCss).toMatch(/\.article-card-footer\s*\{[^}]*margin-top:\s*auto/)
    expect(appCss).toMatch(/\.article-card-excerpt[\s\S]*min-height:/)
    expect(appCss).toMatch(/aspect-ratio:\s*16 \/ 10/)
  })

  it('clamps titles to 3 lines and excerpts to 2 lines', () => {
    expect(appCss).toMatch(/\.article-card-copy h3\s*\{[^}]*-webkit-line-clamp:\s*3/)
    expect(appCss).toMatch(/\.article-card-excerpt[\s\S]*?-webkit-line-clamp:\s*2/)
  })

  it('keeps the reading column near 720px', () => {
    expect(appCss).toMatch(/\.article-reading-content,\s*\.article-prose\s*\{[^}]*max-width:\s*720px/)
  })

  it('prevents horizontal page scrolling across all widths', () => {
    expect(indexCss).toMatch(/html\s*\{[^}]*overflow-x:\s*clip/)
    expect(indexCss).toMatch(/body\s*\{[^}]*overflow-x:\s*clip/)
    const wideFixedWidths: string[] = []
    for (const file of cssFiles(srcRoot)) {
      const css = readFileSync(file, 'utf8')
      for (const match of css.matchAll(/(?:^|[^-])width:\s*(\d{3,})px/g)) {
        if (Number(match[1]) > 320) wideFixedWidths.push(`${file}: ${match[0]}`)
      }
    }
    expect(wideFixedWidths).toEqual([])
  })
})
