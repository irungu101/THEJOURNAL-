import { expect, test, type Page } from '@playwright/test'
import { mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { USERS, login, logout } from './helpers'
import { VENDOR_STUB_IFRAME_HTML, VENDOR_STUB_SCRIPT } from './vendorStub'

// Layout audit: visits every public, reader and Studio route as logged-out,
// reader, member and owner, at nine widths in light and dark mode, measures
// overflow, clipped text, overlaps, touch targets, small text and media, and
// writes a ranked report to e2e/layout-report.md (gitignored).

const WIDTHS = [1440, 1280, 1024, 768, 414, 390, 375, 360, 320] as const
const THEMES = ['light', 'dark'] as const

const PUBLIC_ROUTES = [
  '/',
  '/articles',
  '/articles?search=reading',
  '/articles?category=culture',
  '/articles/notes-from-a-quiet-sunday',
  '/articles/inside-the-editorial-desk',
  '/events',
  '/events/an-evening-of-letters',
  '/products',
  '/products/journal-tote',
  '/cart',
  '/offers',
  '/about',
  '/contact',
  '/membership',
  '/login',
  '/register',
  '/forgot-password',
  '/terms-of-service',
  '/privacy-policy',
  '/refund-policy',
  '/community-guidelines',
  '/missing-page-for-audit',
]

const READER_ROUTES = [
  '/account',
  '/account?tab=library',
  '/account?tab=pass',
  '/account?tab=orders',
  '/account?tab=rewards',
  '/account?tab=payments',
  '/account?tab=settings',
  '/notifications',
  '/community',
  '/checkout',
  '/tickets/2',
  '/orders/2',
  '/studio',
]

const MEMBER_ROUTES = [
  ...READER_ROUTES,
  '/account?tab=tickets',
  '/tickets/1',
  '/orders/1',
]

const STUDIO_ROUTES = [
  '/studio',
  '/studio/articles',
  '/studio/articles/new',
  '/studio/articles/1/edit',
  '/studio/articles/organise',
  '/studio/homepage',
  '/studio/messages',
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
  '/studio/shop/settings',
  '/studio/shop/collect',
  '/studio/shop/orders/1',
  '/studio/community',
  '/studio/readers',
  '/studio/readers/3',
  '/studio/memberships',
  '/studio/rewards',
  '/studio/finance',
  '/studio/transactions',
  '/studio/settings',
  '/studio/security',
  '/studio/team',
  '/studio/account-actions',
  '/studio/promotions',
]

interface Finding {
  kind: string
  selector: string
  detail: string
}

interface Measurement {
  meta: Record<string, string | number>
  findings: Finding[]
}

async function stubVendor(page: Page) {
  await page.route(/qaladesk\.com\/widget\.js/, (route) =>
    route.fulfill({ status: 200, contentType: 'application/javascript', body: VENDOR_STUB_SCRIPT }),
  )
  await page.route(/qaladesk\.com\/widget\//, (route) =>
    route.fulfill({ status: 200, contentType: 'text/html', body: VENDOR_STUB_IFRAME_HTML }),
  )
}

async function measure(page: Page): Promise<Measurement> {
  return page.evaluate(() => {
    const vw = window.innerWidth
    const doc = document.documentElement
    const findings: { kind: string; selector: string; detail: string }[] = []

    const desc = (el: Element) => {
      let s = el.tagName.toLowerCase()
      if (el.id) s += `#${el.id}`
      const cls = (el.getAttribute('class') || '').trim().split(/\s+/).filter(Boolean).slice(0, 3)
      if (cls.length) s += `.${cls.join('.')}`
      return s
    }
    const visible = (el: Element) => {
      const cs = getComputedStyle(el)
      if (cs.display === 'none' || cs.visibility === 'hidden' || Number(cs.opacity) === 0) return false
      const r = el.getBoundingClientRect()
      return r.width > 0 && r.height > 0
    }
    const skip = (el: Element) => {
      if (el.closest('.skip-link, .contact-honeypot, .sr-only, .visually-hidden')) return true
      if (el.closest('#QALADESK-iframe-container, #QALADESK-pulse, #QALADESK-pulse2, #QALADESK-dot, #QALADESK-tip')) return true
      const w = el.closest('.qaladesk-wrapper')
      if (w && w.getAttribute('data-open') === 'false') return true
      return false
    }
    const clippedByAncestor = (el: Element) => {
      let p = el.parentElement
      while (p && p !== document.body) {
        const cs = getComputedStyle(p)
        if (/(auto|scroll|hidden|clip)/.test(cs.overflowX)) {
          const pr = p.getBoundingClientRect()
          if (pr.right <= vw + 1 && pr.left >= -1) return true
        }
        p = p.parentElement
      }
      return false
    }

    const headerEl = document.querySelector('.site-header, .studio-mobile-header, .studio-topbar')
    const headerRect = headerEl && visible(headerEl) ? headerEl.getBoundingClientRect() : null
    const fixedBars = [
      '.site-header',
      '.studio-mobile-header',
      '.account-bottom-bar',
      '.studio-form-actionbar',
      '#QALADESK-bubble',
      '.announcement-banner',
      '.ed-progress',
    ]
      .map((sel) => document.querySelector(sel))
      .filter((el): el is Element => !!el && visible(el))
      .map((el) => ({ el, rect: el.getBoundingClientRect(), selector: desc(el) }))

    const rootStyle = getComputedStyle(doc)
    const bodyStyle = getComputedStyle(document.body)
    const meta: Record<string, string | number> = {
      scrollWidth: doc.scrollWidth,
      clientWidth: doc.clientWidth,
      viewportMeta: document.querySelector('meta[name="viewport"]')?.getAttribute('content') ?? '',
      htmlFontSize: rootStyle.fontSize,
      htmlZoom: rootStyle.zoom || '1',
      htmlTransform: rootStyle.transform,
      bodyTransform: bodyStyle.transform,
      htmlMinWidth: rootStyle.minWidth,
      bodyMinWidth: bodyStyle.minWidth,
    }

    if (doc.scrollWidth > doc.clientWidth + 1) {
      findings.push({
        kind: 'page-overflow',
        selector: 'html',
        detail: `scrollWidth ${doc.scrollWidth} > clientWidth ${doc.clientWidth}`,
      })
    }
    if (meta.htmlZoom !== '1' && meta.htmlZoom !== 'normal') {
      findings.push({ kind: 'page-zoom', selector: 'html', detail: `zoom ${meta.htmlZoom}` })
    }
    if (rootStyle.transform !== 'none' || bodyStyle.transform !== 'none') {
      findings.push({
        kind: 'page-transform',
        selector: 'html,body',
        detail: `transform ${rootStyle.transform} / ${bodyStyle.transform}`,
      })
    }
    const vpZoom = /(initial-scale|maximum-scale|minimum-scale)/.test(String(meta.viewportMeta))
    if (!vpZoom || !/width=device-width/.test(String(meta.viewportMeta))) {
      findings.push({ kind: 'viewport-meta', selector: 'meta[name=viewport]', detail: String(meta.viewportMeta) })
    }

    const all = Array.from(document.body.querySelectorAll('*'))
    let count = 0
    for (const el of all) {
      if (['SCRIPT', 'STYLE', 'LINK', 'META', 'NOSCRIPT', 'TEMPLATE', 'BR'].includes(el.tagName)) continue
      if (el.closest('svg') && el.tagName.toLowerCase() !== 'svg') continue
      if (skip(el)) continue
      if (!visible(el)) continue
      count += 1
      if (count > 6000) break
      const cs = getComputedStyle(el)
      const rect = el.getBoundingClientRect()

      // Elements beyond the right (or left) viewport edge, unless clipped by a scroll box.
      if ((rect.right > vw + 1 || rect.left < -1) && !clippedByAncestor(el)) {
        findings.push({
          kind: 'beyond-viewport',
          selector: desc(el),
          detail: `left ${Math.round(rect.left)} right ${Math.round(rect.right)} viewport ${vw}`,
        })
      }

      // Text clipped inside an overflow hidden/clip box.
      if (
        /(hidden|clip)/.test(cs.overflowX) &&
        el.scrollWidth > el.clientWidth + 1 &&
        (el.textContent || '').trim().length > 0
      ) {
        findings.push({
          kind: 'clipped-text',
          selector: desc(el),
          detail: `scrollWidth ${el.scrollWidth} > clientWidth ${el.clientWidth}`,
        })
      }

      // Direct text smaller than 14px.
      let hasText = false
      for (const node of Array.from(el.childNodes)) {
        if (node.nodeType === Node.TEXT_NODE && (node.textContent || '').trim().length > 0) hasText = true
      }
      if (hasText && parseFloat(cs.fontSize) < 14) {
        findings.push({
          kind: 'small-text',
          selector: desc(el),
          detail: `font-size ${cs.fontSize}`,
        })
      }

      // Touch targets under 44x44 on touch widths.
      if (vw <= 768) {
        const tag = el.tagName.toLowerCase()
        const interactive =
          tag === 'a' ||
          tag === 'button' ||
          tag === 'select' ||
          tag === 'textarea' ||
          tag === 'summary' ||
          (tag === 'input' && cs.display !== 'none') ||
          el.getAttribute('role') === 'button'
        if (interactive) {
          if (rect.width < 43.5 || rect.height < 43.5) {
            const inlineProse =
              tag === 'a' &&
              !!el.closest(
                '.ed-reading-column p, .ed-reading-column li, article p, .legal-body p, .legal-body li, .contact-success p, .ed-home-hero p, .ed-empty p, .ed-hint, .ed-author-box p, .ticket-note, .site-footer p',
              )
            findings.push({
              kind: tag === 'a' && inlineProse ? 'touch-inline' : 'touch-target',
              selector: desc(el),
              detail: `${Math.round(rect.width)}x${Math.round(rect.height)} "${(el.textContent || el.getAttribute('aria-label') || '').trim().slice(0, 30)}"`,
            })
          }
        }
      }

      // Images wider than their container.
      if (el.tagName === 'IMG') {
        const parent = el.parentElement
        if (parent && rect.width > parent.clientWidth + 1) {
          findings.push({
            kind: 'image-overflow',
            selector: desc(el),
            detail: `img ${Math.round(rect.width)} > parent ${parent.clientWidth}`,
          })
        }
      }

      // Overlap with the sticky header at scroll top.
      if (headerRect && !headerEl?.contains(el)) {
        const overlapY = Math.min(rect.bottom, headerRect.bottom) - Math.max(rect.top, headerRect.top)
        const overlapX = Math.min(rect.right, headerRect.right) - Math.max(rect.left, headerRect.left)
        if (overlapY > 4 && overlapX > 4 && rect.top < headerRect.bottom && el.closest('#main-content, .studio-main-column')) {
          if (['H1', 'H2', 'H3', 'P', 'A', 'BUTTON', 'INPUT', 'IMG', 'SECTION', 'DIV'].includes(el.tagName)) {
            if (window.scrollY === 0) {
              findings.push({
                kind: 'header-overlap',
                selector: desc(el),
                detail: `top ${Math.round(rect.top)} < header bottom ${Math.round(headerRect.bottom)}`,
              })
            }
          }
        }
      }

      // Fixed or sticky bars covering interactive content in main.
      const isInteractive =
        ['A', 'BUTTON', 'INPUT', 'SELECT', 'TEXTAREA'].includes(el.tagName) || el.getAttribute('role') === 'button'
      if (isInteractive && el.closest('#main-content, .site-footer, .studio-main-column')) {
        const atBottom = window.scrollY + window.innerHeight >= document.documentElement.scrollHeight - 2
        for (const bar of fixedBars) {
          if (bar.el.contains(el) || el.contains(bar.el)) continue
          // Top headers scroll above content by design; fixed bottom bars, sheets
          // and action bars are the ones that must never hide controls.
          if (
            bar.el.matches(
              '.site-header, header.site-header, .studio-mobile-header, .studio-topbar, .announcement-banner, .ed-progress',
            )
          )
            continue
          const barStyle = getComputedStyle(bar.el)
          if (barStyle.position !== 'fixed' && barStyle.position !== 'sticky') continue
          // Fixed bottom bars are checked at the end of the page; they must not
          // permanently hide the last row of controls or links.
          if (!atBottom) continue
          const ox = Math.min(rect.right, bar.rect.right) - Math.max(rect.left, bar.rect.left)
          const oy = Math.min(rect.bottom, bar.rect.bottom) - Math.max(rect.top, bar.rect.top)
          if (ox > 4 && oy > 4) {
            findings.push({
              kind: 'fixed-overlap',
              selector: `${desc(el)} under ${bar.selector}`,
              detail: `overlap ${Math.round(ox)}x${Math.round(oy)}`,
            })
          }
        }
      }
    }

    // Deduplicate per page (same kind + selector).
    const seen = new Set<string>()
    const unique = findings.filter((f) => {
      const key = `${f.kind}|${f.selector}`
      if (seen.has(key)) return false
      seen.add(key)
      return true
    })
    return { meta, findings: unique }
  })
}

interface Row {
  role: string
  route: string
  width: number
  theme: string
  kind: string
  selector: string
  detail: string
}

const KIND_PRIORITY: Record<string, number> = {
  'page-overflow': 0,
  'beyond-viewport': 1,
  'page-zoom': 2,
  'page-transform': 2,
  'viewport-meta': 2,
  'header-overlap': 3,
  'fixed-overlap': 4,
  'clipped-text': 5,
  'image-overflow': 6,
  'small-text': 7,
  'touch-target': 8,
  'touch-inline': 9,
}

async function auditRoute(
  page: Page,
  role: string,
  route: string,
  rows: Row[],
  metaProblems: string[],
  counters: { pageOverflow: number; checks: number; routes: number },
) {
  await page.goto(route, { waitUntil: 'domcontentloaded' })
  await page.waitForSelector('#main-content, .studio-shell, main', { timeout: 8000 }).catch(() => {})
  await page.waitForTimeout(600)
  counters.routes += 1
  for (const width of WIDTHS) {
    await page.setViewportSize({ width, height: width <= 480 ? 800 : 900 })
    await page.waitForTimeout(70)
    for (const theme of THEMES) {
      await page.evaluate((value) => {
        document.documentElement.dataset.theme = value
      }, theme)
      await page.waitForTimeout(40)
      const result = await measure(page)
      counters.checks += 1
      if (Number(result.meta.scrollWidth) > Number(result.meta.clientWidth) + 1) counters.pageOverflow += 1
      for (const [key, value] of Object.entries(result.meta)) {
        if (key === 'scrollWidth' || key === 'clientWidth') continue
        if (key === 'htmlFontSize' && value === '18px') continue
        if (key === 'htmlZoom' && (value === '1' || value === 'normal')) continue
        if (key === 'htmlTransform' || key === 'bodyTransform') {
          if (value === 'none') continue
        }
        if (key === 'htmlMinWidth' || key === 'bodyMinWidth') {
          if (value === 'auto' || value === '0px') continue
        }
        if (key === 'viewportMeta' && /width=device-width/.test(String(value))) continue
        metaProblems.push(`${role} ${route} ${width} ${theme}: ${key}=${value}`)
      }
      for (const finding of result.findings) {
        rows.push({ role, route, width, theme, ...finding })
      }
      await page.evaluate(() => {
        document.documentElement.dataset.theme = 'light'
      })
    }
  }
  // Fixed bottom bars must not hide the last content: measure at page end too.
  for (const width of [1440, 390]) {
    await page.setViewportSize({ width, height: width <= 480 ? 800 : 900 })
    await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight))
    await page.waitForTimeout(80)
    for (const theme of THEMES) {
      await page.evaluate((value) => {
        document.documentElement.dataset.theme = value
      }, theme)
      await page.waitForTimeout(40)
      const result = await measure(page)
      for (const finding of result.findings) {
        if (finding.kind !== 'fixed-overlap' && finding.kind !== 'beyond-viewport' && finding.kind !== 'page-overflow') continue
        rows.push({ role, route, width, theme, ...finding })
      }
      await page.evaluate(() => {
        document.documentElement.dataset.theme = 'light'
      })
    }
  }
  await page.evaluate(() => window.scrollTo(0, 0))
  await page.setViewportSize({ width: 1440, height: 900 })
}

