import { expect, test, type Page } from '@playwright/test'
import { USERS, VIEWPORTS, login, logout, shot } from './helpers'
import { VENDOR_STUB_IFRAME_HTML, VENDOR_STUB_SCRIPT } from './vendorStub'

const useRealVendor = process.env.E2E_REAL_VENDOR === '1'

async function stubVendor(page: Page) {
  if (useRealVendor) return
  await page.route(/qaladesk\.com\/widget\.js/, (route) =>
    route.fulfill({ status: 200, contentType: 'application/javascript', body: VENDOR_STUB_SCRIPT }),
  )
  await page.route(/qaladesk\.com\/widget\//, (route) =>
    route.fulfill({ status: 200, contentType: 'text/html', body: VENDOR_STUB_IFRAME_HTML }),
  )
}

function watchConsole(page: Page): string[] {
  const errors: string[] = []
  page.on('console', (message) => {
    if (message.type() === 'error') errors.push(message.text())
  })
  page.on('pageerror', (error) => errors.push(String(error)))
  return errors
}

async function waitForWidget(page: Page) {
  await expect(page.locator('#QALADESK-bubble')).toBeVisible({ timeout: 15_000 })
  await expect(page.locator('.qaladesk-wrapper')).toHaveCount(1)
}

async function openChat(page: Page) {
  await page.locator('#QALADESK-bubble').click()
  await expect(page.locator('.qaladesk-wrapper')).toHaveAttribute('data-open', 'true')
}

function ourCloseButton(page: Page) {
  return page.locator('.qaladesk-close-button')
}

async function closeChatWithButton(page: Page) {
  const close = ourCloseButton(page)
  await expect(close).toBeVisible()
  await close.click()
  await expect(page.locator('.qaladesk-wrapper')).toHaveAttribute('data-open', 'false')
}

async function closeChatWithKeyboard(page: Page) {
  await expect(ourCloseButton(page)).toBeFocused()
  await page.keyboard.press('Enter')
  await expect(page.locator('.qaladesk-wrapper')).toHaveAttribute('data-open', 'false')
}

interface Geometry {
  instances: {
    bubbles: number
    containers: number
    iframes: number
    wrappers: number
    scripts: number
  }
  wrapper: { left: number; top: number; right: number; bottom: number; width: number; height: number; display: string } | null
  vendor: { left: number; top: number; right: number; bottom: number; width: number; height: number; display: string } | null
  bubbleLabel: string | null
  bubbleDataOpen: string | null
  bodyOverflow: string
  bodyHasOpenClass: boolean
  hasHorizontalScroll: boolean
  activeLabel: string | null
  centerCoveredBy: string | null
  centerTag: string | null
}

async function readGeometry(page: Page): Promise<Geometry> {
  return page.evaluate(() => {
    const rectOf = (element: Element | null) => {
      if (!element) return null
      const rect = element.getBoundingClientRect()
      const style = window.getComputedStyle(element)
      return {
        left: rect.left,
        top: rect.top,
        right: rect.right,
        bottom: rect.bottom,
        width: rect.width,
        height: rect.height,
        display: style.display,
      }
    }
    const center = document.elementFromPoint(window.innerWidth / 2, window.innerHeight / 2)
    const covering = center?.closest('.qaladesk-wrapper, #QALADESK-iframe-container')
    const active = document.activeElement as HTMLElement | null
    return {
      instances: {
        bubbles: document.querySelectorAll('#QALADESK-bubble').length,
        containers: document.querySelectorAll('#QALADESK-iframe-container').length,
        iframes: document.querySelectorAll('#QALADESK-iframe').length,
        wrappers: document.querySelectorAll('.qaladesk-wrapper').length,
        scripts: document.querySelectorAll('#qaladesk-widget-script').length,
      },
      wrapper: rectOf(document.querySelector('.qaladesk-wrapper')),
      vendor: rectOf(document.getElementById('QALADESK-iframe-container')),
      bubbleLabel: document.getElementById('QALADESK-bubble')?.getAttribute('aria-label') ?? null,
      bubbleDataOpen: document.getElementById('QALADESK-bubble')?.getAttribute('data-open') ?? null,
      bodyOverflow: document.body.style.overflow,
      bodyHasOpenClass: document.body.classList.contains('qaladesk-panel-open'),
      hasHorizontalScroll:
        document.documentElement.scrollWidth > document.documentElement.clientWidth + 1,
      activeLabel: active?.getAttribute('aria-label') ?? active?.textContent?.trim().slice(0, 40) ?? null,
      centerCoveredBy: covering ? covering.className || covering.id : null,
      centerTag: center?.tagName ?? null,
    }
  })
}

