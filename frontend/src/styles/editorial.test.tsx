import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import { render, screen } from '@testing-library/react'
import '@testing-library/jest-dom/vitest'
import { MemoryRouter } from 'react-router-dom'
import Button from '../components/ui/Button'
import Card from '../components/ui/Card'
import Input from '../components/ui/Input'

const css = readFileSync(resolve(__dirname, 'editorial.css'), 'utf8')

function rootTokens(block: string) {
  const tokens: Record<string, string> = {}
  for (const match of block.matchAll(/--([a-z0-9-]+):\s*([^;]+);/g)) {
    tokens[match[1]] = match[2].trim()
  }
  return tokens
}

const lightBlock = css.slice(css.indexOf(':root {'), css.indexOf("[data-theme='dark'] {"))
const darkStart = css.indexOf("[data-theme='dark'] {")
const darkBlock = css.slice(darkStart, css.indexOf('}', darkStart) + 1)
const light = rootTokens(lightBlock)
const dark = rootTokens(darkBlock)

function luminance(hex: string) {
  const value = hex.replace('#', '')
  const parts = value.length === 3 ? value.split('').map((c) => c + c) : value.match(/../g) ?? []
  const [r, g, b] = parts.map((part) => {
    const channel = parseInt(part, 16) / 255
    return channel <= 0.03928 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4
  })
  return 0.2126 * r + 0.7152 * g + 0.0722 * b
}

function contrast(a: string, b: string) {
  const la = luminance(a)
  const lb = luminance(b)
  return (Math.max(la, lb) + 0.05) / (Math.min(la, lb) + 0.05)
}

describe('Editorial design tokens', () => {
  it('documents the single source of truth with the fixed rules', () => {
    for (const token of [
      '--paper',
      '--ink',
      '--accent',
      '--hairline',
      '--space-1',
      '--space-8',
      '--container',
      '--measure',
      '--radius-card: 2px',
      '--radius-button: 4px',
      '--text-body: 16px',
      '--text-article: 20px',
      '--motion-fast: 150ms ease',
    ]) {
      expect(css).toContain(token)
    }
    expect(light['container']).toBe('1320px')
    expect(light['measure']).toBe('700px')
    expect(light['space-8']).toBe('72px')
    expect(light['text-small']).toBe('14px')
    expect(light['container-public']).toBe('1200px')
    expect(light['color-primary']).toBe('#402044')
    expect(light['color-background']).toBe('#fbf9f5')
    expect(light['radius-card']).toBe('2px')
    expect(light['font-display']).toContain('Newsreader')
    expect(light['font-sans']).toContain('Inter')
    expect(light['font-wordmark']).toContain('Bodoni Moda')
    expect(dark['color-primary']).toBe('#e5b8e6')
    expect(dark['color-background']).toBe('#151215')
  })

  it('has no pill radius on buttons', () => {
    const buttonRules = css.match(/\.(button|btn)[^{]*\{[^}]*\}/g) ?? []
    expect(buttonRules.length).toBeGreaterThan(0)
    for (const rule of buttonRules) {
      expect(rule).not.toMatch(/border-radius:\s*(999px|50%|var\(--radius-chip\))/)
    }
    expect(css).toMatch(/\.button,\s*\n\.btn \{[^}]*border-radius:\s*var\(--radius-button\)/)
  })

  it('defines both themes and passes WCAG AA contrast for text and key UI tokens', () => {
    for (const tokens of [light, dark]) {
      const pairs: [string, string, number][] = [
        ['color-on-surface', 'color-background', 4.5],
        ['color-on-surface', 'color-surface-lowest', 4.5],
        ['color-on-surface-variant', 'color-background', 4.5],
        ['color-on-surface-variant', 'color-surface-lowest', 4.5],
        ['ink-muted', 'color-background', 4.5],
        ['color-primary', 'color-background', 4.5],
        ['color-primary', 'color-surface-lowest', 4.5],
        ['color-on-primary', 'color-primary', 4.5],
        ['color-error', 'color-background', 4.5],
        ['color-tertiary', 'color-background', 4.5],
        ['color-outline-variant', 'color-background', 1.1],
      ]
      for (const [fg, bg, minimum] of pairs) {
        const ratio = contrast(tokens[fg], tokens[bg])
        expect(ratio, `${fg} on ${bg}: ${ratio.toFixed(2)}`).toBeGreaterThanOrEqual(minimum)
      }
    }
  })
})

describe('Shared primitives use the design tokens', () => {
  it('Button uses the token-based button classes for each variant', () => {
    const { rerender } = render(<Button>Save</Button>, { wrapper: MemoryRouter })
    const primary = screen.getByRole('button', { name: 'Save' })
    expect(primary).toHaveClass('btn', 'btn--primary')
    rerender(<Button variant="secondary">Cancel</Button>)
    expect(screen.getByRole('button', { name: 'Cancel' })).toHaveClass('btn--secondary')
    rerender(<Button variant="text">More</Button>)
    expect(screen.getByRole('button', { name: 'More' })).toHaveClass('btn--text')
    rerender(<Button to="/membership">Join</Button>)
    expect(screen.getByRole('link', { name: 'Join' })).toHaveClass('btn--primary')
  })

  it('Card and Input use the shared token classes', () => {
    render(
      <Card>
        <Input error="Enter your email" hint="We never share it" label="Email" name="email" />
      </Card>,
    )
    expect(screen.getByText('Enter your email').closest('.card')).not.toBeNull()
    const input = screen.getByLabelText('Email')
    expect(input).toHaveClass('ed-input')
    expect(input).toHaveAttribute('aria-invalid', 'true')
  })
})
