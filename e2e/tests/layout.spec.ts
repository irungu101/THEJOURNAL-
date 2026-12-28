import { expect, test, type Page } from '@playwright/test'
import { USERS, VIEWPORTS, login, logout, shot } from './helpers'
import { VENDOR_STUB_IFRAME_HTML, VENDOR_STUB_SCRIPT } from './vendorStub'

async function stubVendor(page: Page) {
  await page.route(/qaladesk\.com\/widget\.js/, (route) =>
    route.fulfill({ status: 200, contentType: 'application/javascript', body: VENDOR_STUB_SCRIPT }),
  )
  await page.route(/qaladesk\.com\/widget\//, (route) =>
    route.fulfill({ status: 200, contentType: 'text/html', body: VENDOR_STUB_IFRAME_HTML }),
  )
}

interface AccountGeometry {
  viewportWidth: number
  shell: { left: number; right: number; width: number } | null
  sidebar: { left: number; right: number; width: number; visible: boolean } | null
  main: { left: number; right: number; width: number } | null
  bottomBarVisible: boolean
  cards: { left: number; right: number; top: number; bottom: number; width: number; height: number }[]
  headingLineBoxes: number
  headingHeight: number
  headingFontSize: number
  headingClipped: boolean
  panelBackground: string
  hasHorizontalScroll: boolean
  bodyScrollWidth: number
  bodyClientWidth: number
}

async function readAccountGeometry(page: Page): Promise<AccountGeometry> {
  return page.evaluate(() => {
    const box = (element: Element | null) => {
      if (!element) return null
      const rect = element.getBoundingClientRect()
      return {
        left: rect.left,
        right: rect.right,
        top: rect.top,
        bottom: rect.bottom,
        width: rect.width,
        height: rect.height,
      }
    }
    const sidebarElement = document.querySelector('.account-sidebar')
    const sidebarVisible =
      !!sidebarElement &&
      getComputedStyle(sidebarElement).display !== 'none' &&
      (sidebarElement.getBoundingClientRect().width ?? 0) > 0
    const heading = document.querySelector('.account-home-heading') as HTMLElement | null
    let headingLineBoxes = 0
    if (heading) {
      const range = document.createRange()
      range.selectNodeContents(heading)
      // JSX splits the heading into two text nodes; count distinct line lines.
      const tops = new Set<number>()
      for (const rect of range.getClientRects()) {
        if (rect.width > 0 && rect.height > 0) tops.add(Math.round(rect.top))
      }
      headingLineBoxes = tops.size
    }
    const headingStyle = heading ? getComputedStyle(heading) : null
    const panel = document.querySelector('.account-panel:not([hidden])')
    return {
      viewportWidth: window.innerWidth,
      shell: box(document.querySelector('.account-shell')),
      sidebar: sidebarElement
        ? { ...box(sidebarElement)!, visible: sidebarVisible }
        : null,
      main: box(document.querySelector('.account-main')),
      bottomBarVisible:
        !!document.querySelector('.account-bottom-bar') &&
        getComputedStyle(document.querySelector('.account-bottom-bar')!).display !== 'none',
      cards: [...document.querySelectorAll('.account-home-card')].map((element) => {
        const rect = element.getBoundingClientRect()
        return {
          left: rect.left,
          right: rect.right,
          top: rect.top,
          bottom: rect.bottom,
          width: rect.width,
          height: rect.height,
        }
      }),
      headingLineBoxes,
      headingHeight: heading ? heading.getBoundingClientRect().height : 0,
      headingFontSize: headingStyle ? parseFloat(headingStyle.fontSize) : 0,
      headingClipped: heading ? heading.scrollWidth > heading.clientWidth : false,
      panelBackground: panel ? getComputedStyle(panel).backgroundColor : '',
      hasHorizontalScroll:
        document.documentElement.scrollWidth > document.documentElement.clientWidth + 1,
      bodyScrollWidth: document.documentElement.scrollWidth,
      bodyClientWidth: document.documentElement.clientWidth,
    }
  })
}

