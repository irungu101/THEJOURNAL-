import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'

const layoutCss = readFileSync(resolve(__dirname, '../layouts/StudioLayout.css'), 'utf8')
const themeCss = readFileSync(resolve(__dirname, '../styles/theme.css'), 'utf8')
const indexCss = readFileSync(resolve(__dirname, '../index.css'), 'utf8')

function block(css: string, selector: string): string {
  const start = css.indexOf(`${selector} {`)
  if (start === -1) return ''
  return css.slice(start, css.indexOf('}', start))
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

function contrast(a: string, b: string): number {
  const la = luminance(a)
  const lb = luminance(b)
  return (Math.max(la, lb) + 0.05) / (Math.min(la, lb) + 0.05)
}

describe('Studio light-mode watermark', () => {
  it('uses an ivory-to-blush page gradient from theme tokens', () => {
    const root = themeCss.slice(themeCss.indexOf(':root {'), themeCss.indexOf("[data-theme='dark'] {"))
    expect(root).toContain('--color-blush:')
    const shell = block(layoutCss, '.studio-shell')
    expect(shell).toContain('linear-gradient(180deg, var(--color-ivory) 0%, var(--color-blush) 100%)')
  })

  it('renders the photo as a faint grayscale watermark tinted purple and masked from the left', () => {
    const before = block(layoutCss, '.studio-shell::before')
    expect(before).toContain('var(--studio-backdrop-image')
    expect(before).toContain('filter: grayscale(1)')
    expect(before).toContain('blur(')
    const opacity = Number(before.match(/opacity:\s*([\d.]+)/)?.[1])
    expect(opacity).toBeGreaterThanOrEqual(0.06)
    expect(opacity).toBeLessThanOrEqual(0.09)
    expect(before).toContain('mask-image: linear-gradient(90deg, transparent 0%')
    expect(before).toContain('mask-image: linear-gradient')
    expect(before).toContain('#000 100%')

    const after = block(layoutCss, '.studio-shell::after')
    expect(after).toContain('background: var(--color-purple)')
    expect(after).toContain('mix-blend-mode: multiply')
    expect(after).toContain('mask-image: linear-gradient(90deg, transparent 0%')
  })

  it('keeps the dark-mode photo, wash and chrome unchanged', () => {
    const darkBefore = block(layoutCss, "[data-theme='dark'] .studio-shell::before")
    expect(darkBefore).toContain('filter: none')
    expect(darkBefore).toContain('opacity: 1')
    expect(darkBefore).toContain('mask-image: none')

    const darkAfter = block(layoutCss, "[data-theme='dark'] .studio-shell::after")
    expect(darkAfter).toContain('rgb(20 17 24 / 90%) 0%')
    expect(darkAfter).toContain('rgb(20 17 24 / 86%) 55%')
    expect(darkAfter).toContain('rgb(20 17 24 / 92%) 100%')
    expect(darkAfter).toContain('mix-blend-mode: normal')

    expect(block(layoutCss, '.studio-sidebar')).toContain('background: var(--color-surface)')
    expect(block(layoutCss, '.studio-topbar')).toContain('background: var(--color-surface)')
    expect(block(layoutCss, '.studio-shell')).not.toContain('http')
  })

  it('keeps light-mode chrome and cards on opaque surface tokens', () => {
    expect(block(layoutCss, '.studio-sidebar')).toContain('background: var(--color-surface)')
    expect(block(layoutCss, '.studio-topbar')).toContain('background: var(--color-surface)')
    expect(block(layoutCss, '.studio-shell .studio-data-table-wrap')).toContain(
      'background: var(--color-surface)',
    )
    expect(block(layoutCss, '.studio-shell .studio-form-section')).toContain(
      'background: var(--color-surface)',
    )
  })

  it('keeps every light-mode text token at 4.5:1 or more on white and blush', () => {
    const tokens = {
      ink: token(indexCss, '--color-ink'),
      inkSoft: token(indexCss, '--color-ink-soft'),
      muted: token(indexCss, '--color-muted'),
      plum: token(indexCss, '--color-plum'),
      purple: token(indexCss, '--color-purple'),
    }
    const surfaces = ['#ffffff', token(themeCss, '--color-blush')]
    for (const background of surfaces) {
      for (const [name, value] of Object.entries(tokens)) {
        const ratio = contrast(value, background)
        expect(ratio, `${name} on ${background}`).toBeGreaterThanOrEqual(4.5)
      }
    }
  })
})
