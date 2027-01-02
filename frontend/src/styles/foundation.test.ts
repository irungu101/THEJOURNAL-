import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'

const root = resolve(__dirname, '..')
const read = (path: string) => readFileSync(resolve(root, path), 'utf8')

const fixCss = read('styles/foundation-fix.css')
const editorialCss = read('styles/editorial.css')
const home = read('pages/HomePage.tsx')
const header = read('components/common/SiteHeader.tsx')
const footer = read('components/common/SiteFooter.tsx')
const articleCard = read('components/common/ArticleCard.tsx')
const featured = read('components/common/FeaturedArticle.tsx')

describe('Design foundation fix', () => {
  it('uses one shared 1200px container for header, sections and footer', () => {
    expect(editorialCss).toMatch(/--container-public:\s*1200px/)
    for (const selector of [
      '.header-inner',
      '.ed-container',
      '.ed-footer-inner',
      '.ed-footer-bottom',
    ]) {
      expect(fixCss).toContain(selector)
    }
    const block = fixCss.slice(
      fixCss.indexOf('/* ------------------------------------------------ 1. One shared container */'),
      fixCss.indexOf('/* ------------------------------------------- 2. Modern editorial typography */'),
    )
    expect(block).toMatch(/max-width:\s*var\(--container-public\)/)
    expect(block).toMatch(/padding-inline:\s*var\(--gutter\)/)
    expect(header).toContain('pe-header')
    expect(header).toContain('ed-container')
    expect(footer).toContain('ed-footer-inner')
    expect(footer).toContain('ed-container')
    expect(home).toContain('ed-container')
  })

  it('removes uppercase from nav, buttons, tabs, labels and titles', () => {
    expect(fixCss).toContain('.site-header .nav-link')
    expect(fixCss).toMatch(/button,\s*\n\.button,\s*\n\.btn[\s\S]*?text-transform:\s*none/)
    expect(fixCss).toMatch(/\.pr-eyebrow[\s\S]*?font-size:\s*12px[\s\S]*?letter-spacing:\s*0\.08em[\s\S]*?text-transform:\s*uppercase/)
    expect(fixCss).toMatch(/\.site-header \.wordmark-name[\s\S]*?text-transform:\s*uppercase/)
    expect(fixCss).toMatch(/h1,\s*\nh2,\s*\nh3,\s*\nh4\s*\{[^}]*text-transform:\s*none/)
  })

  it('keeps fixed aspect ratios for covers and caps the lead image', () => {
    expect(fixCss).toMatch(/\.article-card-media\s*\{[^}]*aspect-ratio:\s*16 \/ 10/)
    expect(fixCss).toMatch(/\.featured-article \.article-card-media\s*\{[^}]*aspect-ratio:\s*3 \/ 2[^}]*max-height:\s*520px/s)
    expect(fixCss).toMatch(/object-fit:\s*cover/)
  })

  it('places the access label in the meta row, not clipped inside the image', () => {
    expect(articleCard).not.toMatch(/article-card-media[\s\S]*<AccessPill[\s\S]*<\/div>\s*<div className="article-card-copy"/)
    expect(articleCard).toMatch(/<div className="article-card-labels">[\s\S]*<AccessPill/)
    expect(featured).toMatch(/<div className="article-card-labels">[\s\S]*<AccessPill/)
    expect(fixCss).toMatch(/\.article-access-pill,\s*\n\.article-card-labels \.article-access-badge\s*\{[^}]*position:\s*static/s)
    expect(fixCss).toMatch(/\.article-access-pill,\s*\n\.article-card-labels \.article-access-badge\s*\{[^}]*overflow:\s*visible/s)
  })

  it('uses a compact footer link gap and a three-column link group in the 12-column footer', () => {
    expect(fixCss).toMatch(/\.ed-footer \.ed-footer-inner,\s*\n\.ed-footer-inner\s*\{[^}]*grid-template-columns:\s*repeat\(12, minmax\(0, 1fr\)\)/s)
    expect(fixCss).toMatch(/\.ed-footer-links\s*\{[^}]*grid-template-columns:\s*repeat\(3, minmax\(0, 1fr\)\)/s)
    expect(fixCss).toMatch(/\.ed-footer ul\s*\{[^}]*gap:\s*10px/s)
    expect(footer).toContain('ed-footer-legal')
    expect(footer).toContain('Small print')
  })

  it('uses the approved plain homepage wording', () => {
    expect(home).toContain('The cover essay')
    expect(home).toContain('Read the essay')
    expect(home).toContain('This week')
    expect(home).toContain('Ideas and reflections')
    expect(home).toContain('About The Journal')
    expect(home).not.toContain('Browse by subject')
    expect(home).not.toContain('The lead story')
    expect(home).not.toContain('Also in this issue')
    expect(home).not.toContain('Explore by rubric')
    expect(home).not.toContain('The writer')
  })
})