test('layout audit: measure every route across widths and themes', async ({ page }) => {
  test.setTimeout(3_600_000)
  await stubVendor(page)
  await page.setViewportSize({ width: 1440, height: 900 })

  const rows: Row[] = []
  const metaProblems: string[] = []
  const counters = { pageOverflow: 0, checks: 0, routes: 0 }

  // Logged out.
  await logout(page)
  for (const route of PUBLIC_ROUTES) {
    await auditRoute(page, 'logged-out', route, rows, metaProblems, counters)
  }

  // Reader.
  await login(page, USERS.reader)
  for (const route of [...PUBLIC_ROUTES, ...READER_ROUTES]) {
    await auditRoute(page, 'reader', route, rows, metaProblems, counters)
  }

  // Member.
  await login(page, USERS.member)
  for (const route of [...PUBLIC_ROUTES, ...MEMBER_ROUTES]) {
    await auditRoute(page, 'member', route, rows, metaProblems, counters)
  }

  // Owner (all public + reader + Studio routes).
  await login(page, USERS.owner)
  for (const route of [...PUBLIC_ROUTES, ...READER_ROUTES, ...STUDIO_ROUTES]) {
    await auditRoute(page, 'owner', route, rows, metaProblems, counters)
  }
  await logout(page)

  // Rank: count repeated issues per (role, route, kind, selector), worst first.
  const groups = new Map<string, { row: Row; widths: Set<number>; themes: Set<string> }>()
  for (const row of rows) {
    const key = `${row.role}|${row.route}|${row.kind}|${row.selector}`
    const existing = groups.get(key)
    if (existing) {
      existing.widths.add(row.width)
      existing.themes.add(row.theme)
      existing.row = row
    } else {
      groups.set(key, { row, widths: new Set([row.width]), themes: new Set([row.theme]) })
    }
  }
  const ranked = Array.from(groups.values()).sort((a, b) => {
    const pa = KIND_PRIORITY[a.row.kind] ?? 50
    const pb = KIND_PRIORITY[b.row.kind] ?? 50
    if (pa !== pb) return pa - pb
    if (b.widths.size !== a.widths.size) return b.widths.size - a.widths.size
    return a.row.route.localeCompare(b.row.route)
  })

  const byKind: Record<string, number> = {}
  for (const row of rows) byKind[row.kind] = (byKind[row.kind] ?? 0) + 1

  const report: string[] = []
  const total = rows.length
  const critical = (byKind['page-overflow'] ?? 0) + (byKind['beyond-viewport'] ?? 0)
  report.push('# Layout audit report')
  report.push('')
  report.push(`- Checks: ${counters.checks} page/width/theme measurements over ${counters.routes} route visits`)
  report.push(`- Widths: ${WIDTHS.join(', ')} px; themes: light, dark`)
  report.push(`- Total offenders: ${total}`)
  report.push(`- Page overflow measurements: ${counters.pageOverflow}`)
  report.push(`- Critical (overflow + beyond viewport): ${critical}`)
  report.push('')
  report.push('## Offenders by kind')
  report.push('')
  report.push('| Kind | Count |')
  report.push('| --- | --- |')
  for (const [kind, count] of Object.entries(byKind).sort((a, b) => b[1] - a[1])) {
    report.push(`| ${kind} | ${count} |`)
  }
  report.push('')
  report.push('## Meta problems')
  report.push('')
  if (metaProblems.length === 0) report.push('None.')
  else report.push(...metaProblems.slice(0, 50).map((line) => `- ${line}`))
  report.push('')
  report.push('## Ranked offenders (route, width, selector, issue)')
  report.push('')
  report.push('| Rank | Route | Role | Widths | Selector | Issue |')
  report.push('| --- | --- | --- | --- | --- | --- |')
  ranked.slice(0, 2000).forEach((group, index) => {
    const r = group.row
    report.push(
      `| ${index + 1} | ${r.route} | ${r.role} | ${Array.from(group.widths).sort((a, b) => b - a).join(', ')} | \`${r.selector.replace(/\|/g, '\\|')}\` | ${r.kind}: ${r.detail.replace(/\|/g, '\\|')} (${Array.from(group.themes).join('/')}) |`,
    )
  })
  report.push('')

  const reportDir = process.cwd()
  mkdirSync(reportDir, { recursive: true })
  writeFileSync(join(reportDir, 'layout-report.md'), report.join('\n'), 'utf8')

  console.log(`LAYOUT AUDIT total=${total} checks=${counters.checks} visits=${counters.routes}`)
  console.log('By kind: ' + JSON.stringify(byKind))
  console.log('Top 30 offenders:')
  ranked.slice(0, 30).forEach((group, index) => {
    const r = group.row
    console.log(
      `${index + 1}. [${r.kind}] ${r.route} (${r.role}) widths=${Array.from(group.widths).sort((a, b) => b - a).join(',')} selector=${r.selector} :: ${r.detail}`,
    )
  })

  // Standing budget: zero overflow, zero beyond-viewport, zero clipped text,
  // zero header/fixed overlaps and zero non-inline touch targets under 44px.
  const budgetKinds = new Set([
    'page-overflow',
    'beyond-viewport',
    'clipped-text',
    'header-overlap',
    'fixed-overlap',
    'touch-target',
  ])
  const violations = rows.filter((row) => budgetKinds.has(row.kind))
  expect(
    violations.length,
    `layout budget must be zero (${violations.slice(0, 5).map((v) => `${v.kind} ${v.route} ${v.width} ${v.selector}`).join('; ')})`,
  ).toBe(0)
})
