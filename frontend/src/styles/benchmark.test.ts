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
    expect(footer).toContain('The magazine')
    expect(footer).toContain('The Journal')
  })

  it('builds the homepage from real data with all sections in order', () => {
    for (const id of [
      'featured-heading',
      'this-week-heading',
      'membership-heading',
      'about-heading',
      'newsletter-heading',
      'selected-work-heading',
    ]) {
      expect(home).toContain(`id="${id}"`)
    }
    expect(home).toContain('aria-label="Feature row"')
    expect(home).not.toContain('ed-home-hero')
    expect(home.indexOf('featured-heading')).toBeLessThan(home.indexOf('this-week-heading'))
    expect(home.indexOf('this-week-heading')).toBeLessThan(home.indexOf('aria-label="Feature row"'))
    expect(home.indexOf('aria-label="Feature row"')).toBeLessThan(home.indexOf('membership-heading'))
    expect(home.indexOf('membership-heading')).toBeLessThan(home.indexOf('about-heading'))
    expect(home.indexOf('about-heading')).toBeLessThan(home.indexOf('newsletter-heading'))
    expect(home.indexOf('newsletter-heading')).toBeLessThan(home.indexOf('selected-work-heading'))
    expect(home).toContain('useArticles')
    expect(home).toContain('useCategories')
    expect(home).toContain('Good journalism deserves readers who care.')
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
    expect(articles).toContain('Stories')
    expect(articles).toContain('Load more')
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

describe('Benchmark salon, studio and article copy', () => {
  it('uses a 12-column community salon with rail, thread and side panel', () => {
    expect(community).toContain('community-chat-body')
    expect(community).toContain('community-salon-rail')
    expect(community).toContain('community-salon-panel')
    expect(community).toContain('community-channel-list')
    expect(community).toContain('community-composer')
    expect(community).toContain('community-mentions')
    expect(community).toContain('community-reactions')
    expect(benchmarkCss).toMatch(/\.community-chat-body\s*\{[^}]*grid-template-columns:\s*repeat\(12,/s)
    expect(benchmarkCss).toMatch(/\.community-salon-rail\s*\{[^}]*grid-column:\s*span 3/s)
    expect(benchmarkCss).toMatch(/\.community-panel\s*\{[^}]*grid-column:\s*span 5/s)
    expect(benchmarkCss).toMatch(/\.community-salon-panel\s*\{[^}]*grid-column:\s*span 4/s)
  })

  it('uses the reference paywall heading and conversation heading without changing access rules', () => {
    const panel = read('features/articles/components/ArticleAccessPanel.tsx')
    const conversation = read('features/articles/components/ArticleConversation.tsx')
    expect(panel).toContain('Finish this essay with a membership')
    expect(conversation).toContain('Continue the conversation')
    expect(panel).toContain('Buy this story')
    expect(panel).toContain('Get all-access')
    expect(panel).toContain('By paying you agree to our')
  })

  it('keeps the Studio grouped navigation and 4-column stat grid', () => {
    expect(studioLayout).toContain('/studio/community')
    expect(studioLayout).toContain('badge')
    expect(benchmarkCss).toMatch(/\.studio-dashboard-metrics\s*\{[^}]*repeat\(4,\s*minmax\(0,\s*1fr\)\)/s)
    expect(benchmarkCss).toMatch(/\.studio-data-table thead th\s*\{[^}]*position:\s*sticky/s)
  })
})
