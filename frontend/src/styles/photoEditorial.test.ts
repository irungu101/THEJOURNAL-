import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'

const root = resolve(__dirname, '..')
const read = (path: string) => readFileSync(resolve(root, path), 'utf8')

const css = read('styles/photo-editorial.css')
const editorial = read('styles/editorial.css')
const indexHtml = read('../index.html')
const articleCard = read('components/common/ArticleCard.tsx')
const articleNav = read('features/articles/components/ArticleNavigation.tsx')
const home = read('pages/HomePage.tsx')
const membership = read('pages/MembershipPage.tsx')

describe('Photo-editorial system', () => {
  it('documents the v2 light and dark tokens', () => {
    expect(editorial).toContain('--color-background: #fbf9f5;')
    expect(editorial).toContain('--color-surface-low: #f5f1ea;')
    expect(editorial).toContain('--color-outline-variant: #e7e1d7;')
    expect(editorial).toContain('--color-plum-band: #4a2146;')
    expect(editorial).toContain('--color-background: #151215;')
    expect(editorial).toContain('--color-outline-variant: #2e282c;')
    expect(editorial).toContain('--measure: 700px;')
  })

  it('loads Bodoni Moda, Newsreader and Inter with preconnect and preload', () => {
    expect(indexHtml).toContain('fonts.googleapis.com')
    expect(indexHtml).toContain('fonts.gstatic.com')
    expect(indexHtml).toContain('Bodoni+Moda:wght@400')
    expect(indexHtml).toContain('Newsreader:ital,opsz,wght@0,6..72,300;0,6..72,400;0,6..72,500;1,6..72,300;1,6..72,400')
    expect(indexHtml).toContain('Inter:wght@400;500;600')
    expect(indexHtml).toContain('display=swap')
    expect(indexHtml).toContain('rel="preload"')
  })

  it('defines fixed photo ratios, stone loading tile and a dark overlay gradient', () => {
    expect(css).toContain('aspect-ratio: 4 / 3;')
    expect(css).toContain('aspect-ratio: 3 / 2;')
    expect(css).toContain('aspect-ratio: 4 / 5;')
    expect(css).toContain('aspect-ratio: 16 / 9;')
    expect(css).toMatch(/\.photo-frame > img\s*\{[^}]*object-fit:\s*cover[^}]*object-position:\s*50% 30%/s)
    expect(css).toMatch(/\.photo-overlay\s*\{[^}]*linear-gradient/s)
  })

  it('uses the masthead structure with a sticky collapsed bar', () => {
    expect(css).toMatch(/\.site-header\.pe-header\s*\{[^}]*position:\s*sticky/s)
    expect(css).toMatch(/\.pe-wordmark \.wordmark-name[^{]*\{[^}]*font-family:\s*var\(--font-wordmark\)/s)
    expect(css).toContain('is-collapsed')
    expect(css).toContain('--pe-collapse-delta')
  })

  it('collapses the stories grid to 2 then 1 column', () => {
    expect(css).toMatch(/\.pe-stories-grid\s*\{[^}]*repeat\(3,\s*minmax\(0,\s*1fr\)\)/s)
    expect(css).toMatch(/@media \(max-width: 1023\.98px\)\s*\{[\s\S]*?\.pe-stories-grid\s*\{[^}]*repeat\(2,\s*minmax\(0,\s*1fr\)\)/s)
    expect(css).toMatch(/@media \(max-width: 639\.98px\)\s*\{[\s\S]*?\.pe-stories-grid\s*\{[^}]*grid-template-columns:\s*minmax\(0,\s*1fr\)/s)
  })

  it('keeps the article reading column at 700px in Newsreader 20px/1.7', () => {
    expect(css).toMatch(/\.article-reading-content\s*\{[^}]*max-width:\s*var\(--measure\)/s)
    expect(css).toMatch(/\.article-prose\s*\{[^}]*font-family:\s*var\(--font-display\)[^}]*font-size:\s*20px[^}]*line-height:\s*1\.7/s)
    expect(css).toMatch(/\.article-reading-layout\s*\{[^}]*grid-template-columns:\s*200px minmax\(0,\s*700px\) 200px/s)
  })

  it('uses Photo cards for related stories and the cover essay', () => {
    expect(articleNav).toContain('ArticleCard')
    expect(articleCard).toContain("from './Photo'")
    expect(articleCard).toContain('<Photo')
    expect(home).toContain("from '../components/common/Photo'")
    expect(home).toContain('The cover essay')
    expect(home).toContain('This week')
  })

  it('builds the membership split hero with a portrait photograph', () => {
    expect(membership).toContain('pe-membership-hero')
    expect(membership).toContain('ratio="portrait"')
    expect(membership).toContain('Choose a pass')
    expect(css).toMatch(/\.pe-membership-hero\s*\{[^}]*grid-template-columns:\s*repeat\(12, minmax\(0, 1fr\)\)/s)
  })

  it('has no shadows or gradients outside the photo overlay', () => {
    const gradientMatches = css.match(/gradient\(/g) ?? []
    expect(gradientMatches.length).toBe(1)
    expect(css.match(/linear-gradient/g)?.length).toBe(1)
    expect(css).not.toMatch(/box-shadow:\s+(?!none)/)
  })

  it('styles the membership band with the deep plum', () => {
    expect(css).toContain('var(--pe-band-plum)')
    expect(css).toMatch(/\.pe-membership-band\s*\{[^}]*background:\s*var\(--pe-band-plum\)/s)
  })
})