async function assertSingleInstance(page: Page, label: string) {
  const geometry = await readGeometry(page)
  expect(geometry.instances.wrappers, `${label}: widget roots`).toBe(1)
  expect(geometry.instances.bubbles, `${label}: launchers`).toBe(1)
  expect(geometry.instances.scripts, `${label}: vendor scripts`).toBe(1)
  expect(geometry.instances.containers, `${label}: vendor containers`).toBeLessThanOrEqual(1)
  expect(geometry.instances.iframes, `${label}: iframes`).toBeLessThanOrEqual(1)
}

async function assertOpen(page: Page, label: string, expectFocus = true) {
  await expect(page.locator('.qaladesk-wrapper')).toHaveAttribute('data-open', 'true')
  const geometry = await readGeometry(page)
  const viewport = page.viewportSize()!
  const wrapper = geometry.wrapper
  expect(wrapper, `${label}: wrapper box`).not.toBeNull()
  expect(wrapper!.height, `${label}: panel height`).toBeGreaterThanOrEqual(200)
  expect(wrapper!.left, `${label}: left edge`).toBeGreaterThanOrEqual(-0.5)
  expect(wrapper!.top, `${label}: top edge`).toBeGreaterThanOrEqual(-0.5)
  expect(wrapper!.right, `${label}: right edge`).toBeLessThanOrEqual(viewport.width + 0.5)
  expect(wrapper!.bottom, `${label}: bottom edge`).toBeLessThanOrEqual(viewport.height + 0.5)
  if (geometry.vendor) {
    expect(geometry.vendor.left, `${label}: vendor left`).toBeGreaterThanOrEqual(-0.5)
    expect(geometry.vendor.right, `${label}: vendor right`).toBeLessThanOrEqual(viewport.width + 0.5)
    expect(geometry.vendor.top, `${label}: vendor top`).toBeGreaterThanOrEqual(-0.5)
    expect(geometry.vendor.bottom, `${label}: vendor bottom`).toBeLessThanOrEqual(viewport.height + 0.5)
    expect(geometry.vendor.height, `${label}: vendor height`).toBeGreaterThanOrEqual(200)
  }
  expect(geometry.bubbleLabel, `${label}: launcher label`).toBe('Close chat')
  expect(geometry.bubbleDataOpen, `${label}: launcher state`).toBe('true')
  expect(geometry.bodyHasOpenClass, `${label}: open body class`).toBe(true)
  expect(geometry.bodyOverflow, `${label}: locked body overflow`).toBe('hidden')
  expect(geometry.hasHorizontalScroll, `${label}: horizontal scroll`).toBe(false)
  const close = ourCloseButton(page)
  await expect(close).toBeVisible()
  await expect(close).toHaveAttribute('aria-label', 'Close chat')
  if (expectFocus) {
    await expect(close).toBeFocused()
    expect(geometry.activeLabel, `${label}: focused element`).toBe('Close chat')
  }
}

