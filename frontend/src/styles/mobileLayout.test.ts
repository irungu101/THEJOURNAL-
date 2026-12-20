import { readdirSync, readFileSync, statSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { describe, expect, it } from 'vitest'

const srcRoot = resolve(__dirname, '..')

function collectCssFiles(dir: string): string[] {
  const files: string[] = []
  for (const entry of readdirSync(dir)) {
    const full = join(dir, entry)
    if (statSync(full).isDirectory()) {
      files.push(...collectCssFiles(full))
    } else if (entry.endsWith('.css')) {
      files.push(full)
    }
  }
  return files
}

const cssFiles = collectCssFiles(srcRoot)
const allCss = cssFiles
  .map((file) => ({ file, content: readFileSync(file, 'utf8') }))
  .filter(({ file }) => !file.includes('node_modules'))

describe('mobile layout CSS rules', () => {
  it('uses dvh units and never 100vh', () => {
    for (const { file, content } of allCss) {
      expect(content, `${file} must not use 100vh`).not.toMatch(/100vh\b/)
    }
  })

  it('has no fixed width of 320px or more outside max-width/min-width', () => {
    const violations: string[] = []
    for (const { file, content } of allCss) {
      for (const match of content.matchAll(/(?<![a-z-])width:\s*(\d+(?:\.\d+)?)px/g)) {
        const value = Number(match[1])
        if (value >= 320) violations.push(`${file}: width ${value}px`)
      }
    }
    expect(violations).toEqual([])
  })

  it('keeps every fixed dialog and sheet inside the viewport with internal scroll', () => {
    const indexCss = readFileSync(resolve(srcRoot, 'index.css'), 'utf8')
    expect(indexCss).toMatch(/dialog\s*\{[^}]*max-width:\s*calc\(100vw - 24px\)/s)
    expect(indexCss).toMatch(/dialog\s*\{[^}]*max-height:\s*calc\(100dvh - 24px\)/s)
    expect(indexCss).toMatch(/dialog\s*\{[^}]*overflow-y:\s*auto/s)

    const accountCss = readFileSync(resolve(srcRoot, 'pages/AccountNavigation.css'), 'utf8')
    expect(accountCss).toMatch(/\.account-more-sheet\s*\{[^}]*max-height:\s*80dvh/s)
    expect(accountCss).toMatch(/\.account-more-sheet\s*\{[^}]*overflow-y:\s*auto/s)

    const appCss = readFileSync(resolve(srcRoot, 'App.css'), 'utf8')
    expect(appCss).toMatch(/\.participation-dialog\s*\{[^}]*max-width:\s*calc\(100vw - 32px\)/s)
    expect(appCss).toMatch(/\.participation-dialog\s*\{[^}]*overflow-y:\s*auto/s)
  })

  it('gives studio tables a visible sideways scroll hint on phones', () => {
    const indexCss = readFileSync(resolve(srcRoot, 'index.css'), 'utf8')
    expect(indexCss).toContain('Swipe sideways to see more')
    expect(indexCss).toMatch(/\.studio-data-table-wrap\s*\{[^}]*overflow-x:\s*auto/s)
  })

  it('adds safe-area padding and chatbot offset for the account bottom bar', () => {
    const accountCss = readFileSync(resolve(srcRoot, 'pages/AccountNavigation.css'), 'utf8')
    expect(accountCss).toContain('env(safe-area-inset-bottom')
    expect(accountCss).toMatch(/has-bottom-tabbar\s+#QALADESK-bubble/)
    expect(accountCss).toMatch(/\.reader-account-page\s*\{[^}]*padding-bottom/s)
  })
})
