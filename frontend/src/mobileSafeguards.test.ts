import { readFileSync, readdirSync, statSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { describe, expect, it } from 'vitest'

const srcRoot = resolve(__dirname)
const indexHtml = readFileSync(resolve(srcRoot, '..', 'index.html'), 'utf8')
const indexCss = readFileSync(join(srcRoot, 'index.css'), 'utf8')

function cssFiles(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const full = join(dir, name)
    if (statSync(full).isDirectory()) return cssFiles(full)
    return name.endsWith('.css') ? [full] : []
  })
}

describe('mobile safeguards', () => {
  it('sets viewport-fit=cover and 16px text inputs to stop iOS zoom', () => {
    expect(indexHtml).toContain('viewport-fit=cover')
    expect(indexCss).toMatch(/input,\s*select,\s*textarea\s*\{[^}]*font-size:\s*16px/)
    expect(indexCss).toContain('touch-action: manipulation')
    expect(indexCss).toContain('overflow-wrap: anywhere')
    expect(indexCss).toContain('text-size-adjust: 100%')
  })

  it('uses dvh instead of 100vh in stylesheets', () => {
    const offenders = cssFiles(srcRoot).filter((file) =>
      /100vh/.test(readFileSync(file, 'utf8')),
    )
    expect(offenders).toEqual([])
  })

  it('gives the chatbot a full-screen light sheet below 640px with a 44px close button', () => {
    expect(indexCss).toContain('@media (max-width: 639px)')
    expect(indexCss).toMatch(/#QALADESK-iframe-container\s*\{[^}]*height:\s*100dvh/)
    expect(indexCss).toMatch(/\.qaladesk-close-button\s*\{[^}]*width:\s*44px/)
    expect(indexCss).toMatch(/\.qaladesk-close-button\s*\{[^}]*height:\s*44px/)
    expect(indexCss).toContain('env(safe-area-inset-top')
    expect(indexCss).toMatch(/#QALADESK-pulse,[\s\S]*display:\s*none/)
    expect(indexCss).toContain('color-scheme: light')
  })
})