async function assertClosed(page: Page, label: string) {
  await expect(page.locator('.qaladesk-wrapper')).toHaveAttribute('data-open', 'false')
  await expect(ourCloseButton(page)).toHaveCount(0)
  const geometry = await readGeometry(page)
  expect(geometry.centerCoveredBy, `${label}: element covering page centre`).toBeNull()
  expect(geometry.centerTag, `${label}: page centre tag`).not.toBe('IFRAME')
  expect(geometry.bodyOverflow, `${label}: body overflow restored`).toBe('')
  expect(geometry.bodyHasOpenClass, `${label}: open body class removed`).toBe(false)
  expect(geometry.bubbleLabel, `${label}: launcher label`).toBe('Open chat')
  expect(geometry.bubbleDataOpen, `${label}: launcher state`).toBe('false')
  expect(geometry.hasHorizontalScroll, `${label}: horizontal scroll`).toBe(false)
  await expect(page.locator('#QALADESK-bubble')).toBeVisible()
}

async function assertNoConsoleErrors(errors: string[], label: string) {
  // Browsers log expected 401 network responses (for example /auth/me while
  // logged out) as console errors. Keep every script error.
  const scriptErrors = errors.filter(
    (message) => !message.startsWith('Failed to load resource'),
  )
  expect(scriptErrors, `${label}: console errors`).toEqual([])
}

// Navigate to /articles from the home page. On desktop and tablet the hero link
// is visible next to the open panel, so the app router handles the change. On
// phones the open chat is a full-height sheet that covers the page, so use the
// browser navigation instead (still a route change).
async function navigateAway(page: Page) {
  const link = page.locator('main a[href="/articles"], main a[href="articles"]').first()
  const clickable = await link
    .evaluate((element) => {
      const rect = element.getBoundingClientRect()
      if (rect.width === 0 || rect.height === 0) return false
      const top = document.elementFromPoint(
        rect.left + rect.width / 2,
        rect.top + rect.height / 2,
      )
      return top === element || element.contains(top)
    })
    .catch(() => false)
  if (clickable) {
    await link.click()
  } else {
    await page.goto('/articles')
  }
}

async function runCycles(page: Page, label: string) {
  for (let cycle = 1; cycle <= 10; cycle += 1) {
    const tag = `${label} cycle ${cycle}`
    await openChat(page)
    await assertOpen(page, `${tag} open 1`)
    await assertSingleInstance(page, `${tag} open 1`)
    if (cycle === 1) await shot(page, `${label}-chat-open`)

    await closeChatWithButton(page)
    await assertClosed(page, `${tag} closed 1`)

    await openChat(page)
    await assertOpen(page, `${tag} reopen`)
    await closeChatWithKeyboard(page)
    await assertClosed(page, `${tag} keyboard close`)

    await openChat(page)
    await assertOpen(page, `${tag} open before route change`)
    await navigateAway(page)
    await expect(page).toHaveURL(/\/articles/)
    await waitForWidget(page)
    await assertClosed(page, `${tag} route change closes chat`)
    await page.goBack()
    await expect(page).not.toHaveURL(/\/articles/)
    await waitForWidget(page)
    await assertClosed(page, `${tag} back home closed`)

    await openChat(page)
    await assertOpen(page, `${tag} reopen after route round trip`)
    await assertSingleInstance(page, `${tag} final open`)
    await closeChatWithButton(page)
    await assertClosed(page, `${tag} final closed`)
    await assertSingleInstance(page, `${tag} final closed instance`)
  }
}

for (const viewport of VIEWPORTS) {
  test(`chat open and close cycles logged out at ${viewport.width}px`, async ({ page }) => {
    test.setTimeout(240_000)
    const errors = watchConsole(page)
    await stubVendor(page)
    await page.setViewportSize(viewport)
    await page.goto('/')
    await waitForWidget(page)
    await assertClosed(page, `logged out ${viewport.width} initial`)
    await runCycles(page, `logged out ${viewport.width}`)
    await assertNoConsoleErrors(errors, `logged out ${viewport.width}`)
  })

  test(`chat open and close cycles logged in as reader at ${viewport.width}px`, async ({ page }) => {
    test.setTimeout(240_000)
    const errors = watchConsole(page)
    await stubVendor(page)
    await page.setViewportSize(viewport)
    await login(page, USERS.reader)
    await page.goto('/')
    await waitForWidget(page)
    await runCycles(page, `reader ${viewport.width}`)
    await assertNoConsoleErrors(errors, `reader ${viewport.width}`)
  })
}

