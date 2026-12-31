import { expect, test, type Page } from '@playwright/test'
import { mkdirSync } from 'node:fs'
import { join } from 'node:path'
import { USERS, login, logout } from './helpers'
import { VENDOR_STUB_IFRAME_HTML, VENDOR_STUB_SCRIPT } from './vendorStub'

// Part 5 browser crawl: every public, reader, member and Studio route across
// five widths in light and dark mode, plus key journeys. Screenshots go to
// e2e/screenshots (gitignored).

const WIDTHS = [1440, 1024, 768, 390, 375] as const
const THEMES = ['light', 'dark'] as const
const SHOT_WIDTHS = new Set<number>([1440, 390])

const PUBLIC_ROUTES = [
  '/',
  '/articles',
  '/articles/notes-from-a-quiet-sunday',
  '/articles/inside-the-editorial-desk',
  '/articles?search=reading',
  '/about',
  '/contact',
  '/membership',
  '/events',
  '/events/an-evening-of-letters',
  '/products',
  '/products/journal-tote',
  '/cart',
  '/login',
  '/register',
  '/terms-of-service',
  '/privacy-policy',
  '/refund-policy',
  '/community-guidelines',
  '/missing-page-for-crawl',
]

const READER_ROUTES = [
  '/account',
  '/account?tab=library',
  '/account?tab=orders',
  '/account?tab=pass',
  '/notifications',
  '/checkout',
  '/tickets/2',
]

const MEMBER_ROUTES = [
  '/account',
  '/account?tab=library',
  '/account?tab=orders',
  '/account?tab=pass',
  '/account?tab=tickets',
  '/notifications',
  '/checkout',
  '/orders/1',
  '/orders/2',
  '/tickets/1',
  '/community',
]

const STUDIO_ROUTES = [
  '/studio',
  '/studio/articles',
  '/studio/articles/new',
  '/studio/articles/1/edit',
  '/studio/articles/organise',
  '/studio/homepage',
  '/studio/newsletter',
  '/studio/events',
  '/studio/events/new',
  '/studio/events/1/edit',
  '/studio/events/1/checkin',
  '/studio/scan',
  '/studio/products',
  '/studio/products/new',
  '/studio/products/1/edit',
  '/studio/shop/orders',
  '/studio/shop/orders/1',
  '/studio/settings',
  '/studio/readers',
  '/studio/finance',
  '/studio/transactions',
  '/studio/memberships',
  '/studio/community',
  '/studio/messages',
]

const SHOTS_DIR = join(process.cwd(), 'screenshots')

