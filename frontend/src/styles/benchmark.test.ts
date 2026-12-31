import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'

const root = resolve(__dirname, '..')
const read = (path: string) => readFileSync(resolve(root, path), 'utf8')

const benchmarkCss = read('styles/benchmark.css')
const home = read('pages/HomePage.tsx')
const header = read('components/common/SiteHeader.tsx')
const footer = read('components/common/SiteFooter.tsx')
const article = read('pages/ArticleDetailPage.tsx')
const articles = read('pages/ArticlesPage.tsx')
const account = read('pages/ReaderAccountPage.tsx')
const community = read('pages/CommunityPage.tsx')
const studioLayout = read('layouts/StudioLayout.tsx')
const main = read('main.tsx')

describe('Benchmark restyle shell, home and pages', () => {
  it('imports the benchmark layer after the foundation styles', () => {
    expect(main.indexOf("styles/layout-foundation.css")).toBeLessThan(
      main.indexOf('styles/benchmark.css'),
    )
  })

  it('uses the wordmark, quiet nav and a plain sign-in link in the header', () => {
    expect(header).toContain('wordmark-name')
    expect(header).toContain('desktop-nav')
    expect(header).toContain('Sign in')
    expect(header).toContain('Become a member')
    expect(benchmarkCss).toMatch(/\.site-header\s*\{[^}]*position:\s*sticky/)
    expect(benchmarkCss).toMatch(/\.site-header \.wordmark-name\s*\{[^}]*text-transform:\s*uppercase/)
  })

  it('keeps footer columns and branded copyright', () => {
    expect(footer).toContain('ed-footer')
    expect(footer).toContain('Read')
    expect(footer).toContain('The site')
    expect(footer).toContain('The Journal')
  })

  it('builds the homepage from real data with all sections in order', () => {
    for (const id of [
      'featured-heading',
      'latest-heading',
      'categories-heading',
      'about-heading',
      'newsletter-heading',
      'selected-work-heading',
    ]) {
      expect(home).toContain(`id="${id}"`)
    }
    expect(home).not.toContain('ed-home-hero')
    expect(home.indexOf('featured-heading')).toBeLessThan(home.indexOf('latest-heading'))
    expect(home.indexOf('latest-heading')).toBeLessThan(home.indexOf('categories-heading'))
    expect(home.indexOf('categories-heading')).toBeLessThan(home.indexOf('about-heading'))
    expect(home.indexOf('about-heading')).toBeLessThan(home.indexOf('newsletter-heading'))
    expect(home.indexOf('newsletter-heading')).toBeLessThan(home.indexOf('selected-work-heading'))
    expect(home).toContain('useArticles')
    expect(home).toContain('useCategories')
    expect(home).toContain('One thoughtful letter in your inbox, once a week')
    expect(home).not.toMatch(/Kofi Mensah|Tema|Issue 14|Salons & Print|Annual Patron/)
  })

  it('keeps article structure, paywall options, rail and reading width', () => {
    expect(article).toContain('article-reading-layout')
    expect(article).toContain('article-reading-aside')
    expect(article).toContain('ArticleAccessPanel')
    expect(article).toContain('ArticleConversation')
    expect(article).toContain('ArticleNavigation')
    expect(article).toContain('ReadingProgress')
    expect(benchmarkCss).toMatch(/\.article-reading-content\s*\{[^}]*max-width:\s*var\(--measure\)/)
    expect(benchmarkCss).toMatch(/\.article-reading-aside\s*\{[^}]*position:\s*sticky/)
    expect(benchmarkCss).toMatch(/\.article-access-panel\s*\{[^}]*border-radius:\s*var\(--radius-card\)/)
    expect(articles).toContain('<h1>Articles</h1>')
  })

  it('keeps reader tabs, community controls and studio navigation present', () => {
    for (const tab of ['Home', 'My library', 'My pass', 'My rewards', 'Payments', 'Settings']) {
      expect(account).toContain(tab)
    }
    expect(community).toContain('community-chat')
    expect(community).toContain('community-composer')
    expect(studioLayout).toContain('navigationGroups')
    expect(studioLayout).toContain('/studio/finance')
    expect(studioLayout).toContain('/studio/transactions')
  })
})