test('chat handles resize, theme switch, private route and logout while open', async ({ page }) => {
  test.setTimeout(120_000)
  const errors = watchConsole(page)
  await stubVendor(page)
  await page.setViewportSize({ width: 1280, height: 900 })
  await login(page, USERS.reader)
  await page.goto('/')
  await waitForWidget(page)

  // Resize while open.
  await openChat(page)
  await page.setViewportSize({ width: 390, height: 844 })
  await assertOpen(page, 'resize to phone')
  await page.setViewportSize({ width: 1440, height: 900 })
  await assertOpen(page, 'resize to desktop')
  await closeChatWithButton(page)
  await assertClosed(page, 'after resize close')

  // Theme switch while open.
  await openChat(page)
  await page.getByRole('button', { name: /Switch to dark mode/i }).first().click()
  // Focus moved to the page control we clicked; the panel stays open and valid.
  await assertOpen(page, 'dark mode while open', false)
  await shot(page, 'chat-dark-open')
  await page.getByRole('button', { name: /Switch to light mode/i }).first().click()
  await assertOpen(page, 'light mode while open', false)
  await closeChatWithButton(page)
  await assertClosed(page, 'after theme close')

  // Route change to a private workflow page while open.
  await openChat(page)
  await page.goto('/account')
  await expect(page.locator('body')).toHaveClass(/qaladesk-widget-hidden/)
  const hidden = await readGeometry(page)
  expect(hidden.bodyOverflow, 'private route restores body overflow').toBe('')
  expect(hidden.centerCoveredBy, 'private route centre uncovered').toBeNull()
  await page.goto('/')
  await waitForWidget(page)
  await assertClosed(page, 'back from private route')
  await openChat(page)
  await assertOpen(page, 'reopen after private route')
  await closeChatWithButton(page)
  await assertClosed(page, 'closed after private route')

  // Log out while the chat is open.
  await openChat(page)
  await logout(page)
  await page.goto('/')
  await waitForWidget(page)
  await assertClosed(page, 'after logout')
  await openChat(page)
  await assertOpen(page, 'reopen after logout')
  await closeChatWithButton(page)
  await assertClosed(page, 'final logout close')
  await assertNoConsoleErrors(errors, 'edge cases')
})

test('chat shows the four-second fallback with Retry when the vendor panel is empty', async ({
  page,
}) => {
  test.setTimeout(60_000)
  const errors = watchConsole(page)
  await stubVendor(page)
  await page.addInitScript(() => {
    ;(window as unknown as { __E2E_EMPTY_VENDOR__?: boolean }).__E2E_EMPTY_VENDOR__ = true
  })
  await page.setViewportSize({ width: 1280, height: 900 })
  await page.goto('/')
  await waitForWidget(page)
  await openChat(page)
  const fallback = page.locator('.qaladesk-fallback')
  await expect(fallback).toBeVisible({ timeout: 8000 })
  await expect(fallback).toContainText('Chat is taking a moment to load')
  const retry = page.getByRole('button', { name: 'Retry' })
  await expect(retry).toBeVisible()
  await retry.click()
  await expect(page.locator('#QALADESK-iframe')).toHaveCount(1)
  await expect(fallback).toBeHidden()
  await closeChatWithButton(page)
  await assertClosed(page, 'fallback close')
  expect(errors.filter((message) => !message.includes('Failed to load resource'))).toEqual([])
})
