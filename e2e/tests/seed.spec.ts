import { expect, test } from '@playwright/test'
import { USERS, VIEWPORTS, login, noHorizontalScroll, shot } from './helpers'

test.describe('Seed data is available in the real browser', () => {
  test('public pages render at every viewport without horizontal scroll', async ({
    page,
  }) => {
    for (const viewport of VIEWPORTS) {
      await page.setViewportSize(viewport)
      for (const route of ['/', '/articles', '/membership']) {
        await page.goto(route)
        await expect(page.locator('#main-content')).toBeVisible()
        await expect(page.locator('body')).not.toContainText('undefined')
        expect(
          await noHorizontalScroll(page),
          `horizontal scroll on ${route} at ${viewport.width}px`,
        ).toBe(true)
        await shot(page, `public${route.replace(/\//g, '-') || '-home'}`)
      }
    }
  })

  test('reader, member and owner can log in and read seeded data', async ({
    page,
  }) => {
    await login(page, USERS.reader)
    await page.goto('/account')
    await expect(page.getByText('Welcome back,')).toBeVisible()
    await shot(page, 'account-reader')

    await login(page, USERS.member)
    await page.goto('/account')
    await expect(page.getByText('Welcome back,')).toBeVisible()
    await page.goto('/articles')
    await expect(page.getByText('Notes from a Quiet Sunday').first()).toBeVisible()
    await shot(page, 'account-member')

    await login(page, USERS.owner)
    await page.goto('/studio')
    await expect(page.locator('body')).not.toContainText('undefined')
    await shot(page, 'studio-owner')
  })
})