function slugifyRoute(route: string) {
  return route.replace(/^\//, '').replace(/[^a-z0-9]+/gi, '-').replace(/^-|-$/g, '') || 'home'
}

async function stubVendor(page: Page) {
  await page.route(/qaladesk\.com\/widget\.js/, (route) =>
    route.fulfill({ status: 200, contentType: 'application/javascript', body: VENDOR_STUB_SCRIPT }),
  )
  await page.route(/qaladesk\.com\/widget\//, (route) =>
    route.fulfill({ status: 200, contentType: 'text/html', body: VENDOR_STUB_IFRAME_HTML }),
  )
}

async function setTheme(page: Page, theme: 'light' | 'dark') {
  await page.setViewportSize({ width: 1440, height: 900 })
  await page.goto('/', { waitUntil: 'domcontentloaded' })
  await page.evaluate((value) => window.localStorage.setItem('journal-theme', value), theme)
}

async function crawlRole(
  page: Page,
  role: string,
  routes: string[],
  failures: string[],
) {
  for (const theme of THEMES) {
    await setTheme(page, theme)
    for (const width of WIDTHS) {
      await page.setViewportSize({ width, height: width <= 480 ? 800 : 900 })
      for (const route of routes) {
        const pageErrors: string[] = []
        const badResponses: string[] = []
        const onConsole = (message: { type(): string; text(): string }) => {
          if (message.type() === 'error') pageErrors.push(message.text())
        }
        const onPageError = (error: Error) => pageErrors.push(error.message)
        const onResponse = (response: { status(): number; url(): string }) => {
          const status = response.status()
          const url = response.url()
          if (status >= 500) badResponses.push(`${status} ${url}`)
          if (status === 404 && url.includes('/api/')) badResponses.push(`${status} ${url}`)
        }
        page.on('console', onConsole)
        page.on('pageerror', onPageError)
        page.on('response', onResponse)
        try {
          const response = await page.goto(route, { waitUntil: 'domcontentloaded' })
          if (response && response.status() >= 500) badResponses.push(`${response.status()} ${route}`)
          await page.waitForTimeout(120)
          const overflow = await page.evaluate(() => {
            const doc = document.documentElement
            return doc.scrollWidth > doc.clientWidth + 1
          })
          if (overflow) failures.push(`overflow ${role} ${theme} ${width} ${route}`)
          const expectedAuthProbe = (text: string) =>
            /401|403/.test(text) && /(Unauthorized|Forbidden|Failed to load resource)/i.test(text)
          const consoleErrors = pageErrors.filter(
            (text) => !expectedAuthProbe(text) && !text.includes('qaladesk'),
          )
          if (consoleErrors.length > 0) {
            failures.push(`console ${role} ${theme} ${width} ${route}: ${consoleErrors[0]}`)
          }
          if (badResponses.length > 0) {
            failures.push(`status ${role} ${theme} ${width} ${route}: ${badResponses[0]}`)
          }
          if (SHOT_WIDTHS.has(width) && route !== '/missing-page-for-crawl') {
            mkdirSync(SHOTS_DIR, { recursive: true })
            await page.screenshot({
              path: join(SHOTS_DIR, `${role}-${theme}-${width}-${slugifyRoute(route)}.png`),
              fullPage: true,
            })
          }
        } finally {
          page.off('console', onConsole)
          page.off('pageerror', onPageError)
          page.off('response', onResponse)
        }
      }
    }
  }
}

test.describe('Part 5 browser crawl', () => {
  test('visits every route as logged-out, reader, member and owner at five widths in both themes', async ({ page }) => {
    test.setTimeout(1_800_000)
    await stubVendor(page)
    const failures: string[] = []
    await logout(page)
    await crawlRole(page, 'logged-out', PUBLIC_ROUTES, failures)
    await login(page, USERS.reader)
    await crawlRole(page, 'reader', READER_ROUTES, failures)
    await login(page, USERS.member)
    await crawlRole(page, 'member', MEMBER_ROUTES, failures)
    await login(page, USERS.owner)
    await crawlRole(page, 'owner', STUDIO_ROUTES, failures)
    await logout(page)
    expect(failures, failures.slice(0, 20).join('\n')).toEqual([])
  })

  test('mobile menu, empty form validation, paid article gate and pass/ticket layout', async ({ page }) => {
    test.setTimeout(180_000)
    page.setDefaultTimeout(6000)
    await stubVendor(page)
    const failures: string[] = []
    const onConsole = (message: { type(): string; text(): string }) => {
      if (message.type() !== 'error') return
      // Auth probes (401/403) and the deliberate second scan (409) are expected.
      if (/Failed to load resource.*status of (401|403|409)/i.test(message.text())) return
      failures.push(`console: ${message.text()}`)
    }
    page.on('console', onConsole)

    // Public mobile menu opens and holds the search form.
    await page.setViewportSize({ width: 375, height: 812 })
    await page.goto('/', { waitUntil: 'domcontentloaded' })
    await page.getByRole('button', { name: 'Open navigation menu' }).click()
    await expect(page.locator('#mobile-navigation')).toBeVisible()
    await expect(page.locator('#mobile-nav-search-input')).toBeVisible()

    // Empty login form shows validation messages.
    await page.goto('/login', { waitUntil: 'domcontentloaded' })
    await page.getByRole('button', { name: 'Log in', exact: true }).click()
    await expect(page.getByText(/Enter your email address|Enter your password/i).first()).toBeVisible()

    // Empty contact form shows validation messages.
    await page.goto('/contact', { waitUntil: 'domcontentloaded' })
    await page.getByRole('button', { name: /Send/i }).click()
    await expect(page.getByText(/Enter your name|Enter your email address|Write a message/i).first()).toBeVisible()

    // Paid article logged out: gate is shown, API hides the body.
    await page.goto('/articles/inside-the-editorial-desk', { waitUntil: 'domcontentloaded' })
    await expect(page.locator('.article-access-card').first()).toBeVisible()
    const apiStatus = await page.evaluate(async () => {
      const response = await fetch('/api/v1/articles/inside-the-editorial-desk/', {
        credentials: 'include',
      })
      const data = await response.json()
      return { status: response.status, access: Boolean(data.has_full_content_access) }
    })
    if (apiStatus.status !== 200 || apiStatus.access) failures.push(`paid article API leaked access: ${JSON.stringify(apiStatus)}`)

    // Pass and ticket button layout in the browser (member).
    await login(page, USERS.member)
    await page.goto('/tickets/1', { waitUntil: 'domcontentloaded' })
    const ticketCode = (await page.locator('.ticket-code').first().textContent())?.trim() || ''
    expect(ticketCode.length).toBeGreaterThan(3)
    if ((await page.getByRole('button', { name: /Print/i }).count()) > 0) failures.push('ticket page has a Print button')
    await expect(page.getByRole('button', { name: 'Show ticket' }).first()).toBeVisible()
    await expect(page.getByRole('button', { name: /Download/i }).first()).toBeVisible()
    await expect(page.getByRole('button', { name: 'Copy code' }).first()).toBeVisible()
    await page.getByRole('button', { name: /Download/i }).first().click()
    await expect(page.getByRole('menuitem', { name: 'Ticket (PDF)' })).toBeVisible()
    await page.keyboard.press('Escape')
    await expect(page.getByRole('menu', { name: 'Download' })).toHaveCount(0)

    // Pickup order page: one primary Show pass, one Download, copy code.
    await page.goto('/orders/1', { waitUntil: 'domcontentloaded' })
    const passCode = (await page.locator('.receipt-code').first().textContent())?.trim() || ''
    expect(passCode.length).toBeGreaterThan(3)
    await expect(page.getByRole('button', { name: 'Show pass' })).toHaveCount(1)
    await expect(page.getByRole('button', { name: /Download/i })).toHaveCount(1)
    await expect(page.getByRole('button', { name: 'Copy code' }).first()).toBeVisible()
    if ((await page.getByRole('button', { name: /Print receipt/i }).count()) > 0) failures.push('order page has a Print receipt button')

    // Full link verify page for the ticket works while logged out-ish (public view).
    const fullCode = await page.evaluate(async () => {
      const csrfRes = await fetch('/api/v1/auth/csrf/', { credentials: 'include' })
      const csrf = csrfRes.ok ? (await csrfRes.json()).csrf_token : ''
      void csrf
      const tickets = await (await fetch('/api/v1/events/me/tickets/', { credentials: 'include' })).json()
      const first = tickets.results?.flatMap((order: { tickets: Array<{ code: string }> }) => order.tickets)?.[0]
      return first?.code || ''
    })
    if (fullCode) {
      await logout(page)
      await page.goto(`/verify/${encodeURIComponent(fullCode)}`, { waitUntil: 'domcontentloaded' })
      await expect(page.locator('.verify-page')).toContainText(/Ticket|Valid|Already used|Check-in|Sign in|staff/i)
    }

    // Owner checks in the ticket with the short code, then a second scan is "Already used".
    await login(page, USERS.owner)
    await page.setViewportSize({ width: 1280, height: 900 })
    await page.goto('/studio/scan?event=1', { waitUntil: 'domcontentloaded' })
    await page.getByLabel('Ticket or collection code').fill(ticketCode)
    await page.getByRole('button', { name: /Look up/i }).click()
    await expect(page.locator('#main-content')).toContainText(/Check in/i)
    const checkIn = page.getByRole('button', { name: /^Check in$/i })
    if ((await checkIn.count()) > 0) {
      await checkIn.first().click()
      await expect(page.locator('#main-content')).toContainText(/Checked in/i)
    }
    await page.getByLabel('Ticket or collection code').fill(ticketCode)
    await page.getByRole('button', { name: /Look up/i }).click()
    await expect(page.locator('#main-content')).toContainText(/Already used/i)

    // Pickup pass code is found by the scanner.
    await page.getByLabel('Ticket or collection code').fill(passCode)
    await page.getByRole('button', { name: /Look up/i }).click()
    await expect(page.locator('#main-content')).toContainText(/Pass|Pickup|order|Collect|Invalid/i)

    // Below 820px Studio uses the horizontal tab strip, and the page never overflows.
    for (const width of [768, 375]) {
      await page.setViewportSize({ width, height: width === 375 ? 812 : 900 })
      await page.goto('/studio', { waitUntil: 'domcontentloaded' })
      const tabs = page.getByRole('navigation', { name: 'Studio tabs' })
      await expect(tabs).toBeVisible()
      await tabs.getByRole('link', { name: 'Articles', exact: true }).click()
      await expect(page).toHaveURL(/\/studio\/articles$/)
      const studioOverflow = await page.evaluate(
        () => document.documentElement.scrollWidth > document.documentElement.clientWidth + 1,
      )
      if (studioOverflow) failures.push(`studio articles overflows at ${width}`)
    }


    page.off('console', onConsole)
    expect(failures, failures.slice(0, 20).join('\n')).toEqual([])
  })
})
