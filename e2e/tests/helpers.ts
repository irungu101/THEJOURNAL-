import { expect, type Page } from '@playwright/test'
import { mkdirSync } from 'node:fs'
import { join } from 'node:path'

export const E2E_PASSWORD = 'E2e-passw0rd!23'

export const USERS = {
  owner: 'owner@e2e.test',
  staff: 'staff@e2e.test',
  reader: 'reader@e2e.test',
  member: 'member@e2e.test',
  banned: 'banned@e2e.test',
} as const

export const VIEWPORTS = [
  { width: 1440, height: 900 },
  { width: 1280, height: 900 },
  { width: 1024, height: 800 },
  { width: 768, height: 900 },
  { width: 390, height: 844 },
  { width: 375, height: 812 },
] as const

export const SHOTS_DIR = join(process.cwd(), 'screenshots')

export async function shot(page: Page, name: string): Promise<void> {
  if (!process.env.E2E_SHOTS) return
  mkdirSync(SHOTS_DIR, { recursive: true })
  const width = page.viewportSize()?.width ?? 0
  await page.screenshot({
    path: join(SHOTS_DIR, `${name}-${width}.png`),
    fullPage: false,
  })
}

export async function login(page: Page, email: string, password = E2E_PASSWORD) {
  // Signed-in readers are redirected away from /login, so end any session first.
  await logout(page)
  await page.goto('/login')
  const emailInput = page.locator('input[name="email"]')
  await emailInput.waitFor({ state: 'visible' })
  await emailInput.fill(email)
  await page.locator('input[name="password"]').fill(password)
  await page.getByRole('button', { name: 'Log in', exact: true }).click()
  await expect(page).not.toHaveURL(/\/login$/, { timeout: 15_000 })
}

export async function logout(page: Page) {
  // End the server session first: a stale cookie must never leave us signed in.
  await page.goto('/', { waitUntil: 'domcontentloaded' })
  // Retry a few times: a single local server can drop one fetch under load.
  for (let attempt = 0; attempt < 3; attempt += 1) {
    try {
      await page.evaluate(async () => {
        const csrfRes = await fetch('/api/v1/auth/csrf/', {
          credentials: 'include',
          cache: 'no-store',
        })
        const csrf = csrfRes.ok ? (await csrfRes.json()).csrf_token : null
        await fetch('/api/v1/auth/logout/', {
          method: 'POST',
          credentials: 'include',
          headers: csrf ? { 'X-CSRFToken': csrf } : {},
        })
      })
      break
    } catch {
      await page.waitForTimeout(500)
    }
  }
  await page.context().clearCookies()
}

export async function noHorizontalScroll(page: Page): Promise<boolean> {
  return page.evaluate(
    () =>
      document.documentElement.scrollWidth <=
      document.documentElement.clientWidth + 1,
  )
}

export async function clearScreenshotDir(): Promise<void> {
  // Screenshots are written only when E2E_SHOTS is set; they are gitignored.
}