async function assertAccountLayout(page: Page, label: string) {
  const geometry = await readAccountGeometry(page)
  const width = geometry.viewportWidth
  expect(geometry.hasHorizontalScroll, `${label}: horizontal overflow`).toBe(false)
  expect(geometry.shell, `${label}: shell`).not.toBeNull()
  expect(geometry.main, `${label}: main column`).not.toBeNull()
  expect(geometry.main!.width, `${label}: main column is not squeezed`).toBeGreaterThan(320)

  // The heading must render on a single line box, never wrapping mid-word.
  expect(geometry.headingLineBoxes, `${label}: heading line boxes`).toBe(1)
  expect(geometry.headingHeight, `${label}: heading height`).toBeLessThanOrEqual(
    geometry.headingFontSize * 1.5,
  )
  // The heading is clipped with an ellipsis only when it cannot fit, and keeps a tooltip title.
  const title = await page.locator('.account-home-heading').getAttribute('title')
  expect(title, `${label}: heading title`).toContain('Welcome back')

  // No white wrapper panel behind the cards.
  expect(geometry.panelBackground, `${label}: transparent panel behind cards`).toBe(
    'rgba(0, 0, 0, 0)',
  )

  if (width >= 900) {
    expect(geometry.sidebar!.visible, `${label}: sidebar visible`).toBe(true)
    expect(geometry.bottomBarVisible, `${label}: bottom tab bar hidden`).toBe(false)
    // Cards and content never overlap the sidebar column.
    expect(geometry.main!.left, `${label}: main starts after sidebar`).toBeGreaterThanOrEqual(
      geometry.sidebar!.right,
    )
    for (const card of geometry.cards) {
      expect(card.left, `${label}: card overlaps sidebar`).toBeGreaterThanOrEqual(
        geometry.sidebar!.right,
      )
      expect(card.right, `${label}: card stays in the viewport`).toBeLessThanOrEqual(width + 0.5)
      if (width >= 1024) {
        expect(card.width, `${label}: card keeps its 260px minimum`).toBeGreaterThanOrEqual(259)
      }
    }
    // Cards in the same row have equal height.
    const rows = new Map<number, typeof geometry.cards>()
    for (const card of geometry.cards) {
      const key = Math.round(card.top)
      rows.set(key, [...(rows.get(key) ?? []), card])
    }
    for (const row of rows.values()) {
      if (row.length > 1) {
        const first = row[0].height
        for (const card of row) {
          expect(Math.abs(card.height - first), `${label}: equal card heights`).toBeLessThanOrEqual(
            0.5,
          )
        }
      }
    }
  } else {
    expect(geometry.sidebar!.visible, `${label}: sidebar hidden on small screens`).toBe(false)
    expect(geometry.bottomBarVisible, `${label}: bottom tab bar visible`).toBe(true)
    for (const card of geometry.cards) {
      expect(card.left, `${label}: card left edge`).toBeGreaterThanOrEqual(-0.5)
      expect(card.right, `${label}: card right edge`).toBeLessThanOrEqual(width + 0.5)
    }
  }

  if (width >= 1280) {
    expect(geometry.main!.width, `${label}: content column >= 800px`).toBeGreaterThanOrEqual(800)
  }
  if (width === 1024) {
    expect(Math.round(geometry.sidebar!.width), `${label}: 1024px sidebar width`).toBe(200)
    expect(geometry.main!.width, `${label}: 1024px content column`).toBeGreaterThanOrEqual(600)
  }
  return geometry
}

for (const viewport of VIEWPORTS) {
  for (const role of ['reader', 'member'] as const) {
    test(`account layout for ${role} at ${viewport.width}px`, async ({ page }) => {
      test.setTimeout(90_000)
      await stubVendor(page)
      await page.setViewportSize(viewport)
      await login(page, USERS[role])
      await page.goto('/account')
      await expect(page.locator('.account-main')).toBeVisible()
      await expect(page.locator('.account-home-heading')).toBeVisible()
      await expect(page.locator('.account-home-card').first()).toBeVisible()

      const label = `${role} ${viewport.width}px`
      await assertAccountLayout(page, label)
      await shot(page, `account-${role}`)

      // A refresh keeps the session and the layout.
      await page.reload()
      await expect(page.locator('.account-home-heading')).toBeVisible({ timeout: 15_000 })
      expect(page.url()).toContain('/account')
      await assertAccountLayout(page, `${label} after refresh`)
    })
  }
}

test('account heading truncates a long username on one line', async ({ page }) => {
  test.setTimeout(60_000)
  await stubVendor(page)
  await page.setViewportSize({ width: 1024, height: 800 })
  await login(page, USERS.reader)
  await page.goto('/account')
  await expect(page.locator('.account-home-heading')).toBeVisible()
  // Render a deliberately long handle without changing server data.
  await page.evaluate(() => {
    const heading = document.querySelector('.account-home-heading')
    if (heading) heading.textContent = 'Welcome back, @RobertGichobeWithAVeryLongUsername'
  })
  const geometry = await readAccountGeometry(page)
  expect(geometry.hasHorizontalScroll).toBe(false)
  expect(geometry.headingLineBoxes).toBe(1)
  expect(geometry.headingHeight).toBeLessThanOrEqual(geometry.headingFontSize * 1.5)
})

const LOGGED_IN_ROUTES = [
  { path: '/community', name: 'community' },
  { path: '/events', name: 'events' },
  { path: '/shop', name: 'shop' },
  { path: '/membership', name: 'membership' },
  { path: '/articles', name: 'articles' },
]

for (const width of [1440, 1024, 390]) {
  test(`logged-in reader pages do not overflow or collapse at ${width}px`, async ({ page }) => {
    test.setTimeout(120_000)
    await stubVendor(page)
    await page.setViewportSize(
      VIEWPORTS.find((viewport) => viewport.width === width) ?? { width, height: 900 },
    )
    await login(page, USERS.reader)
    for (const route of LOGGED_IN_ROUTES) {
      await page.goto(route.path)
      await page.waitForLoadState('networkidle')
      await expect(page.locator('main, #main-content, body').first()).toBeVisible()
      const overflow = await page.evaluate(
        () => document.documentElement.scrollWidth > document.documentElement.clientWidth + 1,
      )
      expect(overflow, `${route.path} at ${width}px: horizontal overflow`).toBe(false)
      if (width >= 1024) {
        const containerWidth = await page.evaluate(() => {
          const container = document.querySelector('main .page-container, .page-container')
          return container ? container.getBoundingClientRect().width : null
        })
        if (containerWidth !== null) {
          expect(containerWidth, `${route.path} at ${width}px: container width`).toBeGreaterThanOrEqual(
            width >= 1280 ? 1100 : 900,
          )
        }
      }
      await shot(page, `logged-in-${route.name}`)
    }
  })
}

test('logout returns to the logged-out page and protects the account route', async ({ page }) => {
  test.setTimeout(60_000)
  await stubVendor(page)
  await page.setViewportSize({ width: 1280, height: 900 })
  await login(page, USERS.reader)
  await page.goto('/account')
  await expect(page.locator('.account-home-heading')).toBeVisible()
  await logout(page)
  await page.goto('/account')
  await expect(page).toHaveURL(/\/login/)
  await page.goto('/')
  await expect(page.getByRole('link', { name: /Log in/i }).first()).toBeVisible()
})
