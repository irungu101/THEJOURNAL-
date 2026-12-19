import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'

const appSource = readFileSync(resolve(__dirname, 'App.tsx'), 'utf8')

const publicRoutes = [
  'path="/"',
  'path="/articles"',
  'path="/articles/:slug"',
  'path="/events"',
  'path="/events/:slug"',
  'path="/products"',
  'path="/products/:slug"',
  'path="/offers"',
  'path="/about"',
  'path="/community"',
  'path="/membership"',
  'path="/login"',
  'path="/register"',
  'path="/forgot-password"',
  'path="/terms-of-service"',
  'path="/privacy-policy"',
  'path="/refund-policy"',
  'path="/community-guidelines"',
  'path="/account"',
  'path="/membership/payment/return"',
  'path="/article-payment/return"',
  'path="/product-payment/return"',
  'path="/event-payment/return"',
]

const studioRoutes = [
  'path="articles"',
  'path="articles/new"',
  'path="articles/:id/edit"',
  'path="memberships"',
  'path="transactions"',
  'path="finance"',
  'path="readers"',
  'path="readers/:readerId"',
  'path="community"',
  'path="demo"',
  'path="events"',
  'path="products"',
  'path="promotions"',
]

describe('route inventory', () => {
  it('keeps every public route in App.tsx', () => {
    for (const route of publicRoutes) {
      expect(appSource).toContain(route)
    }
  })

  it('keeps every studio route behind RequireStudioManager', () => {
    for (const route of studioRoutes) {
      expect(appSource).toContain(route)
    }
    expect(appSource).toContain('<RequireStudioManager />')
    expect(appSource).toContain('path="/studio"')
  })
})
