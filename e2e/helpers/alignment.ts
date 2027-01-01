import type { Page } from '@playwright/test'

export interface EdgeBox {
  name: string
  left: number
  right: number
  centred: boolean
}

export interface AlignmentResult {
  viewport: number
  referenceLeft: number
  edges: EdgeBox[]
  overflow: boolean
}

const CONTAINER_SELECTORS = [
  'main .ed-container',
  'main .container',
  'main .section-wrap',
  'main .page-heading-inner',
  'main .public-events-page',
  'main .public-products-page',
  'main .shop-page',
  'main .membership-page',
  'main .contact-page',
  'main .about-page-content',
  'main .article-detail-page',
  'main .legal-page',
  'footer .ed-footer-inner',
  'footer .ed-footer-bottom',
].join(', ')

/**
 * Measures the content-box left and right edge of every top-level public
 * container on the page against the header logo's left edge.
 */
export async function measureAlignment(page: Page): Promise<AlignmentResult> {
  return page.evaluate((selector) => {
    const contentLeft = (el: Element) => {
      const cs = getComputedStyle(el)
      const rect = el.getBoundingClientRect()
      return {
        left:
          rect.left +
          parseFloat(cs.borderLeftWidth || '0') +
          parseFloat(cs.paddingLeft || '0'),
        right:
          rect.right -
          parseFloat(cs.borderRightWidth || '0') -
          parseFloat(cs.paddingRight || '0'),
      }
    }

    const visible = (el: Element) => {
      const cs = getComputedStyle(el)
      if (cs.display === 'none' || cs.visibility === 'hidden') return false
      const r = el.getBoundingClientRect()
      return r.width > 0 && r.height > 0
    }

    const logo = document.querySelector('.site-header .wordmark')
    const logoLeft = logo ? logo.getBoundingClientRect().left : 0

    const name = (el: Element) => {
      let s = el.tagName.toLowerCase()
      const cls = (el.getAttribute('class') || '')
        .trim()
        .split(/\s+/)
        .filter(Boolean)
        .slice(0, 2)
      if (cls.length) s += '.' + cls.join('.')
      return s
    }

    const edges: EdgeBox[] = []
    const seen = new Set<Element>()
    for (const el of Array.from(document.querySelectorAll(selector))) {
      if (!visible(el) || el.closest('.skip-link, .sr-only, .visually-hidden')) continue
      // Containers inside the centred reading column are centred by design.
      if (el.closest('.ed-measure, .ed-reading-column, .article-reading-layout')) continue
      if (seen.has(el)) continue
      seen.add(el)
      const box = contentLeft(el)
      const centred = Boolean(el.closest('.article-detail-heading'))
      edges.push({ name: name(el), left: box.left, right: box.right, centred })
    }

    const doc = document.documentElement
    return {
      viewport: window.innerWidth,
      referenceLeft: logoLeft,
      edges,
      overflow: doc.scrollWidth > doc.clientWidth + 1,
    }
  }, CONTAINER_SELECTORS)
}

export async function measureReadingColumn(page: Page): Promise<{
  viewport: number
  left: number
  right: number
  width: number
} | null> {
  return page.evaluate(() => {
    const el = document.querySelector('.article-reading-content')
    if (!el) return null
    const rect = el.getBoundingClientRect()
    return {
      viewport: window.innerWidth,
      left: rect.left,
      right: rect.right,
      width: rect.width,
    }
  })
}
