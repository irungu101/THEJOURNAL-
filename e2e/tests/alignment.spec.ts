import { expect, test, type Page } from '@playwright/test'
import { measureAlignment, measureReadingColumn } from '../helpers/alignment'
import { VENDOR_STUB_IFRAME_HTML, VENDOR_STUB_SCRIPT } from './vendorStub'

// Alignment spec: every public page shares ONE 1200px container. At each
// width, the content edge of every section and the footer must line up with
// the header logo within 1px. Reading-column pages assert centring instead.

const WIDTHS = [1440, 1280, 1024, 768, 390, 375] as const

const PAGES = [
  { path: '/', name: 'home' },
  { path: '/articles', name: 'articles list' },
  { path: '/events', name: 'events' },
  { path: '/products', name: 'shop' },
  { path: '/membership', name: 'membership' },
  { path: '/about', name: 'about' },
  { path: '/contact', name: 'contact' },
] as const

async function stubVendor(page: Page) {
  await page.route(/qaladesk\.com\/widget\.js/, (route) =>
    route.fulfill({ status: 200, contentType: 'application/javascript', body: VENDOR_STUB_SCRIPT }),
  )
  await page.route(/qaladesk\.com\/widget\//, (route) =>
    route.fulfill({ status: 200, contentType: 'text/html', body: VENDOR_STUB_IFRAME_HTML }),
  )
}

for (const width of WIDTHS) {
  test(`public pages align to one container at ${width}px`, async ({ page }) => {
    test.setTimeout(180_000)
    await stubVendor(page)
    await page.setViewportSize({ width, height: width <= 480 ? 844 : 900 })

    for (const target of PAGES) {
      await page.goto(target.path, { waitUntil: 'domcontentloaded' })
      await page.waitForSelector('#main-content, main', { timeout: 8000 }).catch(() => {})
      await page.waitForTimeout(500)
      const result = await measureAlignment(page)

      expect(result.overflow, `${target.name} at ${width}: horizontal overflow`).toBe(false)
      expect(result.referenceLeft, `${target.name} at ${width}: header logo`).toBeGreaterThanOrEqual(0)
      for (const edge of result.edges) {
        if (edge.centred) continue
        expect(
          Math.abs(edge.left - result.referenceLeft),
          `${target.name} at ${width}: ${edge.name} left ${edge.left} vs logo ${result.referenceLeft}`,
        ).toBeLessThanOrEqual(1)
        const mirrorRight = result.viewport - result.referenceLeft
        expect(
          Math.abs(edge.right - mirrorRight),
          `${target.name} at ${width}: ${edge.name} right ${edge.right} vs ${mirrorRight}`,
        ).toBeLessThanOrEqual(1)
      }
    }
  })
}

test('article page keeps the reading column centred at every width', async ({ page }) => {
  test.setTimeout(120_000)
  await stubVendor(page)
  for (const width of WIDTHS) {
    await page.setViewportSize({ width, height: width <= 480 ? 844 : 900 })
    await page.goto('/articles/notes-from-a-quiet-sunday', { waitUntil: 'domcontentloaded' })
    await page.waitForSelector('.article-reading-content', { timeout: 8000 })
    await page.waitForTimeout(400)
    const column = await measureReadingColumn(page)
    expect(column, `article at ${width}: reading column`).not.toBeNull()
    const centre = (column!.left + column!.right) / 2
    expect(
      Math.abs(centre - width / 2),
      `article at ${width}: reading column centre ${centre} vs ${width / 2}`,
    ).toBeLessThanOrEqual(1.5)
    const alignment = await measureAlignment(page)
    expect(alignment.overflow, `article at ${width}: overflow`).toBe(false)
    for (const edge of alignment.edges) {
      if (edge.centred) continue
      expect(
        Math.abs(edge.left - alignment.referenceLeft),
        `article at ${width}: ${edge.name} left ${edge.left} vs logo ${alignment.referenceLeft}`,
      ).toBeLessThanOrEqual(1)
    }
  }
})
